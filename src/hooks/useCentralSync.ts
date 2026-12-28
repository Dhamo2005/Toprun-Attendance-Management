import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildEmptyPeriod,
  DEFAULT_PERIOD_KEY,
  formatPeriodKey,
  parsePeriodKey,
} from '../data/seedDecember2026';
import { createDefaultRotationGroups, createDefaultSettings } from '../data/defaultPolicies';
import { validateAndNormalizeAttendance } from '../engines/attendanceParser';
import { CURRENT_SCHEMA_VERSION } from '../engines/migration';
import type {
  AuditEntry,
  CellDeltaPayload,
  CellRecord,
  CoffLedgerEntry,
  ConnectedOperator,
  DepartmentColor,
  DepartmentRecord,
  DepartmentType,
  EmployeeLeaveRecord,
  EmployeeRow,
  FamilyGroupRow,
  MonthlyClosingMetrics,
  MonthlyClosingRecord,
  NavSection,
  OtRecord,
  OtShiftOption,
  PeriodData,
  QueuedCellMutation,
  RotationGroup,
  SavedView,
  ShiftCode,
  ShiftRosterEntry,
  SyncStateSnapshot,
  SystemSettings,
  UserAccount,
} from '../types/attendance';

export type ConnectionStatus = 'connecting' | 'synced' | 'saving' | 'offline' | 'reconnecting';

const OFFLINE_QUEUE_KEY = 'att-offline-queue-v2';
const SNAPSHOT_CACHE_PREFIX = 'att-live-snapshot-v3:';
const LIVE_BUS_NAME = 'att-live-sync-v1';

function getLiveCurrentPeriodKey(): string {
  const now = new Date();
  const y = Math.max(2020, Math.min(2035, now.getFullYear()));
  const m = now.getMonth() + 1;
  return formatPeriodKey(y, m);
}

function normalizeSnapshot(snap: Partial<SyncStateSnapshot> | null | undefined): SyncStateSnapshot {
  return {
    schemaVersion: snap?.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    revision: typeof snap?.revision === 'number' ? snap.revision : 0,
    activePeriod: snap?.activePeriod ?? DEFAULT_PERIOD_KEY,
    periods: snap?.periods ?? {},
    employees: Array.isArray(snap?.employees) ? snap.employees : [],
    departments: Array.isArray(snap?.departments) ? snap.departments : [],
    savedViews: Array.isArray(snap?.savedViews) ? snap.savedViews : [],
    auditLog: Array.isArray(snap?.auditLog) ? snap.auditLog : [],
    settings: snap?.settings ?? createDefaultSettings(),
    otRecords: snap?.otRecords ?? {},
    leaveRecords: Array.isArray(snap?.leaveRecords) ? snap.leaveRecords : [],
    coffLedger: Array.isArray(snap?.coffLedger) ? snap.coffLedger : [],
    rotationGroups: Array.isArray(snap?.rotationGroups) ? snap.rotationGroups : createDefaultRotationGroups(),
    rosters: snap?.rosters ?? {},
    closings: snap?.closings ?? {},
  };
}

function createEmptySnapshot(): SyncStateSnapshot {
  return normalizeSnapshot(null);
}

function loadOfflineQueue(): QueuedCellMutation[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistOfflineQueue(queue: QueuedCellMutation[]) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedSnapshot(userId?: string): SyncStateSnapshot | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncStateSnapshot;
    if (parsed && typeof parsed.revision === 'number' && parsed.periods && Array.isArray(parsed.employees)) {
      return normalizeSnapshot(parsed);
    }
  } catch {
    // Ignore cache parse errors
  }
  return null;
}

function saveCachedSnapshot(userId: string | undefined, snap: SyncStateSnapshot) {
  if (!userId || snap.revision <= 0) return;
  try {
    localStorage.setItem(`${SNAPSHOT_CACHE_PREFIX}${userId}`, JSON.stringify(snap));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedSnapshots() {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(SNAPSHOT_CACHE_PREFIX)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export function useCentralSync(
  authToken: string | null,
  currentUser: UserAccount | null,
  activeSection: NavSection,
  onUnauthorized: () => void
) {
  const [snapshot, setSnapshot] = useState<SyncStateSnapshot>(() =>
    currentUser?.id ? loadCachedSnapshot(currentUser.id) ?? createEmptySnapshot() : createEmptySnapshot()
  );
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(getLiveCurrentPeriodKey);
  const [operators, setOperators] = useState<ConnectedOperator[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [clientId, setClientId] = useState<string>('');
  const [offlineQueue, setOfflineQueue] = useState<QueuedCellMutation[]>(loadOfflineQueue);
  const [flashKeys, setFlashKeys] = useState<Record<string, boolean>>({});
  const [conflictKeys, setConflictKeys] = useState<Record<string, string>>({});
  const [syncError, setSyncError] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>('');
  const tabIdRef = useRef<string>(`tab-${Math.random().toString(36).slice(2, 9)}`);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const snapshotRevRef = useRef<number>(snapshot.revision);
  const pendingEditsRef = useRef<QueuedCellMutation[]>([]);
  const microtaskScheduledRef = useRef<boolean>(false);
  const pendingWsRequestsRef = useRef<Map<string, QueuedCellMutation[]>>(new Map());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);

  snapshotRevRef.current = snapshot.revision;
  const actorName = currentUser?.displayName ?? '';

  // Persist verified live snapshot cache in background for 0ms reload hydration
  useEffect(() => {
    if (currentUser?.id && snapshot.revision > 0) {
      saveCachedSnapshot(currentUser.id, snapshot);
    }
  }, [currentUser?.id, snapshot]);

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        clearCachedSnapshots();
        onUnauthorized();
      }
      return res;
    },
    [authToken, onUnauthorized]
  );

  const flashCell = useCallback((periodKey: string, empId: string, dayIdx: number) => {
    const key = `${periodKey}|${empId}|${dayIdx}`;
    setFlashKeys((prev) => ({ ...prev, [key]: true }));
    setTimeout(() => {
      setFlashKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 900);
  }, []);

  const postLocalBus = useCallback((type: string, payload: unknown) => {
    try {
      broadcastChannelRef.current?.postMessage({
        tabId: tabIdRef.current,
        type,
        payload,
      });
    } catch {
      // Ignore BroadcastChannel unavailability
    }
  }, []);

  const flushHttpFallback = useCallback(
    async (items: QueuedCellMutation[]) => {
      if (items.length === 0 || !authToken) return;
      setStatus('saving');

      const byPeriod = new Map<string, QueuedCellMutation[]>();
      for (const item of items) {
        const pKey = item.periodKey || DEFAULT_PERIOD_KEY;
        const list = byPeriod.get(pKey) ?? [];
        list.push(item);
        byPeriod.set(pKey, list);
      }

      try {
        for (const [periodKey, group] of byPeriod) {
          const res = await authFetch('/api/attendance/batch', {
            method: 'POST',
            body: JSON.stringify({
              periodKey,
              edits: group.map((i) => ({
                empId: i.empId,
                dayIdx: i.dayIdx,
                code: i.code,
                remark: i.remark,
                expectedVersion: i.expectedVersion,
              })),
              clientId: clientIdRef.current,
            }),
          });

          if (res.status === 401) return;

          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            setSyncError(body.error || 'Failed to sync attendance edits.');
            const stateRes = await authFetch('/api/sync/state');
            if (stateRes.ok) {
              const data = (await stateRes.json()) as { snapshot: SyncStateSnapshot };
              setSnapshot(data.snapshot);
            }
            setStatus(navigator.onLine ? 'synced' : 'offline');
            return;
          }

          const data = (await res.json()) as {
            revision: number;
            periodKey: string;
            applied: CellDeltaPayload[];
            conflicts: { empId: string; dayIdx: number; serverRecord: CellRecord }[];
          };

          if (data.applied.length > 0) {
            setSnapshot((prev) => {
              const targetPeriod = prev.periods[periodKey];
              if (!targetPeriod) return prev;
              const nextCells = { ...targetPeriod.cells };
              for (const item of data.applied) {
                const row = [...(nextCells[item.empId] ?? [])];
                row[item.dayIdx] = item.record;
                nextCells[item.empId] = row;
              }
              return {
                ...prev,
                revision: data.revision,
                periods: {
                  ...prev.periods,
                  [periodKey]: { ...targetPeriod, cells: nextCells },
                },
              };
            });
          }

          if (data.conflicts.length > 0) {
            setConflictKeys((prev) => {
              const next = { ...prev };
              for (const c of data.conflicts) {
                next[`${periodKey}|${c.empId}|${c.dayIdx}`] = `Concurrent edit by ${c.serverRecord.updatedBy}`;
              }
              return next;
            });
          }
        }

        setSyncError('');
        setLastSyncedAt(new Date().toISOString());

        setOfflineQueue((prev) => {
          const sentIds = new Set(items.map((x) => x.id));
          const remaining = prev.filter((x) => !sentIds.has(x.id));
          persistOfflineQueue(remaining);
          return remaining;
        });

        setStatus('synced');
      } catch {
        setOfflineQueue((prev) => {
          const existing = new Set(prev.map((x) => x.id));
          const merged = [...prev, ...items.filter((x) => !existing.has(x.id))];
          persistOfflineQueue(merged);
          return merged;
        });
        setStatus('offline');
      }
    },
    [authFetch, authToken]
  );

  // Zero-delay dispatcher: sends directly over hot WebSocket frame when open, HTTP fallback otherwise
  const dispatchEdits = useCallback(
    (items: QueuedCellMutation[]) => {
      if (items.length === 0 || !authToken) return;

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const byPeriod = new Map<string, QueuedCellMutation[]>();
        for (const item of items) {
          const pKey = item.periodKey || DEFAULT_PERIOD_KEY;
          const list = byPeriod.get(pKey) ?? [];
          list.push(item);
          byPeriod.set(pKey, list);
        }

        try {
          for (const [periodKey, group] of byPeriod) {
            const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            pendingWsRequestsRef.current.set(requestId, group);
            ws.send(
              JSON.stringify({
                event: 'attendance:commit',
                payload: {
                  requestId,
                  periodKey,
                  edits: group.map((i) => ({
                    empId: i.empId,
                    dayIdx: i.dayIdx,
                    code: i.code,
                    remark: i.remark,
                    expectedVersion: i.expectedVersion,
                  })),
                },
              })
            );
          }
          return;
        } catch {
          // Fall through to HTTP fallback if WS send threw synchronously
        }
      }

      void flushHttpFallback(items);
    },
    [authToken, flushHttpFallback]
  );

  // Same-browser BroadcastChannel for 0ms cross-tab updates
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined' || !currentUser) return;
    const ch = new BroadcastChannel(LIVE_BUS_NAME);
    broadcastChannelRef.current = ch;

    ch.onmessage = (ev: MessageEvent<{ tabId: string; type: string; payload: Record<string, unknown> }>) => {
      const msg = ev.data;
      if (!msg || msg.tabId === tabIdRef.current) return;

      if (msg.type === 'attendance:local') {
        const p = msg.payload as { periodKey: string; applied: CellDeltaPayload[] };
        setSnapshot((prev) => {
          const target = prev.periods[p.periodKey];
          if (!target) return prev;
          const nextCells = { ...target.cells };
          for (const item of p.applied) {
            const row = [...(nextCells[item.empId] ?? [])];
            row[item.dayIdx] = item.record;
            nextCells[item.empId] = row;
            flashCell(p.periodKey, item.empId, item.dayIdx);
          }
          return {
            ...prev,
            periods: { ...prev.periods, [p.periodKey]: { ...target, cells: nextCells } },
          };
        });
      } else if (msg.type === 'manpower:local') {
        const p = msg.payload as { periodKey: string; key: string; row: FamilyGroupRow };
        setSnapshot((prev) => {
          const target = prev.periods[p.periodKey];
          if (!target) return prev;
          return {
            ...prev,
            periods: {
              ...prev.periods,
              [p.periodKey]: { ...target, familyGroup: { ...target.familyGroup, [p.key]: p.row } },
            },
          };
        });
      } else if (msg.type === 'departments:local') {
        const p = msg.payload as { departments: DepartmentRecord[] };
        setSnapshot((prev) => ({ ...prev, departments: p.departments }));
      }
    };

    return () => {
      ch.close();
      broadcastChannelRef.current = null;
    };
  }, [currentUser, flashCell]);

  // Persistent Full-Duplex WebSocket Stream
  useEffect(() => {
    if (!authToken || !currentUser) {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      clientIdRef.current = '';
      setClientId('');
      setSnapshot(createEmptySnapshot());
      setOperators([]);
      setSyncError('');
      setStatus('connecting');
      return;
    }

    // Instantly hydrate cached live snapshot for this signed-in user at 0ms
    const cached = loadCachedSnapshot(currentUser.id);
    if (cached && snapshotRevRef.current === 0) {
      setSnapshot(cached);
    }

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        reconnectAttemptRef.current = 0;
        setSyncError('');
        ws.send(
          JSON.stringify({
            event: 'auth',
            token: authToken,
            payload: { section: activeSection },
          })
        );

        if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ping', payload: { ts: Date.now() } }));
          }
        }, 15_000);
      };

      ws.onmessage = (evt) => {
        try {
          const frame = JSON.parse(evt.data) as {
            event: string;
            revision?: number;
            payload: Record<string, unknown>;
          };

          if (frame.event === 'pong') {
            return;
          }

          if (frame.event === 'auth:error') {
            disposed = true;
            clearCachedSnapshots();
            ws.close();
            onUnauthorized();
            return;
          }

          if (frame.event === 'sync:up-to-date') {
            const p = frame.payload as { operators?: ConnectedOperator[] };
            if (Array.isArray(p.operators)) setOperators(p.operators);
            setStatus('synced');
            setLastSyncedAt(new Date().toISOString());
            return;
          }

          if (frame.event === 'sync:init') {
            const p = frame.payload as {
              clientId?: string;
              snapshot: SyncStateSnapshot;
              operators: ConnectedOperator[];
            };
            if (p.clientId) {
              clientIdRef.current = p.clientId;
              setClientId(p.clientId);
            }
            setSnapshot(normalizeSnapshot(p.snapshot));
            if (Array.isArray(p.operators)) setOperators(p.operators);
            setStatus('synced');
            setLastSyncedAt(new Date().toISOString());

            const queued = loadOfflineQueue();
            if (queued.length > 0) {
              dispatchEdits(queued);
            }
          } else if (frame.event === 'attendance:ack') {
            const p = frame.payload as {
              ok: boolean;
              error?: string;
              requestId?: string;
              revision: number;
              periodKey: string;
              applied: CellDeltaPayload[];
              conflicts: { empId: string; dayIdx: number; serverRecord: CellRecord }[];
              audit?: AuditEntry;
            };
            const reqItems = p.requestId ? pendingWsRequestsRef.current.get(p.requestId) : undefined;
            if (p.requestId) pendingWsRequestsRef.current.delete(p.requestId);

            if (!p.ok) {
              setSyncError(p.error || 'Failed to save attendance change.');
              ws.send(JSON.stringify({ event: 'sync:request' }));
              setStatus('synced');
              return;
            }

            if (p.applied.length > 0) {
              setSnapshot((prev) => {
                const target = prev.periods[p.periodKey];
                if (!target) return prev;
                const nextCells = { ...target.cells };
                for (const item of p.applied) {
                  const row = [...(nextCells[item.empId] ?? [])];
                  row[item.dayIdx] = item.record;
                  nextCells[item.empId] = row;
                }
                return {
                  ...prev,
                  revision: Math.max(prev.revision, p.revision),
                  periods: {
                    ...prev.periods,
                    [p.periodKey]: { ...target, cells: nextCells },
                  },
                  auditLog:
                    p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                      ? [p.audit, ...prev.auditLog].slice(0, 180)
                      : prev.auditLog,
                };
              });
            }

            if (p.conflicts.length > 0) {
              setConflictKeys((prev) => {
                const next = { ...prev };
                for (const c of p.conflicts) {
                  next[`${p.periodKey}|${c.empId}|${c.dayIdx}`] = `Concurrent edit by ${c.serverRecord.updatedBy}`;
                }
                return next;
              });
            }

            if (reqItems && reqItems.length > 0) {
              setOfflineQueue((prev) => {
                if (prev.length === 0) return prev;
                const sentIds = new Set(reqItems.map((x) => x.id));
                const remaining = prev.filter((x) => !sentIds.has(x.id));
                persistOfflineQueue(remaining);
                return remaining;
              });
            }

            setSyncError('');
            setLastSyncedAt(new Date().toISOString());
            setStatus('synced');
          } else if (frame.event === 'manpower:ack' || frame.event === 'holidays:ack') {
            const p = frame.payload as { ok: boolean; error?: string };
            if (!p.ok && p.error) {
              setSyncError(p.error);
              ws.send(JSON.stringify({ event: 'sync:request' }));
            }
            setStatus('synced');
          } else if (frame.event === 'presence:update') {
            setOperators(frame.payload as unknown as ConnectedOperator[]);
          } else if (frame.event === 'period:ensure') {
            const p = frame.payload as { period: PeriodData; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              periods: { ...prev.periods, [p.period.periodKey]: p.period },
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'employees:delta') {
            const p = frame.payload as {
              employees: EmployeeRow[];
              audit?: AuditEntry;
            };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              employees: p.employees,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'attendance:delta') {
            const p = frame.payload as {
              periodKey: string;
              applied: CellDeltaPayload[];
              audit?: AuditEntry;
              sourceClientId?: string;
            };
            const isRemote = !p.sourceClientId || p.sourceClientId !== clientIdRef.current;
            setSnapshot((prev) => {
              const target = prev.periods[p.periodKey];
              if (!target) return prev;
              const nextCells = { ...target.cells };
              for (const item of p.applied) {
                const row = [...(nextCells[item.empId] ?? [])];
                row[item.dayIdx] = item.record;
                nextCells[item.empId] = row;
                if (isRemote) {
                  flashCell(p.periodKey, item.empId, item.dayIdx);
                }
              }
              return {
                ...prev,
                revision: frame.revision ?? prev.revision + 1,
                periods: {
                  ...prev.periods,
                  [p.periodKey]: { ...target, cells: nextCells },
                },
                auditLog:
                  p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                    ? [p.audit, ...prev.auditLog].slice(0, 180)
                    : prev.auditLog,
              };
            });
            setLastSyncedAt(new Date().toISOString());
          } else if (frame.event === 'manpower:delta') {
            const p = frame.payload as { periodKey: string; key: string; row: FamilyGroupRow; audit?: AuditEntry };
            setSnapshot((prev) => {
              const target = prev.periods[p.periodKey];
              if (!target) return prev;
              return {
                ...prev,
                revision: frame.revision ?? prev.revision + 1,
                periods: {
                  ...prev.periods,
                  [p.periodKey]: {
                    ...target,
                    familyGroup: { ...target.familyGroup, [p.key]: p.row },
                  },
                },
                auditLog:
                  p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                    ? [p.audit, ...prev.auditLog].slice(0, 180)
                    : prev.auditLog,
              };
            });
          } else if (frame.event === 'holidays:delta') {
            const p = frame.payload as { periodKey: string; holidays: Record<number, string>; audit?: AuditEntry };
            setSnapshot((prev) => {
              const target = prev.periods[p.periodKey];
              if (!target) return prev;
              return {
                ...prev,
                revision: frame.revision ?? prev.revision + 1,
                periods: {
                  ...prev.periods,
                  [p.periodKey]: { ...target, holidays: p.holidays },
                },
                auditLog:
                  p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                    ? [p.audit, ...prev.auditLog].slice(0, 180)
                    : prev.auditLog,
              };
            });
          } else if (frame.event === 'views:delta') {
            const p = frame.payload as { savedViews: SavedView[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              savedViews: p.savedViews,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'departments:delta') {
            const p = frame.payload as { departments: DepartmentRecord[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              departments: p.departments,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'period:lock') {
            const p = frame.payload as {
              periodKey: string;
              periodLocked: boolean;
              lockedDays?: Record<number, boolean>;
              lockedWeeks?: Record<number, boolean>;
              audit?: AuditEntry;
            };
            setSnapshot((prev) => {
              const target = prev.periods[p.periodKey];
              if (!target) return prev;
              return {
                ...prev,
                revision: frame.revision ?? prev.revision + 1,
                periods: {
                  ...prev.periods,
                  [p.periodKey]: {
                    ...target,
                    locked: p.periodLocked,
                    lockedDays: p.lockedDays ?? target.lockedDays,
                    lockedWeeks: p.lockedWeeks ?? target.lockedWeeks,
                  },
                },
                auditLog:
                  p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                    ? [p.audit, ...prev.auditLog].slice(0, 180)
                    : prev.auditLog,
              };
            });
          } else if (frame.event === 'ot:delta') {
            const p = frame.payload as { periodKey: string; records: OtRecord[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              otRecords: { ...prev.otRecords, [p.periodKey]: p.records },
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'settings:delta') {
            const p = frame.payload as { settings: SystemSettings; periods?: Record<string, PeriodData>; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              settings: p.settings,
              periods: p.periods ?? prev.periods,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'leaves:delta') {
            const p = frame.payload as { leaveRecords: EmployeeLeaveRecord[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              leaveRecords: p.leaveRecords,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'coff:delta') {
            const p = frame.payload as { coffLedger: CoffLedgerEntry[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              coffLedger: p.coffLedger,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'rotations:delta') {
            const p = frame.payload as { rotationGroups: RotationGroup[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              rotationGroups: p.rotationGroups,
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'rosters:delta') {
            const p = frame.payload as { periodKey: string; roster: ShiftRosterEntry[]; audit?: AuditEntry };
            setSnapshot((prev) => ({
              ...prev,
              revision: frame.revision ?? prev.revision + 1,
              rosters: { ...prev.rosters, [p.periodKey]: p.roster },
              auditLog:
                p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                  ? [p.audit, ...prev.auditLog].slice(0, 180)
                  : prev.auditLog,
            }));
          } else if (frame.event === 'closing:delta') {
            const p = frame.payload as {
              periodKey: string;
              closing: MonthlyClosingRecord;
              periodLocked: boolean;
              audit?: AuditEntry;
            };
            setSnapshot((prev) => {
              const target = prev.periods[p.periodKey];
              return {
                ...prev,
                revision: frame.revision ?? prev.revision + 1,
                closings: { ...prev.closings, [p.periodKey]: p.closing },
                periods: target
                  ? { ...prev.periods, [p.periodKey]: { ...target, locked: p.periodLocked } }
                  : prev.periods,
                auditLog:
                  p.audit && !prev.auditLog.some((a) => a.id === p.audit!.id)
                    ? [p.audit, ...prev.auditLog].slice(0, 180)
                    : prev.auditLog,
              };
            });
          }
        } catch {
          // Ignore malformed WS messages
        }
      };

      ws.onclose = (ev) => {
        if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
        if (disposed) return;
        if (ev.code === 4401) {
          clearCachedSnapshots();
          onUnauthorized();
          return;
        }
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(5000, 350 * Math.pow(1.4, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };
    };

    connect();

    const checkServerFreshness = () => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            event: 'sync:check',
            payload: { revision: snapshotRevRef.current },
          })
        );
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkServerFreshness();
      }
    };

    const handleOnline = () => {
      setStatus('reconnecting');
      const queued = loadOfflineQueue();
      if (queued.length > 0) {
        dispatchEdits(queued);
      }
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
        connect();
      } else {
        checkServerFreshness();
      }
    };

    const handleOffline = () => setStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', checkServerFreshness);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', checkServerFreshness);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, currentUser?.id, dispatchEdits, flashCell, onUnauthorized]);

  useEffect(() => {
    if (authToken && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          event: 'presence:hello',
          payload: { section: activeSection },
        })
      );
    }
  }, [activeSection, authToken, currentUser?.displayName, currentUser?.role]);

  const activePeriodData: PeriodData = useMemo(() => {
    if (snapshot.periods[selectedPeriodKey]) {
      return snapshot.periods[selectedPeriodKey];
    }
    const { year, month } = parsePeriodKey(selectedPeriodKey);
    return buildEmptyPeriod(year, month, snapshot.employees);
  }, [selectedPeriodKey, snapshot.employees, snapshot.periods]);

  const selectPeriod = useCallback(
    async (year: number, month: number) => {
      const key = formatPeriodKey(year, month);
      setSelectedPeriodKey(key);
      if (!authToken || snapshot.periods[key]) return;

      const res = await authFetch('/api/periods/ensure', {
        method: 'POST',
        body: JSON.stringify({ year, month }),
      });
      if (res.ok) {
        const data = (await res.json()) as { revision: number; period: PeriodData };
        setSnapshot((prev) => ({
          ...prev,
          revision: data.revision,
          periods: { ...prev.periods, [data.period.periodKey]: data.period },
        }));
      }
    },
    [authFetch, authToken, snapshot.periods]
  );

  // Zero-ms optimistic local state + cross-tab BroadcastChannel + microtask WebSocket dispatch
  const queueCellEdits = useCallback(
    (edits: { empId: string; dayIdx: number; code: string; remark?: string; periodKey?: string }[]) => {
      if (edits.length === 0 || !authToken) return;

      const now = new Date().toISOString();
      const mutations: QueuedCellMutation[] = [];
      const optimisticByPeriod = new Map<string, CellDeltaPayload[]>();

      setSnapshot((prev) => {
        const nextPeriods = { ...prev.periods };
        for (const edit of edits) {
          const pKey = edit.periodKey ?? selectedPeriodKey;
          const period = nextPeriods[pKey] ?? activePeriodData;
          const nextCells = { ...period.cells };
          const row = [...(nextCells[edit.empId] ?? [])];
          const existing = row[edit.dayIdx] ?? {
            code: '',
            version: 0,
            updatedBy: actorName,
            updatedAt: now,
          };
          const val = validateAndNormalizeAttendance(edit.code);
          const nextCode = val.valid ? val.canonicalCode : edit.code;
          const nextRecord: CellRecord = {
            code: nextCode,
            shifts: val.valid ? val.shifts : existing.shifts,
            remark: edit.remark !== undefined ? edit.remark || undefined : existing.remark,
            version: existing.version,
            updatedBy: actorName,
            updatedAt: now,
          };
          mutations.push({
            id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            periodKey: pKey,
            empId: edit.empId,
            dayIdx: edit.dayIdx,
            code: edit.code,
            remark: edit.remark !== undefined ? edit.remark : existing.remark,
            expectedVersion: existing.version,
            queuedAt: now,
          });
          row[edit.dayIdx] = nextRecord;
          nextCells[edit.empId] = row;
          nextPeriods[pKey] = { ...period, cells: nextCells };

          const list = optimisticByPeriod.get(pKey) ?? [];
          list.push({ periodKey: pKey, empId: edit.empId, dayIdx: edit.dayIdx, record: nextRecord });
          optimisticByPeriod.set(pKey, list);
        }
        return { ...prev, periods: nextPeriods };
      });

      // Mirror instantly across open tabs (<0.1ms)
      for (const [periodKey, applied] of optimisticByPeriod) {
        postLocalBus('attendance:local', { periodKey, applied });
      }

      setConflictKeys((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        const next = { ...prev };
        for (const e of edits) {
          const pKey = e.periodKey ?? selectedPeriodKey;
          delete next[`${pKey}|${e.empId}|${e.dayIdx}`];
        }
        return next;
      });

      pendingEditsRef.current.push(...mutations);
      if (!microtaskScheduledRef.current) {
        microtaskScheduledRef.current = true;
        queueMicrotask(() => {
          microtaskScheduledRef.current = false;
          const batch = pendingEditsRef.current;
          pendingEditsRef.current = [];
          dispatchEdits(batch);
        });
      }
    },
    [activePeriodData, actorName, authToken, dispatchEdits, postLocalBus, selectedPeriodKey]
  );

  const addEmployee = useCallback(
    async (employee: Partial<EmployeeRow>): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/employees', {
        method: 'POST',
        body: JSON.stringify({ employee, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        employees?: EmployeeRow[];
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not add employee.');
        return { ok: false, error: body.error };
      }
      if (body.employees) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          employees: body.employees!,
        }));
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch]
  );

  const bulkImportEmployees = useCallback(
    async (
      employees: Partial<EmployeeRow>[]
    ): Promise<{ ok: boolean; addedCount?: number; skippedIds?: string[]; error?: string }> => {
      const res = await authFetch('/api/employees/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ employees }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        addedCount?: number;
        skippedIds?: string[];
        employees?: EmployeeRow[];
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Bulk import failed.');
        return { ok: false, error: body.error };
      }
      if (body.employees) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          employees: body.employees!,
        }));
      }
      setSyncError('');
      return { ok: true, addedCount: body.addedCount, skippedIds: body.skippedIds };
    },
    [authFetch]
  );

  const bulkEmployeeAction = useCallback(
    async (payload: {
      ids: string[];
      action: 'activate' | 'hold' | 'resign' | 'terminate' | 'transfer' | 'delete';
      date?: string;
      reason?: string;
      departmentOrContractor?: string;
      shiftDefault?: 'A' | 'B' | 'C' | 'G';
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/employees/bulk-action', {
        method: 'POST',
        body: JSON.stringify({ ...payload, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        employees?: EmployeeRow[];
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Bulk action failed.');
        return { ok: false, error: body.error };
      }
      if (body.employees) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          employees: body.employees!,
        }));
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch]
  );

  const updateEmployee = useCallback(
    async (
      empId: string,
      updates: Partial<EmployeeRow> & { effectiveDate?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch(`/api/employees/${encodeURIComponent(empId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ updates, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        employees?: EmployeeRow[];
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not update employee.');
        return { ok: false, error: body.error };
      }
      if (body.employees) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          employees: body.employees!,
        }));
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch]
  );

  const deleteEmployee = useCallback(
    async (empId: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch(`/api/employees/${encodeURIComponent(empId)}`, {
        method: 'DELETE',
        body: JSON.stringify({ clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        employees?: EmployeeRow[];
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not delete employee.');
        return { ok: false, error: body.error };
      }
      if (body.employees) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          employees: body.employees!,
        }));
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch]
  );

  const updateManpower = useCallback(
    async (key: string, row: FamilyGroupRow) => {
      setSnapshot((prev) => {
        const target = prev.periods[selectedPeriodKey] ?? activePeriodData;
        return {
          ...prev,
          periods: {
            ...prev.periods,
            [selectedPeriodKey]: {
              ...target,
              familyGroup: { ...target.familyGroup, [key]: row },
            },
          },
        };
      });
      postLocalBus('manpower:local', { periodKey: selectedPeriodKey, key, row });

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            event: 'manpower:commit',
            payload: { periodKey: selectedPeriodKey, key, row },
          })
        );
        return;
      }
      await authFetch('/api/manpower', {
        method: 'PUT',
        body: JSON.stringify({ periodKey: selectedPeriodKey, key, row, clientId }),
      });
    },
    [activePeriodData, authFetch, clientId, postLocalBus, selectedPeriodKey]
  );

  const updateHolidays = useCallback(
    async (holidays: Record<number, string>) => {
      setSnapshot((prev) => {
        const target = prev.periods[selectedPeriodKey] ?? activePeriodData;
        return {
          ...prev,
          periods: {
            ...prev.periods,
            [selectedPeriodKey]: { ...target, holidays },
          },
        };
      });

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            event: 'holidays:commit',
            payload: { periodKey: selectedPeriodKey, holidays },
          })
        );
        return;
      }
      await authFetch('/api/holidays', {
        method: 'PUT',
        body: JSON.stringify({ periodKey: selectedPeriodKey, holidays, clientId }),
      });
    },
    [activePeriodData, authFetch, clientId, selectedPeriodKey]
  );

  const saveView = useCallback(
    async (view: SavedView) => {
      const res = await authFetch('/api/views', {
        method: 'POST',
        body: JSON.stringify({ view }),
      });
      if (res.ok) {
        const data = (await res.json()) as { savedViews: SavedView[] };
        setSnapshot((prev) => ({ ...prev, savedViews: data.savedViews }));
      }
    },
    [authFetch]
  );

  const deleteView = useCallback(
    async (id: string) => {
      const res = await authFetch(`/api/views/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = (await res.json()) as { savedViews: SavedView[] };
        setSnapshot((prev) => ({ ...prev, savedViews: data.savedViews }));
      }
    },
    [authFetch]
  );

  const togglePeriodLock = useCallback(
    async (locked: boolean, reason: string, scope?: 'month' | 'week' | 'day', targetKey?: number) => {
      const res = await authFetch('/api/period/lock', {
        method: 'POST',
        body: JSON.stringify({ periodKey: selectedPeriodKey, locked, scope, targetKey, reason }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setSyncError(body.error || 'Failed to update period lock.');
      }
    },
    [authFetch, selectedPeriodKey]
  );

  const resetWorkspace = useCallback(async () => {
    const res = await authFetch('/api/sync/reset', {
      method: 'POST',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setSyncError(body.error || 'Reset failed.');
    } else {
      const data = (await res.json()) as { snapshot: SyncStateSnapshot };
      setSnapshot(data.snapshot);
      setSyncError('');
    }
  }, [authFetch]);

  const forceResync = useCallback(async () => {
    setStatus('connecting');
    const queued = loadOfflineQueue();
    if (queued.length > 0) {
      await flushHttpFallback(queued);
    }
    const res = await authFetch('/api/sync/state');
    if (res.ok) {
      const data = (await res.json()) as {
        snapshot: SyncStateSnapshot;
        operators: ConnectedOperator[];
      };
      setSnapshot(data.snapshot);
      setOperators(data.operators);
      setStatus('synced');
      setLastSyncedAt(new Date().toISOString());
    }
  }, [authFetch, flushHttpFallback]);

  const createDepartment = useCallback(
    async (payload: {
      name: string;
      code?: string;
      type: DepartmentType;
      headName?: string;
      defaultShift?: 'A' | 'B' | 'C' | 'G';
      color?: DepartmentColor;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/departments', {
        method: 'POST',
        body: JSON.stringify({ ...payload, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        departments?: DepartmentRecord[];
        revision?: number;
        audit?: AuditEntry;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not create department.');
        return { ok: false, error: body.error };
      }
      if (body.departments) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          departments: body.departments!,
          auditLog:
            body.audit && !prev.auditLog.some((a) => a.id === body.audit!.id)
              ? [body.audit, ...prev.auditLog].slice(0, 180)
              : prev.auditLog,
        }));
        postLocalBus('departments:local', { departments: body.departments });
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch, postLocalBus]
  );

  const updateDepartment = useCallback(
    async (
      id: string,
      updates: Partial<DepartmentRecord>
    ): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch(`/api/departments/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...updates, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        departments?: DepartmentRecord[];
        employees?: EmployeeRow[];
        revision?: number;
        audit?: AuditEntry;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not update department.');
        return { ok: false, error: body.error };
      }
      if (body.departments) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          departments: body.departments!,
          employees: body.employees ?? prev.employees,
          auditLog:
            body.audit && !prev.auditLog.some((a) => a.id === body.audit!.id)
              ? [body.audit, ...prev.auditLog].slice(0, 180)
              : prev.auditLog,
        }));
        postLocalBus('departments:local', { departments: body.departments });
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch, postLocalBus]
  );

  const deleteDepartment = useCallback(
    async (id: string, reassignTo?: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch(`/api/departments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ reassignTo, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        departments?: DepartmentRecord[];
        employees?: EmployeeRow[];
        revision?: number;
        audit?: AuditEntry;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Could not delete department.');
        return { ok: false, error: body.error };
      }
      if (body.departments) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          departments: body.departments!,
          employees: body.employees ?? prev.employees,
          auditLog:
            body.audit && !prev.auditLog.some((a) => a.id === body.audit!.id)
              ? [body.audit, ...prev.auditLog].slice(0, 180)
              : prev.auditLog,
        }));
        postLocalBus('departments:local', { departments: body.departments });
      }
      setSyncError('');
      return { ok: true };
    },
    [authFetch, postLocalBus]
  );

  // ================= NEW DOMAIN MUTATIONS =================
  const addOtRecord = useCallback(
    async (payload: {
      empId: string;
      dayIdx: number;
      otShift: OtShiftOption;
      hours: number;
      minutes: number;
      startTime?: string;
      endTime?: string;
      reason: string;
      periodKey?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = payload.periodKey ?? selectedPeriodKey;
      const res = await authFetch('/api/ot', {
        method: 'POST',
        body: JSON.stringify({ ...payload, periodKey: targetPeriod, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; records?: OtRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to save overtime record.');
        return { ok: false, error: body.error };
      }
      if (body.records) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          otRecords: { ...prev.otRecords, [targetPeriod]: body.records! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const updateOtRecord = useCallback(
    async (
      id: string,
      updates: {
        otShift?: OtShiftOption;
        hours?: number;
        minutes?: number;
        startTime?: string;
        endTime?: string;
        reason?: string;
        periodKey?: string;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = updates.periodKey ?? selectedPeriodKey;
      const res = await authFetch(`/api/ot/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...updates, periodKey: targetPeriod, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; records?: OtRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to update overtime record.');
        return { ok: false, error: body.error };
      }
      if (body.records) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          otRecords: { ...prev.otRecords, [targetPeriod]: body.records! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const deleteOtRecord = useCallback(
    async (id: string, periodKey?: string): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = periodKey ?? selectedPeriodKey;
      const res = await authFetch(`/api/ot/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: JSON.stringify({ periodKey: targetPeriod, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; records?: OtRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to delete overtime record.');
        return { ok: false, error: body.error };
      }
      if (body.records) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          otRecords: { ...prev.otRecords, [targetPeriod]: body.records! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const approveOtRecord = useCallback(
    async (
      id: string,
      status: 'approved' | 'rejected' | 'pending',
      rejectionReason?: string,
      periodKey?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = periodKey ?? selectedPeriodKey;
      const res = await authFetch(`/api/ot/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: JSON.stringify({ periodKey: targetPeriod, status, rejectionReason, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; records?: OtRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to update OT approval status.');
        return { ok: false, error: body.error };
      }
      if (body.records) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          otRecords: { ...prev.otRecords, [targetPeriod]: body.records! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const updateSettings = useCallback(
    async (nextSettings: Partial<SystemSettings>, note?: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: nextSettings, note, clientId: clientIdRef.current }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        settings?: SystemSettings;
        periods?: Record<string, PeriodData>;
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to save Settings.');
        return { ok: false, error: body.error };
      }
      if (body.settings) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          settings: body.settings!,
          periods: body.periods ?? prev.periods,
        }));
      }
      return { ok: true };
    },
    [authFetch]
  );

  const addLeaveRecord = useCallback(
    async (payload: {
      empId: string;
      dayIdx: number;
      leaveType: EmployeeLeaveRecord['leaveType'];
      duration: 'full' | 'half';
      reason?: string;
      periodKey?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({ ...payload, periodKey: payload.periodKey ?? selectedPeriodKey }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; leaveRecords?: EmployeeLeaveRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to record employee leave.');
        return { ok: false, error: body.error };
      }
      if (body.leaveRecords) {
        setSnapshot((prev) => ({ ...prev, revision: body.revision ?? prev.revision + 1, leaveRecords: body.leaveRecords! }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const deleteLeaveRecord = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch(`/api/leaves/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => ({}))) as { error?: string; leaveRecords?: EmployeeLeaveRecord[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to delete leave record.');
        return { ok: false, error: body.error };
      }
      if (body.leaveRecords) {
        setSnapshot((prev) => ({ ...prev, revision: body.revision ?? prev.revision + 1, leaveRecords: body.leaveRecords! }));
      }
      return { ok: true };
    },
    [authFetch]
  );

  const addCoffAdjustment = useCallback(
    async (payload: {
      empId: string;
      type: CoffLedgerEntry['type'];
      hours: number;
      credits: number;
      reason: string;
      date?: string;
      periodKey?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/coff/adjust', {
        method: 'POST',
        body: JSON.stringify({ ...payload, periodKey: payload.periodKey ?? selectedPeriodKey }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; coffLedger?: CoffLedgerEntry[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to record COFF adjustment.');
        return { ok: false, error: body.error };
      }
      if (body.coffLedger) {
        setSnapshot((prev) => ({ ...prev, revision: body.revision ?? prev.revision + 1, coffLedger: body.coffLedger! }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const saveRotationGroups = useCallback(
    async (rotationGroups: RotationGroup[]): Promise<{ ok: boolean; error?: string }> => {
      const res = await authFetch('/api/rotations', {
        method: 'PUT',
        body: JSON.stringify({ rotationGroups }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; rotationGroups?: RotationGroup[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to save rotation groups.');
        return { ok: false, error: body.error };
      }
      if (body.rotationGroups) {
        setSnapshot((prev) => ({ ...prev, revision: body.revision ?? prev.revision + 1, rotationGroups: body.rotationGroups! }));
      }
      return { ok: true };
    },
    [authFetch]
  );

  const generateMonthlyRoster = useCallback(
    async (periodKey?: string): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = periodKey ?? selectedPeriodKey;
      const res = await authFetch('/api/rotations/generate', {
        method: 'POST',
        body: JSON.stringify({ periodKey: targetPeriod }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; roster?: ShiftRosterEntry[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to generate roster.');
        return { ok: false, error: body.error };
      }
      if (body.roster) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          rosters: { ...prev.rosters, [targetPeriod]: body.roster! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const overrideRosterShift = useCallback(
    async (payload: { empId: string; dayIdx: number; plannedShift: ShiftCode; note?: string; periodKey?: string }): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = payload.periodKey ?? selectedPeriodKey;
      const res = await authFetch('/api/rotations/override', {
        method: 'POST',
        body: JSON.stringify({ ...payload, periodKey: targetPeriod }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; roster?: ShiftRosterEntry[]; revision?: number };
      if (!res.ok) {
        setSyncError(body.error || 'Failed to override roster.');
        return { ok: false, error: body.error };
      }
      if (body.roster) {
        setSnapshot((prev) => ({
          ...prev,
          revision: body.revision ?? prev.revision + 1,
          rosters: { ...prev.rosters, [targetPeriod]: body.roster! },
        }));
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  const updateClosingWorkflow = useCallback(
    async (payload: {
      action: 'toggle_step' | 'approve_supervisor' | 'approve_hr' | 'lock' | 'reopen';
      step?: number;
      note?: string;
      reason?: string;
      snapshotMetrics?: MonthlyClosingMetrics;
      periodKey?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const targetPeriod = payload.periodKey ?? selectedPeriodKey;
      const res = await authFetch('/api/closing/update', {
        method: 'POST',
        body: JSON.stringify({ ...payload, periodKey: targetPeriod }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        closing?: MonthlyClosingRecord;
        periodLocked?: boolean;
        revision?: number;
      };
      if (!res.ok) {
        setSyncError(body.error || 'Closing action failed.');
        return { ok: false, error: body.error };
      }
      if (body.closing) {
        setSnapshot((prev) => {
          const target = prev.periods[targetPeriod];
          return {
            ...prev,
            revision: body.revision ?? prev.revision + 1,
            closings: { ...prev.closings, [targetPeriod]: body.closing! },
            periods: target
              ? { ...prev.periods, [targetPeriod]: { ...target, locked: Boolean(body.periodLocked) } }
              : prev.periods,
          };
        });
      }
      return { ok: true };
    },
    [authFetch, selectedPeriodKey]
  );

  return {
    snapshot,
    selectedPeriodKey,
    activePeriodData,
    selectPeriod,
    operators,
    status,
    clientId,
    offlineQueue,
    flashKeys,
    conflictKeys,
    syncError,
    lastSyncedAt,
    clearSyncError: () => setSyncError(''),
    queueCellEdits,
    addEmployee,
    bulkImportEmployees,
    bulkEmployeeAction,
    updateEmployee,
    deleteEmployee,
    createDepartment,
    updateDepartment,
    deleteDepartment,
    updateManpower,
    updateHolidays,
    saveView,
    deleteView,
    togglePeriodLock,
    resetWorkspace,
    forceResync,
    addOtRecord,
    updateOtRecord,
    deleteOtRecord,
    approveOtRecord,
    updateSettings,
    addLeaveRecord,
    deleteLeaveRecord,
    addCoffAdjustment,
    saveRotationGroups,
    generateMonthlyRoster,
    overrideRosterShift,
    updateClosingWorkflow,
  };
}
