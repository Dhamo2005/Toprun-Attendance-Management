import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildEmptyPeriod,
  buildHistoricalSeedPeriods,
  buildInitialDepartments,
  DEFAULT_PERIOD_KEY,
  EMPLOYEES_SEED,
  INITIAL_FAMILY_GROUP,
  INITIAL_HOLIDAYS,
  INITIAL_SAVED_VIEWS,
  isSafePhotoUrl,
  makeDepartmentCode,
  maskMobile,
  parsePeriodKey,
} from './src/data/seedDecember2026.ts';
import { createDefaultRotationGroups, createDefaultSettings } from './src/data/defaultPolicies.ts';
import { validateAndNormalizeAttendance } from './src/engines/attendanceParser.ts';
import { derivePeriodHolidaysMap } from './src/engines/calendarEngine.ts';
import { CURRENT_SCHEMA_VERSION, migrateLegacySnapshot, type MigrationInput } from './src/engines/migration.ts';
import { computeOtRecordTotalHours } from './src/engines/otEngine.ts';
import { generateMonthlyRosterFromGroups } from './src/engines/rotationEngine.ts';
import type {
  AuditEntry,
  Category,
  CellDeltaPayload,
  CellRecord,
  CoffLedgerEntry,
  ConnectedOperator,
  DepartmentColor,
  DepartmentRecord,
  DepartmentType,
  EmployeeLeaveRecord,
  EmployeeRow,
  EmployeeStatus,
  FamilyGroupRow,
  LifecycleEvent,
  MonthlyClosingMetrics,
  MonthlyClosingRecord,
  OtRecord,
  OtShiftOption,
  PeriodData,
  RotationGroup,
  SavedView,
  ShiftCode,
  ShiftRosterEntry,
  SyncStateSnapshot,
  SystemSettings,
  UserAccount,
  UserRole,
} from './src/types/attendance.ts';

interface ServerUserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  employeeId?: string;
  photoUrl?: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt?: string;
  failedAttempts?: number;
  lockedUntil?: string;
}

interface ServerStore extends SyncStateSnapshot {
  users: ServerUserRecord[];
}

interface SessionRecord {
  token: string;
  userId: string;
  stayLoggedIn: boolean;
  loginAt: number;
  lastActiveAt: number;
  expiresAt: number;
}

interface WsClientEntry {
  operator: ConnectedOperator;
  token: string;
  userId: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: ServerUserRecord;
  authToken?: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const STORE_DIR = path.resolve(__dirname, '.data');
const STORE_PATH = path.join(STORE_DIR, 'sync-store.json');
const NORMAL_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour for normal sessions
const STAY_LOGGED_IN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours sliding window for stay-logged-in
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 2 * 60 * 1000;
const VALID_ROLES: UserRole[] = ['admin', 'hr', 'supervisor', 'viewer'];
const VALID_STATUSES: EmployeeStatus[] = ['active', 'hold', 'resigned', 'terminated'];

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

function safeEqualSecret(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function toPublicUser(u: ServerUserRecord): UserAccount {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    employeeId: u.employeeId,
    photoUrl: u.photoUrl,
    isActive: u.isActive,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

function normalizeEmployeeSeed(emp: EmployeeRow): EmployeeRow {
  const rawStatus = String(emp.status ?? 'active');
  const status: EmployeeStatus =
    rawStatus === 'separated'
      ? 'resigned'
      : VALID_STATUSES.includes(rawStatus as EmployeeStatus)
      ? (rawStatus as EmployeeStatus)
      : 'active';

  const history: LifecycleEvent[] = Array.isArray(emp.lifecycleHistory)
    ? [...emp.lifecycleHistory]
    : [
        {
          id: `lc-join-${emp.id}`,
          type: 'joined',
          date: emp.doj ?? '2024-01-01',
          recordedBy: 'System',
          recordedAt: '2026-01-01T00:00:00.000Z',
        },
        ...(emp.dor
          ? [
              {
                id: `lc-exit-${emp.id}`,
                type: (status === 'terminated' ? 'terminated' : 'resigned') as LifecycleEvent['type'],
                date: emp.dor,
                reason: emp.exitReason,
                recordedBy: 'System',
                recordedAt: '2026-01-01T00:00:00.000Z',
              },
            ]
          : []),
      ];

  return {
    ...emp,
    status,
    lifecycleHistory: history,
  };
}

function createSeedSnapshot(existingUsers: ServerUserRecord[] = []): ServerStore {
  const now = new Date().toISOString();
  const employees = EMPLOYEES_SEED.map((e) => normalizeEmployeeSeed({ ...e }));
  const periods = buildHistoricalSeedPeriods(employees);
  const departments = buildInitialDepartments(employees);
  const migrated = migrateLegacySnapshot({
    revision: 1,
    activePeriod: DEFAULT_PERIOD_KEY,
    periods,
    employees,
    departments,
    savedViews: [...INITIAL_SAVED_VIEWS],
    auditLog: [
      {
        id: 'audit-init',
        timestamp: now,
        actor: 'System',
        role: 'admin',
        target: 'December 2026 Import',
        detail: 'Imported & normalized 116-employee dataset into shift details, OT records, leaves, and calendar settings',
      },
    ],
    settings: createDefaultSettings(),
    rotationGroups: createDefaultRotationGroups(),
  });
  // Pre-generate planned December 2026 roster from default rotation groups
  const dec = migrated.periods[DEFAULT_PERIOD_KEY];
  if (dec) {
    migrated.rosters[DEFAULT_PERIOD_KEY] = generateMonthlyRosterFromGroups({
      periodKey: DEFAULT_PERIOD_KEY,
      year: dec.year,
      month: dec.month,
      daysInMonth: dec.daysInMonth,
      groups: migrated.rotationGroups,
      actor: 'System',
    });
  }
  return {
    ...migrated,
    users: existingUsers,
  };
}

interface LegacyFlatStore {
  schemaVersion?: number;
  revision?: number;
  periodLabel?: string;
  periodLocked?: boolean;
  employees?: EmployeeRow[];
  departments?: DepartmentRecord[];
  cells?: Record<string, CellRecord[]>;
  holidays?: Record<number, string>;
  familyGroup?: Record<string, FamilyGroupRow>;
  savedViews?: SavedView[];
  auditLog?: AuditEntry[];
  users?: ServerUserRecord[];
  activePeriod?: string;
  periods?: Record<string, PeriodData>;
  settings?: SystemSettings;
  otRecords?: Record<string, OtRecord[]>;
  leaveRecords?: EmployeeLeaveRecord[];
  coffLedger?: CoffLedgerEntry[];
  rotationGroups?: RotationGroup[];
  rosters?: Record<string, ShiftRosterEntry[]>;
  closings?: Record<string, MonthlyClosingRecord>;
}

const VALID_DEPT_COLORS: DepartmentColor[] = [
  'blue',
  'emerald',
  'violet',
  'amber',
  'rose',
  'teal',
  'indigo',
  'slate',
];

function mergeDepartmentsFromStore(
  saved: DepartmentRecord[] | undefined,
  employees: EmployeeRow[]
): DepartmentRecord[] {
  const defaults = buildInitialDepartments(employees);
  if (!Array.isArray(saved) || saved.length === 0) {
    return defaults;
  }
  const byName = new Map<string, DepartmentRecord>();
  for (const d of saved) {
    const name = String(d.name ?? '').trim().toUpperCase();
    if (!name) continue;
    byName.set(name, {
      id: d.id || `dept-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      code: String(d.code ?? makeDepartmentCode(name)).trim().toUpperCase() || makeDepartmentCode(name),
      type: d.type === 'contractor' ? 'contractor' : 'department',
      headName: d.headName?.trim() || undefined,
      defaultShift: d.defaultShift && ['A', 'B', 'C', 'G'].includes(d.defaultShift) ? d.defaultShift : 'G',
      color: VALID_DEPT_COLORS.includes(d.color as DepartmentColor) ? d.color : 'blue',
      isActive: d.isActive !== false,
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: d.updatedAt,
    });
  }
  for (const emp of employees) {
    const name = String(emp.departmentOrContractor ?? '').trim().toUpperCase();
    if (name && !byName.has(name)) {
      byName.set(name, {
        id: `dept-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || byName.size}`,
        name,
        code: makeDepartmentCode(name),
        type: emp.category === 'CL' ? 'contractor' : 'department',
        defaultShift: emp.shiftDefault ?? 'A',
        color: VALID_DEPT_COLORS[byName.size % VALID_DEPT_COLORS.length],
        isActive: true,
        createdAt: new Date().toISOString(),
      });
    }
  }
  return Array.from(byName.values());
}

function loadStore(): ServerStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as LegacyFlatStore;
      if (parsed && typeof parsed.revision === 'number') {
        const seedEmps = EMPLOYEES_SEED.map((e) => normalizeEmployeeSeed({ ...e }));
        const existingEmps = Array.isArray(parsed.employees)
          ? parsed.employees.map((emp) => {
              const seedMatch = seedEmps.find((s) => s.id === emp.id);
              return normalizeEmployeeSeed({
                ...seedMatch,
                ...emp,
              });
            })
          : seedEmps;

        // Add any newly seeded historical employees missing from legacy store
        const existingIds = new Set(existingEmps.map((e) => e.id));
        const mergedEmps = [
          ...existingEmps,
          ...seedEmps.filter((s) => !existingIds.has(s.id)),
        ];

        const users = Array.isArray(parsed.users) ? parsed.users : [];
        let periods: Record<string, PeriodData>;

        if (parsed.periods && typeof parsed.periods === 'object' && Object.keys(parsed.periods).length > 0) {
          periods = parsed.periods;
        } else {
          // Migrate legacy single-month flat format cleanly
          periods = buildHistoricalSeedPeriods(mergedEmps);
          if (parsed.cells) {
            periods[DEFAULT_PERIOD_KEY] = {
              periodKey: DEFAULT_PERIOD_KEY,
              year: 2026,
              month: 12,
              label: parsed.periodLabel ?? 'December 2026',
              daysInMonth: 31,
              locked: Boolean(parsed.periodLocked),
              cells: parsed.cells,
              holidays: parsed.holidays ?? { ...INITIAL_HOLIDAYS },
              familyGroup: parsed.familyGroup ?? { ...INITIAL_FAMILY_GROUP },
            };
          }
        }

        // Ensure every employee has a cell array in every period
        const now = new Date().toISOString();
        for (const period of Object.values(periods)) {
          for (const emp of mergedEmps) {
            if (!period.cells[emp.id]) {
              period.cells[emp.id] = Array.from({ length: period.daysInMonth }, () => ({
                code: '',
                version: 1,
                updatedBy: 'System',
                updatedAt: now,
              }));
            }
          }
        }

        const migrated = migrateLegacySnapshot({
          schemaVersion: parsed.schemaVersion,
          revision: parsed.revision,
          activePeriod: parsed.activePeriod ?? DEFAULT_PERIOD_KEY,
          periods,
          employees: mergedEmps,
          departments: mergeDepartmentsFromStore(parsed.departments, mergedEmps),
          savedViews: Array.isArray(parsed.savedViews) ? parsed.savedViews : [...INITIAL_SAVED_VIEWS],
          auditLog: Array.isArray(parsed.auditLog)
            ? (parsed.auditLog.map((a) => ({
                ...a,
                role: (a.role as UserRole) || 'viewer',
              })))
            : [],
          settings: parsed.settings,
          otRecords: parsed.otRecords,
          leaveRecords: parsed.leaveRecords,
          coffLedger: parsed.coffLedger,
          rotationGroups: parsed.rotationGroups,
          rosters: parsed.rosters,
          closings: parsed.closings,
        } satisfies MigrationInput);

        if ((parsed.schemaVersion ?? 1) < CURRENT_SCHEMA_VERSION) {
          migrated.auditLog = [
            {
              id: `audit-mig-${Date.now()}`,
              timestamp: now,
              actor: 'System',
              role: 'admin' as UserRole,
              target: 'Schema v2 Migration',
              detail: 'Normalized cell codes to A/B/C/G shift details and separated OT, Leave, COFF & Calendar records',
            },
            ...migrated.auditLog,
          ].slice(0, 180);
        }

        return {
          ...migrated,
          users,
        };
      }
    }
  } catch (err) {
    console.warn('Failed to load persisted sync store, using seed:', err);
  }
  return createSeedSnapshot([]);
}

let store: ServerStore = loadStore();
const sessions = new Map<string, SessionRecord>();

let persistInFlight = false;
let persistDirty = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function flushPersistAsync() {
  if (persistInFlight) {
    persistDirty = true;
    return;
  }
  persistInFlight = true;
  persistDirty = false;
  try {
    await fs.promises.mkdir(STORE_DIR, { recursive: true });
    await fs.promises.writeFile(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist sync store:', err);
  } finally {
    persistInFlight = false;
    if (persistDirty) {
      void flushPersistAsync();
    }
  }
}

function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushPersistAsync();
  }, 40);
}

function appendAudit(actor: string, role: UserRole, target: string, detail: string) {
  const entry: AuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actor,
    role,
    target,
    detail,
  };
  store.auditLog = [entry, ...store.auditLog].slice(0, 180);
  return entry;
}

function ensurePeriodInStore(periodKey: string): PeriodData {
  const { year, month } = parsePeriodKey(periodKey);
  const canonical = `${year}-${String(month).padStart(2, '0')}`;
  if (!store.periods[canonical]) {
    store.periods[canonical] = buildEmptyPeriod(year, month, store.employees);
  }
  return store.periods[canonical];
}

function sanitizeEmployeesForRole(employees: EmployeeRow[], role: UserRole): EmployeeRow[] {
  if (role === 'admin' || role === 'hr') {
    return employees;
  }
  return employees.map((emp) => ({
    ...emp,
    mobile: emp.mobile ? maskMobile(emp.mobile, role) : undefined,
  }));
}

function sanitizeEmployeeForRole(emp: EmployeeRow, role: UserRole): EmployeeRow {
  if (role === 'admin' || role === 'hr') return emp;
  return {
    ...emp,
    mobile: emp.mobile ? maskMobile(emp.mobile, role) : undefined,
  };
}

function ensureDepartmentInStore(name: string, category?: Category) {
  const cleanName = name.trim().toUpperCase();
  if (!cleanName) return;
  if (store.departments.some((d) => d.name === cleanName)) return;
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const idBase = `dept-${slug || Date.now()}`;
  const id = store.departments.some((d) => d.id === idBase) ? `${idBase}-${Date.now().toString(36)}` : idBase;
  store.departments = [
    ...store.departments,
    {
      id,
      name: cleanName,
      code: makeDepartmentCode(cleanName),
      type: category === 'CL' ? 'contractor' : 'department',
      defaultShift: 'G',
      color: VALID_DEPT_COLORS[store.departments.length % VALID_DEPT_COLORS.length],
      isActive: true,
      createdAt: new Date().toISOString(),
    },
  ];
}

function buildClientSnapshot(role: UserRole): SyncStateSnapshot {
  return {
    schemaVersion: store.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    revision: store.revision,
    activePeriod: store.activePeriod,
    periods: store.periods,
    employees: sanitizeEmployeesForRole(store.employees, role),
    departments: store.departments,
    savedViews: store.savedViews,
    auditLog: store.auditLog,
    settings: store.settings,
    otRecords: store.otRecords,
    leaveRecords: store.leaveRecords,
    coffLedger: store.coffLedger,
    rotationGroups: store.rotationGroups,
    rosters: store.rosters,
    closings: store.closings,
  };
}

function createSessionForUser(
  userId: string,
  stayLoggedIn: boolean = false
): {
  token: string;
  stayLoggedIn: boolean;
  expiresInMs: number;
  expiresAt: number;
} {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const ttlMs = stayLoggedIn ? STAY_LOGGED_IN_TTL_MS : NORMAL_SESSION_TTL_MS;
  const expiresAt = now + ttlMs;
  sessions.set(token, {
    token,
    userId,
    stayLoggedIn,
    loginAt: now,
    lastActiveAt: now,
    expiresAt,
  });
  return { token, stayLoggedIn, expiresInMs: ttlMs, expiresAt };
}

function getSessionUser(token: string | null): ServerUserRecord | null {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  const now = Date.now();

  // If expired by absolute timeout
  if (session.expiresAt <= now) {
    sessions.delete(token);
    return null;
  }

  // Normal sessions strictly logout within 1 hour of login or 1 hour of inactivity
  if (!session.stayLoggedIn && (now - session.loginAt >= NORMAL_SESSION_TTL_MS)) {
    sessions.delete(token);
    return null;
  }

  const user = store.users.find((u) => u.id === session.userId);
  if (!user || !user.isActive) {
    sessions.delete(token);
    return null;
  }

  // Record user activity
  session.lastActiveAt = now;
  if (session.stayLoggedIn) {
    // "It should stay for 24 hours and continues if in active else it should automatically logout for stayinlogged"
    session.expiresAt = now + STAY_LOGGED_IN_TTL_MS;
  }
  return user;
}

// Periodic cleanup of expired sessions & stale WebSocket connections (every 30s)
setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    const isExpired =
      session.expiresAt <= now ||
      (!session.stayLoggedIn && now - session.loginAt >= NORMAL_SESSION_TTL_MS);
    if (isExpired) {
      sessions.delete(token);
      for (const [ws, entry] of clients) {
        if (entry.token === token) {
          try {
            ws.close(4401, 'Session expired');
          } catch {
            // Ignore socket closure errors
          }
          clients.delete(ws);
        }
      }
    }
  }
}, 30 * 1000);

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const user = getSessionUser(token);
  if (!user || !token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

function requireRole(...allowed: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

const app = express();
app.use(express.json({ limit: '3mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const clients = new Map<WebSocket, WsClientEntry>();

function revokeUserSessions(userId: string) {
  for (const [token, session] of sessions) {
    if (session.userId === userId) {
      sessions.delete(token);
    }
  }
  for (const [ws, entry] of clients) {
    if (entry.userId === userId) {
      ws.close(4401, 'Session revoked');
      clients.delete(ws);
    }
  }
}

function getLiveOperators(): ConnectedOperator[] {
  return Array.from(clients.values()).map((c) => c.operator);
}

function broadcast(event: string, payload: unknown, exclude?: WebSocket) {
  const frame = JSON.stringify({ event, payload, revision: store.revision });
  for (const [ws] of clients) {
    if (ws !== exclude && ws.readyState === WebSocket.OPEN) {
      ws.send(frame);
    }
  }
}

function broadcastEmployeesDelta(
  extra: {
    addedEmpIds?: string[];
    deletedEmpIds?: string[];
    deletedEmpId?: string;
    audit?: AuditEntry;
    sourceClientId?: string;
  }
) {
  const privilegedFrame = JSON.stringify({
    event: 'employees:delta',
    revision: store.revision,
    payload: {
      employees: sanitizeEmployeesForRole(store.employees, 'admin'),
      ...extra,
    },
  });
  const maskedFrame = JSON.stringify({
    event: 'employees:delta',
    revision: store.revision,
    payload: {
      employees: sanitizeEmployeesForRole(store.employees, 'supervisor'),
      ...extra,
    },
  });
  for (const [ws, entry] of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      const isPriv = entry.operator.role === 'admin' || entry.operator.role === 'hr';
      ws.send(isPriv ? privilegedFrame : maskedFrame);
    }
  }
}

function broadcastSyncInitAll() {
  const ops = getLiveOperators();
  const privFrame = JSON.stringify({
    event: 'sync:init',
    revision: store.revision,
    payload: { snapshot: buildClientSnapshot('admin'), operators: ops },
  });
  const maskedFrame = JSON.stringify({
    event: 'sync:init',
    revision: store.revision,
    payload: { snapshot: buildClientSnapshot('supervisor'), operators: ops },
  });
  for (const [ws, entry] of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      const isPriv = entry.operator.role === 'admin' || entry.operator.role === 'hr';
      ws.send(isPriv ? privFrame : maskedFrame);
    }
  }
}

function broadcastPresence() {
  broadcast('presence:update', getLiveOperators());
}

wss.on('connection', (ws) => {
  const clientId = `op-${Math.random().toString(36).slice(2, 8)}`;

  const authTimeout = setTimeout(() => {
    if (!clients.has(ws)) {
      ws.close(4401, 'Authentication timeout');
    }
  }, 5000);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as {
        event?: string;
        token?: string;
        payload?: Record<string, unknown>;
      };

      if (msg.event === 'auth') {
        clearTimeout(authTimeout);
        const token = typeof msg.token === 'string' ? msg.token : '';
        const user = getSessionUser(token);
        if (!user) {
          ws.send(JSON.stringify({ event: 'auth:error', payload: { error: 'Invalid or expired session.' } }));
          ws.close(4401, 'Unauthorized');
          return;
        }
        const section =
          typeof msg.payload?.section === 'string' ? msg.payload.section.slice(0, 24) : 'overview';

        clients.set(ws, {
          token,
          userId: user.id,
          operator: {
            clientId,
            name: user.displayName,
            role: user.role,
            section,
            connectedAt: new Date().toISOString(),
          },
        });

        ws.send(
          JSON.stringify({
            event: 'sync:init',
            revision: store.revision,
            payload: {
              clientId,
              snapshot: buildClientSnapshot(user.role),
              operators: getLiveOperators(),
            },
          })
        );
        broadcastPresence();
        return;
      }

      const entry = clients.get(ws);
      if (!entry) {
        ws.send(JSON.stringify({ event: 'auth:error', payload: { error: 'Unauthenticated WebSocket frame.' } }));
        ws.close(4401, 'Unauthorized');
        return;
      }

      const activeUser = getSessionUser(entry.token);
      if (!activeUser) {
        clients.delete(ws);
        ws.close(4401, 'Session expired');
        broadcastPresence();
        return;
      }

      if (msg.event === 'ping') {
        ws.send(
          JSON.stringify({
            event: 'pong',
            revision: store.revision,
            payload: { ts: msg.payload?.ts, serverTs: Date.now() },
          })
        );
      } else if (msg.event === 'presence:hello' && msg.payload) {
        entry.operator.name = activeUser.displayName;
        entry.operator.role = activeUser.role;
        entry.operator.section = String(msg.payload.section || entry.operator.section).slice(0, 24);
        clients.set(ws, entry);
        broadcastPresence();
      } else if (msg.event === 'sync:check') {
        const clientRev = Number(msg.payload?.revision ?? -1);
        if (clientRev !== store.revision) {
          ws.send(
            JSON.stringify({
              event: 'sync:init',
              revision: store.revision,
              payload: {
                clientId,
                snapshot: buildClientSnapshot(activeUser.role),
                operators: getLiveOperators(),
              },
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              event: 'sync:up-to-date',
              revision: store.revision,
              payload: { operators: getLiveOperators(), serverTs: Date.now() },
            })
          );
        }
      } else if (msg.event === 'sync:request') {
        ws.send(
          JSON.stringify({
            event: 'sync:init',
            revision: store.revision,
            payload: {
              clientId,
              snapshot: buildClientSnapshot(activeUser.role),
              operators: getLiveOperators(),
            },
          })
        );
      } else if (msg.event === 'attendance:commit' && msg.payload) {
        const requestId = typeof msg.payload.requestId === 'string' ? msg.payload.requestId : undefined;
        const periodKey = typeof msg.payload.periodKey === 'string' ? msg.payload.periodKey : store.activePeriod;
        const edits = Array.isArray(msg.payload.edits) ? (msg.payload.edits as BatchCellEdit[]) : [];
        const result = applyAttendanceBatch(activeUser, periodKey, edits, clientId, ws);
        ws.send(
          JSON.stringify({
            event: 'attendance:ack',
            revision: store.revision,
            payload: { requestId, ...result },
          })
        );
      } else if (msg.event === 'manpower:commit' && msg.payload) {
        const periodKey = typeof msg.payload.periodKey === 'string' ? msg.payload.periodKey : store.activePeriod;
        const key = typeof msg.payload.key === 'string' ? msg.payload.key : '';
        const row = msg.payload.row as FamilyGroupRow | undefined;
        const result = applyManpowerUpdate(activeUser, periodKey, key, row, clientId, ws);
        ws.send(
          JSON.stringify({
            event: 'manpower:ack',
            revision: store.revision,
            payload: result,
          })
        );
      } else if (msg.event === 'holidays:commit' && msg.payload) {
        const periodKey = typeof msg.payload.periodKey === 'string' ? msg.payload.periodKey : store.activePeriod;
        const holidays = (msg.payload.holidays ?? {}) as Record<number, string>;
        const result = applyHolidaysUpdate(activeUser, periodKey, holidays, clientId, ws);
        ws.send(
          JSON.stringify({
            event: 'holidays:ack',
            revision: store.revision,
            payload: result,
          })
        );
      }
    } catch {
      // Ignore malformed frames
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    if (clients.delete(ws)) {
      broadcastPresence();
    }
  });
});

// Public Auth Status & First-Run Setup
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', revision: store.revision, clients: clients.size, periods: Object.keys(store.periods).length });
});

app.get('/api/auth/status', (_req, res) => {
  res.json({
    needsSetup: store.users.length === 0,
    requiresPasscode: Boolean(process.env.ADMIN_SETUP_PASSCODE),
  });
});

app.post('/api/auth/setup-admin', (req, res) => {
  if (store.users.length > 0) {
    res.status(409).json({ error: 'Initial administrator already exists. Please sign in.' });
    return;
  }

  const { username, displayName, password, setupPasscode } = (req.body ?? {}) as {
    username?: string;
    displayName?: string;
    password?: string;
    setupPasscode?: string;
  };

  const envPasscode = process.env.ADMIN_SETUP_PASSCODE;
  if (envPasscode) {
    if (typeof setupPasscode !== 'string' || !safeEqualSecret(setupPasscode, envPasscode)) {
      res.status(403).json({ error: 'Invalid admin setup passcode.' });
      return;
    }
  }

  const cleanUsername = String(username ?? '').trim().toLowerCase();
  const cleanName = String(displayName ?? '').trim().slice(0, 48);
  const rawPassword = String(password ?? '');

  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' });
    return;
  }
  if (!cleanName) {
    res.status(400).json({ error: 'Full display name is required.' });
    return;
  }
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const now = new Date().toISOString();
  const adminUser: ServerUserRecord = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    username: cleanUsername,
    displayName: cleanName,
    role: 'admin',
    passwordHash: hashPassword(rawPassword),
    isActive: true,
    createdAt: now,
    lastLoginAt: now,
    failedAttempts: 0,
  };

  store.users = [adminUser];
  store.revision += 1;
  appendAudit(adminUser.displayName, 'admin', 'Auth Setup', `Initialized administrator account @${cleanUsername}`);
  schedulePersist();

  const session = createSessionForUser(adminUser.id, true);
  res.status(201).json({
    token: session.token,
    user: toPublicUser(adminUser),
    stayLoggedIn: session.stayLoggedIn,
    expiresInMs: session.expiresInMs,
    expiresAt: session.expiresAt,
  });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password, stayLoggedIn } = (req.body ?? {}) as {
    username?: string;
    password?: string;
    stayLoggedIn?: boolean;
  };
  const cleanUsername = String(username ?? '').trim().toLowerCase();
  const rawPassword = String(password ?? '');

  if (!cleanUsername || !rawPassword) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const user = store.users.find((u) => u.username === cleanUsername);
  if (user?.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    const secs = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 1000);
    res.status(429).json({ error: `Account temporarily locked due to failed logins. Retry in ${secs}s.` });
    return;
  }

  if (!user || !verifyPassword(rawPassword, user.passwordHash)) {
    if (user) {
      const nextFails = (user.failedAttempts ?? 0) + 1;
      user.failedAttempts = nextFails;
      if (nextFails >= MAX_FAILED_ATTEMPTS) {
        user.lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
        user.failedAttempts = 0;
      }
      schedulePersist();
    }
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  if (!user.isActive) {
    res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
    return;
  }

  user.failedAttempts = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date().toISOString();
  schedulePersist();

  const session = createSessionForUser(user.id, Boolean(stayLoggedIn));
  res.json({
    token: session.token,
    user: toPublicUser(user),
    stayLoggedIn: session.stayLoggedIn,
    expiresInMs: session.expiresInMs,
    expiresAt: session.expiresAt,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    sessions.delete(token);
    for (const [ws, entry] of clients) {
      if (entry.token === token) {
        ws.close(1000, 'Signed out');
        clients.delete(ws);
      }
    }
    broadcastPresence();
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: toPublicUser(req.authUser!) });
});

// Self-service Profile Management
app.patch('/api/profile/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { displayName, photoUrl, currentPassword, newPassword } = (req.body ?? {}) as {
    displayName?: string;
    photoUrl?: string;
    currentPassword?: string;
    newPassword?: string;
  };

  if (displayName !== undefined) {
    const clean = displayName.trim().slice(0, 48);
    if (!clean) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    user.displayName = clean;
  }

  if (photoUrl !== undefined) {
    if (photoUrl === '') {
      user.photoUrl = undefined;
    } else if (!isSafePhotoUrl(photoUrl)) {
      res.status(400).json({ error: 'Invalid photo format. Use JPG, PNG, or WebP.' });
      return;
    } else {
      user.photoUrl = photoUrl;
    }
  }

  if (newPassword !== undefined && newPassword !== '') {
    if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be 8–128 characters.' });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
  }

  for (const [, entry] of clients) {
    if (entry.userId === user.id) {
      entry.operator.name = user.displayName;
    }
  }
  broadcastPresence();
  schedulePersist();
  res.json({ user: toPublicUser(user) });
});

// Admin User & Role Management
app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ users: store.users.map(toPublicUser) });
});

app.post('/api/users', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const actorUser = req.authUser!;
  const { username, displayName, role, password, employeeId, photoUrl } = (req.body ?? {}) as {
    username?: string;
    displayName?: string;
    role?: UserRole;
    password?: string;
    employeeId?: string;
    photoUrl?: string;
  };

  const cleanUsername = String(username ?? '').trim().toLowerCase();
  const cleanName = String(displayName ?? '').trim().slice(0, 48);
  const rawPassword = String(password ?? '');

  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' });
    return;
  }
  if (!cleanName) {
    res.status(400).json({ error: 'Display name is required.' });
    return;
  }
  if (!role || !VALID_ROLES.includes(role)) {
    res.status(400).json({ error: 'Valid role is required.' });
    return;
  }
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Initial password must be 8–128 characters.' });
    return;
  }
  if (store.users.some((u) => u.username === cleanUsername)) {
    res.status(409).json({ error: `Username @${cleanUsername} already exists.` });
    return;
  }
  if (photoUrl && !isSafePhotoUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid photo format.' });
    return;
  }

  const newUser: ServerUserRecord = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    username: cleanUsername,
    displayName: cleanName,
    role,
    employeeId: employeeId?.trim().toUpperCase() || undefined,
    photoUrl: photoUrl || undefined,
    passwordHash: hashPassword(rawPassword),
    isActive: true,
    createdAt: new Date().toISOString(),
    failedAttempts: 0,
  };

  store.users = [...store.users, newUser];
  store.revision += 1;
  appendAudit(actorUser.displayName, 'admin', `User @${cleanUsername}`, `Created ${role} user ${cleanName}`);
  schedulePersist();

  res.status(201).json({
    user: toPublicUser(newUser),
    users: store.users.map(toPublicUser),
  });
});

app.patch('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const actorUser = req.authUser!;
  const targetId = req.params.id;
  const target = store.users.find((u) => u.id === targetId);
  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const { displayName, role, isActive, employeeId, photoUrl, password } = (req.body ?? {}) as {
    displayName?: string;
    role?: UserRole;
    isActive?: boolean;
    employeeId?: string;
    photoUrl?: string;
    password?: string;
  };

  const nextRole = role ?? target.role;
  const nextActive = isActive !== undefined ? Boolean(isActive) : target.isActive;

  if (!VALID_ROLES.includes(nextRole)) {
    res.status(400).json({ error: 'Invalid role specified.' });
    return;
  }

  const activeAdminCount = store.users.filter((u) => u.role === 'admin' && u.isActive).length;
  const wasActiveAdmin = target.role === 'admin' && target.isActive;
  const staysActiveAdmin = nextRole === 'admin' && nextActive;
  if (wasActiveAdmin && !staysActiveAdmin && activeAdminCount <= 1) {
    res.status(400).json({ error: 'Cannot demote or deactivate the last active administrator.' });
    return;
  }

  if (displayName !== undefined) {
    const clean = displayName.trim().slice(0, 48);
    if (!clean) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    target.displayName = clean;
  }

  if (employeeId !== undefined) {
    target.employeeId = employeeId.trim().toUpperCase() || undefined;
  }

  if (photoUrl !== undefined) {
    if (photoUrl === '') {
      target.photoUrl = undefined;
    } else if (!isSafePhotoUrl(photoUrl)) {
      res.status(400).json({ error: 'Invalid photo format.' });
      return;
    } else {
      target.photoUrl = photoUrl;
    }
  }

  if (password !== undefined && password !== '') {
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be 8–128 characters.' });
      return;
    }
    target.passwordHash = hashPassword(password);
  }

  target.role = nextRole;
  target.isActive = nextActive;

  if (!nextActive) {
    revokeUserSessions(target.id);
  } else {
    for (const [, entry] of clients) {
      if (entry.userId === target.id) {
        entry.operator.name = target.displayName;
        entry.operator.role = target.role;
      }
    }
    broadcastPresence();
  }

  store.revision += 1;
  appendAudit(
    actorUser.displayName,
    'admin',
    `User @${target.username}`,
    `Updated profile/role (${target.role}, ${target.isActive ? 'active' : 'disabled'})`
  );
  schedulePersist();

  res.json({
    user: toPublicUser(target),
    users: store.users.map(toPublicUser),
  });
});

app.delete('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const actorUser = req.authUser!;
  const targetId = req.params.id;
  if (targetId === actorUser.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }

  const target = store.users.find((u) => u.id === targetId);
  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const activeAdminCount = store.users.filter((u) => u.role === 'admin' && u.isActive).length;
  if (target.role === 'admin' && target.isActive && activeAdminCount <= 1) {
    res.status(400).json({ error: 'Cannot delete the last active administrator.' });
    return;
  }

  revokeUserSessions(target.id);
  store.users = store.users.filter((u) => u.id !== targetId);
  store.revision += 1;
  appendAudit(actorUser.displayName, 'admin', `User @${target.username}`, `Deleted account ${target.displayName}`);
  schedulePersist();

  res.json({ users: store.users.map(toPublicUser) });
});

// Protected Workspace Snapshot
app.get('/api/sync/state', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({
    snapshot: buildClientSnapshot(req.authUser!.role),
    operators: getLiveOperators(),
  });
});

// Admin Department & Contractor Management
app.get('/api/departments', requireAuth, (_req, res) => {
  res.json({ revision: store.revision, departments: store.departments });
});

app.post('/api/departments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { name, code, type, headName, defaultShift, color, clientId } = (req.body ?? {}) as {
    name?: string;
    code?: string;
    type?: DepartmentType;
    headName?: string;
    defaultShift?: 'A' | 'B' | 'C' | 'G';
    color?: DepartmentColor;
    clientId?: string;
  };

  const cleanName = String(name ?? '').trim().toUpperCase().slice(0, 60);
  if (!cleanName) {
    res.status(400).json({ error: 'Department or contractor name is required.' });
    return;
  }
  if (store.departments.some((d) => d.name.toUpperCase() === cleanName)) {
    res.status(409).json({ error: `"${cleanName}" already exists.` });
    return;
  }

  const cleanCode =
    String(code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) ||
    makeDepartmentCode(cleanName);
  const deptType: DepartmentType = type === 'contractor' ? 'contractor' : 'department';
  const shift = defaultShift && ['A', 'B', 'C', 'G'].includes(defaultShift) ? defaultShift : 'G';
  const deptColor = VALID_DEPT_COLORS.includes(color as DepartmentColor)
    ? (color as DepartmentColor)
    : VALID_DEPT_COLORS[store.departments.length % VALID_DEPT_COLORS.length];

  const now = new Date().toISOString();
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const idBase = `dept-${slug || 'unit'}`;
  const id = store.departments.some((d) => d.id === idBase)
    ? `${idBase}-${Date.now().toString(36)}`
    : idBase;

  const created: DepartmentRecord = {
    id,
    name: cleanName,
    code: cleanCode,
    type: deptType,
    headName: headName?.trim().slice(0, 60) || undefined,
    defaultShift: shift,
    color: deptColor,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  store.departments = [...store.departments, created];
  store.revision += 1;
  const audit = appendAudit(
    user.displayName,
    user.role,
    'Department Management',
    `Created ${deptType} "${created.name}" (${created.code})`
  );
  schedulePersist();
  broadcast('departments:delta', { departments: store.departments, audit, sourceClientId: clientId });

  res.status(201).json({
    revision: store.revision,
    department: created,
    departments: store.departments,
    audit,
  });
});

app.patch('/api/departments/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const targetId = String(req.params.id);
  const idx = store.departments.findIndex((d) => d.id === targetId);
  if (idx === -1) {
    res.status(404).json({ error: 'Department not found.' });
    return;
  }

  const current = store.departments[idx];
  const { name, code, type, headName, defaultShift, color, isActive, clientId } = (req.body ?? {}) as {
    name?: string;
    code?: string;
    type?: DepartmentType;
    headName?: string;
    defaultShift?: 'A' | 'B' | 'C' | 'G';
    color?: DepartmentColor;
    isActive?: boolean;
    clientId?: string;
  };

  const nextName =
    name !== undefined ? String(name).trim().toUpperCase().slice(0, 60) || current.name : current.name;

  if (
    nextName !== current.name &&
    store.departments.some((d) => d.id !== targetId && d.name.toUpperCase() === nextName)
  ) {
    res.status(409).json({ error: `Department "${nextName}" already exists.` });
    return;
  }

  const nextCode =
    code !== undefined
      ? String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || current.code
      : current.code;

  const updated: DepartmentRecord = {
    ...current,
    name: nextName,
    code: nextCode,
    type: type === 'contractor' || type === 'department' ? type : current.type,
    headName: headName !== undefined ? headName.trim().slice(0, 60) || undefined : current.headName,
    defaultShift:
      defaultShift && ['A', 'B', 'C', 'G'].includes(defaultShift) ? defaultShift : current.defaultShift,
    color: VALID_DEPT_COLORS.includes(color as DepartmentColor) ? color : current.color,
    isActive: typeof isActive === 'boolean' ? isActive : current.isActive,
    updatedAt: new Date().toISOString(),
  };

  store.departments = store.departments.map((d, i) => (i === idx ? updated : d));

  let renamedEmployees = 0;
  if (nextName !== current.name) {
    store.employees = store.employees.map((emp) => {
      if (emp.departmentOrContractor.toUpperCase() !== current.name.toUpperCase()) return emp;
      renamedEmployees += 1;
      return {
        ...emp,
        departmentOrContractor: nextName,
      };
    });
  }

  store.revision += 1;
  const renameNote =
    nextName !== current.name
      ? ` (renamed from "${current.name}", updated ${renamedEmployees} personnel)`
      : '';
  const audit = appendAudit(
    user.displayName,
    user.role,
    'Department Management',
    `Updated ${updated.type} "${updated.name}"${renameNote}`
  );
  schedulePersist();

  if (renamedEmployees > 0) {
    broadcastSyncInitAll();
  } else {
    broadcast('departments:delta', { departments: store.departments, audit, sourceClientId: clientId });
  }

  res.json({
    revision: store.revision,
    department: updated,
    departments: store.departments,
    employees: renamedEmployees > 0 ? sanitizeEmployeesForRole(store.employees, user.role) : undefined,
    audit,
  });
});

app.delete('/api/departments/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const targetId = String(req.params.id);
  const current = store.departments.find((d) => d.id === targetId);
  if (!current) {
    res.status(404).json({ error: 'Department not found.' });
    return;
  }

  const body = (req.body ?? {}) as { reassignTo?: string; clientId?: string };
  const reassignTo = String(body.reassignTo ?? req.query.reassignTo ?? '')
    .trim()
    .toUpperCase();

  const assignedCount = store.employees.filter(
    (e) => e.departmentOrContractor.toUpperCase() === current.name.toUpperCase()
  ).length;

  if (assignedCount > 0 && !reassignTo) {
    res.status(400).json({
      error: `${assignedCount} employee(s) are assigned to "${current.name}". Choose a department to reassign them to before deleting.`,
    });
    return;
  }

  if (reassignTo && reassignTo === current.name.toUpperCase()) {
    res.status(400).json({ error: 'Select a different department for reassignment.' });
    return;
  }

  let reassigned = 0;
  if (assignedCount > 0 && reassignTo) {
    ensureDepartmentInStore(reassignTo, current.type === 'contractor' ? 'CL' : 'STAFF');
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    store.employees = store.employees.map((emp) => {
      if (emp.departmentOrContractor.toUpperCase() !== current.name.toUpperCase()) return emp;
      reassigned += 1;
      return {
        ...emp,
        departmentOrContractor: reassignTo,
        lifecycleHistory: [
          ...(emp.lifecycleHistory ?? []),
          {
            id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'transferred',
            date: today,
            reason: `Reassigned from ${current.name} to ${reassignTo}`,
            recordedBy: user.displayName,
            recordedAt: now,
          },
        ],
      };
    });
  }

  store.departments = store.departments.filter((d) => d.id !== targetId);
  store.revision += 1;
  const audit = appendAudit(
    user.displayName,
    user.role,
    'Department Management',
    `Deleted ${current.type} "${current.name}"${reassigned > 0 ? ` (reassigned ${reassigned} to ${reassignTo})` : ''}`
  );
  schedulePersist();

  if (reassigned > 0) {
    broadcastSyncInitAll();
  } else {
    broadcast('departments:delta', { departments: store.departments, audit, sourceClientId: body.clientId });
  }

  res.json({
    revision: store.revision,
    departments: store.departments,
    employees: reassigned > 0 ? sanitizeEmployeesForRole(store.employees, user.role) : undefined,
    audit,
  });
});

// Ensure / Open Historical or Future Period (Year + Month)
app.post('/api/periods/ensure', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { year, month } = (req.body ?? {}) as { year?: number; month?: number };
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2020 || y > 2035 || !Number.isInteger(m) || m < 1 || m > 12) {
    res.status(400).json({ error: 'Year (2020–2035) and month (1–12) are required.' });
    return;
  }

  const key = `${y}-${String(m).padStart(2, '0')}`;
  const existed = Boolean(store.periods[key]);
  const period = ensurePeriodInStore(key);

  if (!existed) {
    store.revision += 1;
    const audit = appendAudit(user.displayName, user.role, `Period ${period.label}`, `Opened attendance sheet for ${period.label}`);
    schedulePersist();
    broadcast('period:ensure', { period, audit });
  }

  res.json({ revision: store.revision, period });
});

// Employee CRUD & Lifecycle Management
app.post('/api/employees', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { employee, clientId } = (req.body ?? {}) as {
    employee?: Partial<EmployeeRow>;
    clientId?: string;
  };

  const empId = String(employee?.id ?? '').trim().toUpperCase();
  const name = String(employee?.name ?? '').trim().toUpperCase();
  const category = (employee?.category ?? 'CL') as Category;
  const fallbackDept = store.departments.find((d) => d.isActive && d.type === (category === 'CL' ? 'contractor' : 'department'))?.name || 'GENERAL';
  const dept = String(employee?.departmentOrContractor ?? fallbackDept).trim().toUpperCase() || fallbackDept;

  if (!empId || !name || !['STAFF', 'DET', 'TRAINEE', 'CL'].includes(category)) {
    res.status(400).json({ error: 'Employee ID, Name, and valid Category are required.' });
    return;
  }

  if (store.employees.some((e) => e.id === empId)) {
    res.status(409).json({ error: `Employee ID ${empId} already exists.` });
    return;
  }

  if (employee?.photoUrl && !isSafePhotoUrl(employee.photoUrl)) {
    res.status(400).json({ error: 'Invalid employee photo format.' });
    return;
  }

  ensureDepartmentInStore(dept, category);

  const now = new Date().toISOString();
  const doj = employee?.doj || now.slice(0, 10);
  const status: EmployeeStatus = VALID_STATUSES.includes(employee?.status as EmployeeStatus)
    ? (employee?.status as EmployeeStatus)
    : 'active';

  const newEmp: EmployeeRow = {
    id: empId,
    name,
    category,
    departmentOrContractor: dept,
    supervisor: employee?.supervisor?.trim().toUpperCase() || undefined,
    shiftDefault: employee?.shiftDefault ?? 'A',
    status,
    doj,
    dor: employee?.dor?.trim() || undefined,
    exitReason: employee?.exitReason?.trim() || undefined,
    mobile: employee?.mobile?.trim() || undefined,
    photoUrl: employee?.photoUrl || undefined,
    notes: employee?.notes?.trim() || undefined,
    lifecycleHistory: [
      {
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'joined',
        date: doj,
        recordedBy: user.displayName,
        recordedAt: now,
      },
    ],
  };

  for (const period of Object.values(store.periods)) {
    period.cells[newEmp.id] = Array.from({ length: period.daysInMonth }, () => ({
      code: '',
      version: 1,
      updatedBy: user.displayName,
      updatedAt: now,
    }));
  }

  store.employees = [...store.employees, newEmp];
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, `Employee ${newEmp.id}`, `Added ${newEmp.name} (${newEmp.category})`);
  schedulePersist();

  broadcastSyncInitAll();

  res.status(201).json({
    revision: store.revision,
    employee: sanitizeEmployeeForRole(newEmp, user.role),
    employees: sanitizeEmployeesForRole(store.employees, user.role),
    departments: store.departments,
    audit,
  });
});

app.post('/api/employees/bulk-import', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { employees: incoming } = (req.body ?? {}) as { employees?: Partial<EmployeeRow>[] };
  if (!Array.isArray(incoming) || incoming.length === 0) {
    res.status(400).json({ error: 'Provide at least one employee row to import.' });
    return;
  }

  const now = new Date().toISOString();
  const added: EmployeeRow[] = [];
  const skippedIds: string[] = [];
  const existingIds = new Set(store.employees.map((e) => e.id));

  for (const item of incoming.slice(0, 200)) {
    const empId = String(item.id ?? '').trim().toUpperCase();
    const name = String(item.name ?? '').trim().toUpperCase();
    const category = (item.category ?? 'CL') as Category;
    if (!empId || !name || !['STAFF', 'DET', 'TRAINEE', 'CL'].includes(category) || existingIds.has(empId)) {
      if (empId) skippedIds.push(empId);
      continue;
    }
    existingIds.add(empId);
    const doj = item.doj?.trim() || now.slice(0, 10);
    const deptName = String(item.departmentOrContractor ?? 'GENERAL').trim().toUpperCase() || 'GENERAL';
    ensureDepartmentInStore(deptName, category);
    const emp: EmployeeRow = {
      id: empId,
      name,
      category,
      departmentOrContractor: deptName,
      supervisor: item.supervisor?.trim().toUpperCase() || undefined,
      shiftDefault: item.shiftDefault && ['A', 'B', 'C', 'G'].includes(item.shiftDefault) ? item.shiftDefault : 'A',
      status: 'active',
      doj,
      mobile: item.mobile?.trim() || undefined,
      notes: item.notes?.trim() || undefined,
      lifecycleHistory: [
        {
          id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'joined',
          date: doj,
          recordedBy: user.displayName,
          recordedAt: now,
        },
      ],
    };

    for (const period of Object.values(store.periods)) {
      period.cells[emp.id] = Array.from({ length: period.daysInMonth }, () => ({
        code: '',
        version: 1,
        updatedBy: user.displayName,
        updatedAt: now,
      }));
    }
    added.push(emp);
  }

  if (added.length > 0) {
    store.employees = [...store.employees, ...added];
    store.revision += 1;
    appendAudit(user.displayName, user.role, 'Bulk Import', `Imported ${added.length} new employees (${skippedIds.length} skipped)`);
    schedulePersist();
    broadcastSyncInitAll();
  }

  res.status(201).json({
    revision: store.revision,
    addedCount: added.length,
    skippedIds,
    employees: sanitizeEmployeesForRole(store.employees, user.role),
  });
});

app.post('/api/employees/bulk-action', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const {
    ids,
    action,
    date,
    reason,
    departmentOrContractor,
    shiftDefault,
    clientId,
  } = (req.body ?? {}) as {
    ids?: string[];
    action?: 'activate' | 'hold' | 'resign' | 'terminate' | 'transfer' | 'delete';
    date?: string;
    reason?: string;
    departmentOrContractor?: string;
    shiftDefault?: 'A' | 'B' | 'C' | 'G';
    clientId?: string;
  };

  if (!Array.isArray(ids) || ids.length === 0 || !action) {
    res.status(400).json({ error: 'Select employees and a valid action.' });
    return;
  }

  if (action === 'delete' && user.role !== 'admin' && user.role !== 'hr') {
    res.status(403).json({ error: 'Only Admin or HR can delete employee records.' });
    return;
  }

  const targetSet = new Set(ids.map((id) => String(id).toUpperCase()));
  const now = new Date().toISOString();
  const effectiveDate = date?.trim() || now.slice(0, 10);

  if (action === 'delete') {
    const beforeCount = store.employees.length;
    store.employees = store.employees.filter((e) => !targetSet.has(e.id));
    for (const period of Object.values(store.periods)) {
      for (const id of targetSet) {
        delete period.cells[id];
      }
    }
    const removedCount = beforeCount - store.employees.length;
    store.revision += 1;
    const audit = appendAudit(user.displayName, user.role, 'Bulk Moderation', `Deleted ${removedCount} employee record(s)`);
    schedulePersist();
    broadcastSyncInitAll();
    res.json({
      revision: store.revision,
      affected: removedCount,
      employees: sanitizeEmployeesForRole(store.employees, user.role),
      audit,
    });
    return;
  }

  let affected = 0;
  store.employees = store.employees.map((emp) => {
    if (!targetSet.has(emp.id)) return emp;
    affected += 1;
    const history = [...(emp.lifecycleHistory ?? [])];

    if (action === 'activate') {
      const wasExited = emp.status === 'resigned' || emp.status === 'terminated';
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: wasExited ? 'rejoined' : 'activated',
        date: effectiveDate,
        reason: reason?.trim() || (wasExited ? 'Rehired / Rejoined' : 'Reactivated'),
        recordedBy: user.displayName,
        recordedAt: now,
      });
      return {
        ...emp,
        status: 'active',
        doj: wasExited ? effectiveDate : emp.doj,
        dor: undefined,
        exitReason: undefined,
        lifecycleHistory: history,
      };
    }

    if (action === 'hold') {
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'hold',
        date: effectiveDate,
        reason: reason?.trim() || 'Placed on hold',
        recordedBy: user.displayName,
        recordedAt: now,
      });
      return { ...emp, status: 'hold', lifecycleHistory: history };
    }

    if (action === 'resign' || action === 'terminate') {
      const nextStatus: EmployeeStatus = action === 'terminate' ? 'terminated' : 'resigned';
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: action === 'terminate' ? 'terminated' : 'resigned',
        date: effectiveDate,
        reason: reason?.trim() || (action === 'terminate' ? 'Terminated' : 'Resigned'),
        recordedBy: user.displayName,
        recordedAt: now,
      });
      return {
        ...emp,
        status: nextStatus,
        dor: effectiveDate,
        exitReason: reason?.trim() || (action === 'terminate' ? 'Attendance / Policy' : 'Personal / Relocated'),
        lifecycleHistory: history,
      };
    }

    // transfer
    const nextDept = departmentOrContractor?.trim().toUpperCase() || emp.departmentOrContractor;
    if (nextDept) ensureDepartmentInStore(nextDept, emp.category);
    const nextShift = shiftDefault ?? emp.shiftDefault;
    history.push({
      id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'transferred',
      date: effectiveDate,
      reason: `Assigned to ${nextDept} (Shift ${nextShift})`,
      recordedBy: user.displayName,
      recordedAt: now,
    });
    return {
      ...emp,
      departmentOrContractor: nextDept,
      shiftDefault: nextShift,
      lifecycleHistory: history,
    };
  });

  store.revision += 1;
  const audit = appendAudit(
    user.displayName,
    user.role,
    'Bulk Moderation',
    `Applied "${action}" to ${affected} employee(s)`
  );
  schedulePersist();
  broadcastEmployeesDelta({ audit, sourceClientId: clientId });

  res.json({
    revision: store.revision,
    affected,
    employees: sanitizeEmployeesForRole(store.employees, user.role),
    audit,
  });
});

app.patch('/api/employees/:id', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const targetId = String(req.params.id).toUpperCase();
  const { updates, clientId } = (req.body ?? {}) as {
    updates?: Partial<EmployeeRow> & { effectiveDate?: string };
    clientId?: string;
  };

  const idx = store.employees.findIndex((e) => e.id === targetId);
  if (idx === -1) {
    res.status(404).json({ error: `Employee ${targetId} not found.` });
    return;
  }

  if (updates?.photoUrl !== undefined && updates.photoUrl !== '' && !isSafePhotoUrl(updates.photoUrl)) {
    res.status(400).json({ error: 'Invalid employee photo format.' });
    return;
  }

  const current = store.employees[idx];
  const incomingMobile = updates?.mobile;
  const nextMobile =
    incomingMobile === undefined || incomingMobile.includes('•')
      ? current.mobile
      : incomingMobile.trim() || undefined;

  const nextStatus: EmployeeStatus =
    updates?.status && VALID_STATUSES.includes(updates.status) ? updates.status : current.status;

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const history = [...(current.lifecycleHistory ?? [])];

  let nextDor = updates?.dor !== undefined ? updates.dor || undefined : current.dor;
  let nextExitReason = updates?.exitReason !== undefined ? updates.exitReason || undefined : current.exitReason;
  let nextDoj = updates?.doj !== undefined ? updates.doj : current.doj;

  if (nextStatus !== current.status) {
    if (nextStatus === 'resigned' || nextStatus === 'terminated') {
      nextDor = updates?.dor || updates?.effectiveDate || today;
      nextExitReason = updates?.exitReason || current.exitReason || 'Personal / Relocated';
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: nextStatus === 'terminated' ? 'terminated' : 'resigned',
        date: nextDor,
        reason: nextExitReason,
        recordedBy: user.displayName,
        recordedAt: now,
      });
    } else if (nextStatus === 'active') {
      const wasExited = current.status === 'resigned' || current.status === 'terminated';
      const effDate = updates?.effectiveDate || today;
      if (wasExited) {
        nextDoj = updates?.doj || effDate;
        nextDor = undefined;
        nextExitReason = undefined;
      }
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: wasExited ? 'rejoined' : 'activated',
        date: effDate,
        reason: updates?.notes || (wasExited ? 'Rejoined workforce' : 'Activated'),
        recordedBy: user.displayName,
        recordedAt: now,
      });
    } else if (nextStatus === 'hold') {
      history.push({
        id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'hold',
        date: updates?.effectiveDate || today,
        reason: updates?.notes || 'Placed on hold',
        recordedBy: user.displayName,
        recordedAt: now,
      });
    }
  }

  const nextDeptName =
    updates?.departmentOrContractor !== undefined
      ? updates.departmentOrContractor.trim().toUpperCase() || current.departmentOrContractor
      : current.departmentOrContractor;
  if (nextDeptName !== current.departmentOrContractor) {
    ensureDepartmentInStore(nextDeptName, updates?.category ?? current.category);
  }

  const next: EmployeeRow = {
    ...current,
    name: updates?.name !== undefined ? updates.name.trim().toUpperCase() || current.name : current.name,
    category: updates?.category ?? current.category,
    departmentOrContractor: nextDeptName,
    supervisor:
      updates?.supervisor !== undefined ? updates.supervisor.trim().toUpperCase() || undefined : current.supervisor,
    shiftDefault: updates?.shiftDefault ?? current.shiftDefault,
    status: nextStatus,
    doj: nextDoj,
    dor: nextDor,
    exitReason: nextExitReason,
    mobile: nextMobile,
    photoUrl:
      updates?.photoUrl !== undefined
        ? updates.photoUrl === ''
          ? undefined
          : updates.photoUrl
        : current.photoUrl,
    notes: updates?.notes !== undefined ? updates.notes.trim() || undefined : current.notes,
    lifecycleHistory: history,
  };

  store.employees[idx] = next;
  store.revision += 1;
  const statusChange = current.status !== next.status ? ` (status: ${next.status})` : '';
  const audit = appendAudit(user.displayName, user.role, `Employee ${targetId}`, `Updated profile for ${next.name}${statusChange}`);
  schedulePersist();

  broadcastEmployeesDelta({ audit, sourceClientId: clientId });

  res.json({
    revision: store.revision,
    employee: sanitizeEmployeeForRole(next, user.role),
    employees: sanitizeEmployeesForRole(store.employees, user.role),
  });
});

app.delete('/api/employees/:id', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const targetId = String(req.params.id).toUpperCase();
  const { clientId } = (req.body ?? {}) as { clientId?: string };

  const existing = store.employees.find((e) => e.id === targetId);
  if (!existing) {
    res.status(404).json({ error: `Employee ${targetId} not found.` });
    return;
  }

  store.employees = store.employees.filter((e) => e.id !== targetId);
  for (const period of Object.values(store.periods)) {
    delete period.cells[targetId];
  }
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, `Employee ${targetId}`, `Removed ${existing.name} (${existing.category})`);
  schedulePersist();

  broadcastEmployeesDelta({ deletedEmpId: targetId, audit, sourceClientId: clientId });

  res.json({
    revision: store.revision,
    employees: sanitizeEmployeesForRole(store.employees, user.role),
  });
});

interface BatchCellEdit {
  empId: string;
  dayIdx: number;
  code: string;
  remark?: string;
  expectedVersion?: number;
}

function applyAttendanceBatch(
  user: ServerUserRecord,
  periodKey: string,
  edits: BatchCellEdit[],
  clientId?: string,
  excludeWs?: WebSocket
): {
  ok: boolean;
  statusCode: number;
  error?: string;
  revision: number;
  periodKey: string;
  applied: CellDeltaPayload[];
  conflicts: { empId: string; dayIdx: number; serverRecord: CellRecord }[];
  rejected: { empId: string; dayIdx: number; reason: string }[];
  audit?: AuditEntry;
} {
  if (!['admin', 'hr', 'supervisor'].includes(user.role)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Insufficient permissions for this action.',
      revision: store.revision,
      periodKey,
      applied: [],
      conflicts: [],
      rejected: [],
    };
  }
  if (!Array.isArray(edits) || edits.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'No edits provided.',
      revision: store.revision,
      periodKey,
      applied: [],
      conflicts: [],
      rejected: [],
    };
  }

  const period = ensurePeriodInStore(periodKey);
  const isMonthLocked = period.locked;
  if (isMonthLocked && user.role !== 'admin' && user.role !== 'hr') {
    return {
      ok: false,
      statusCode: 403,
      error: `${period.label} is locked. Only Admin or HR can modify locked periods.`,
      revision: store.revision,
      periodKey: period.periodKey,
      applied: [],
      conflicts: [],
      rejected: [],
    };
  }

  const now = new Date().toISOString();
  const applied: CellDeltaPayload[] = [];
  const conflicts: { empId: string; dayIdx: number; serverRecord: CellRecord }[] = [];
  const rejected: { empId: string; dayIdx: number; reason: string }[] = [];

  for (const edit of edits) {
    const dayNum = edit.dayIdx + 1;
    const weekNum = Math.floor(edit.dayIdx / 7) + 1;
    const isLocked =
      period.locked ||
      period.lockedDays?.[dayNum] ||
      period.lockedWeeks?.[weekNum];
    if (isLocked && user.role !== 'admin' && user.role !== 'hr') {
      rejected.push({ empId: edit.empId, dayIdx: edit.dayIdx, reason: 'Day or week is locked' });
      continue;
    }

    const row = period.cells[edit.empId];
    if (!row || edit.dayIdx < 0 || edit.dayIdx >= period.daysInMonth) {
      rejected.push({ empId: edit.empId, dayIdx: edit.dayIdx, reason: 'Invalid employee or day' });
      continue;
    }

    const validation = validateAndNormalizeAttendance(edit.code);
    if (!validation.valid) {
      rejected.push({
        empId: edit.empId,
        dayIdx: edit.dayIdx,
        reason: validation.error || `Invalid code "${edit.code}"`,
      });
      continue;
    }
    const normalized = validation.canonicalCode;

    const current = row[edit.dayIdx];
    if (
      typeof edit.expectedVersion === 'number' &&
      edit.expectedVersion > 0 &&
      current.version !== edit.expectedVersion &&
      (current.code !== normalized || (current.remark ?? '') !== (edit.remark ?? ''))
    ) {
      conflicts.push({ empId: edit.empId, dayIdx: edit.dayIdx, serverRecord: current });
    }

    const nextRecord: CellRecord = {
      code: normalized,
      shifts: validation.shifts,
      remark: edit.remark !== undefined ? edit.remark.trim().slice(0, 200) || undefined : current.remark,
      version: current.version + 1,
      updatedBy: user.displayName,
      updatedAt: now,
    };

    row[edit.dayIdx] = nextRecord;
    applied.push({ periodKey: period.periodKey, empId: edit.empId, dayIdx: edit.dayIdx, record: nextRecord });
  }

  let audit: AuditEntry | undefined;
  if (applied.length > 0) {
    store.revision += 1;
    const summary =
      applied.length === 1
        ? `${period.label} · ${applied[0].empId} Day ${applied[0].dayIdx + 1} → ${applied[0].record.code || 'Cleared'}`
        : `${period.label} · Updated ${applied.length} cells`;
    audit = appendAudit(user.displayName, user.role, 'Attendance Grid', summary);
    schedulePersist();

    broadcast('attendance:delta', { periodKey: period.periodKey, applied, audit, sourceClientId: clientId }, excludeWs);
  }

  return {
    ok: true,
    statusCode: 200,
    revision: store.revision,
    periodKey: period.periodKey,
    applied,
    conflicts,
    rejected,
    audit,
  };
}

function applyManpowerUpdate(
  user: ServerUserRecord,
  periodKey: string,
  key: string,
  row?: FamilyGroupRow,
  clientId?: string,
  excludeWs?: WebSocket
): { ok: boolean; statusCode: number; error?: string; revision: number; periodKey: string; key: string; row?: FamilyGroupRow; audit?: AuditEntry } {
  if (!['admin', 'hr', 'supervisor'].includes(user.role)) {
    return { ok: false, statusCode: 403, error: 'Insufficient permissions.', revision: store.revision, periodKey, key };
  }
  const period = ensurePeriodInStore(periodKey);
  if (period.locked && user.role !== 'admin') {
    return { ok: false, statusCode: 403, error: `${period.label} is locked. Only Admin can modify manpower.`, revision: store.revision, periodKey: period.periodKey, key };
  }
  if (!key || !row) {
    return { ok: false, statusCode: 400, error: 'Invalid manpower payload.', revision: store.revision, periodKey: period.periodKey, key };
  }
  const nextRow: FamilyGroupRow = {
    ...row,
    updatedBy: user.displayName,
    updatedAt: new Date().toISOString(),
  };
  period.familyGroup[key] = nextRow;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, `Family Group (${period.label} · ${key})`, `Plan ${nextRow.plan} / Actual ${nextRow.actual}`);
  schedulePersist();
  broadcast('manpower:delta', { periodKey: period.periodKey, key, row: nextRow, audit, sourceClientId: clientId }, excludeWs);
  return { ok: true, statusCode: 200, revision: store.revision, periodKey: period.periodKey, key, row: nextRow, audit };
}

function applyHolidaysUpdate(
  user: ServerUserRecord,
  periodKey: string,
  holidays: Record<number, string>,
  clientId?: string,
  excludeWs?: WebSocket
): { ok: boolean; statusCode: number; error?: string; revision: number; periodKey: string; holidays: Record<number, string>; audit?: AuditEntry } {
  if (!['admin', 'hr'].includes(user.role)) {
    return { ok: false, statusCode: 403, error: 'Insufficient permissions.', revision: store.revision, periodKey, holidays };
  }
  const period = ensurePeriodInStore(periodKey);
  period.holidays = holidays ?? {};
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, `Holidays (${period.label})`, `${Object.keys(period.holidays).length} holidays configured`);
  schedulePersist();
  broadcast('holidays:delta', { periodKey: period.periodKey, holidays: period.holidays, audit, sourceClientId: clientId }, excludeWs);
  return { ok: true, statusCode: 200, revision: store.revision, periodKey: period.periodKey, holidays: period.holidays, audit };
}

app.post('/api/attendance/batch', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, edits, clientId } = (req.body ?? {}) as {
    periodKey?: string;
    edits?: BatchCellEdit[];
    clientId?: string;
  };
  const result = applyAttendanceBatch(user, periodKey, edits ?? [], clientId);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({
    revision: result.revision,
    periodKey: result.periodKey,
    applied: result.applied,
    conflicts: result.conflicts,
    rejected: result.rejected,
  });
});

app.put('/api/manpower', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, key, row, clientId } = (req.body ?? {}) as {
    periodKey?: string;
    key?: string;
    row?: FamilyGroupRow;
    clientId?: string;
  };
  const result = applyManpowerUpdate(user, periodKey, key ?? '', row, clientId);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ revision: result.revision, row: result.row });
});

app.put('/api/holidays', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, holidays, clientId } = (req.body ?? {}) as {
    periodKey?: string;
    holidays?: Record<number, string>;
    clientId?: string;
  };
  const result = applyHolidaysUpdate(user, periodKey, holidays ?? {}, clientId);
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({ revision: result.revision, holidays: result.holidays });
});

app.post('/api/views', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { view } = (req.body ?? {}) as { view?: SavedView };
  if (!view || !view.name?.trim()) {
    res.status(400).json({ error: 'View name is required.' });
    return;
  }
  const cleanView: SavedView = {
    ...view,
    id: view.id || `view-${Date.now()}`,
    name: view.name.trim().slice(0, 60),
    createdBy: user.displayName,
    updatedAt: new Date().toISOString(),
  };
  store.savedViews = [cleanView, ...store.savedViews.filter((v) => v.id !== cleanView.id)];
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Saved Views', `Saved view "${cleanView.name}"`);
  schedulePersist();
  broadcast('views:delta', { savedViews: store.savedViews, audit });
  res.json({ revision: store.revision, savedViews: store.savedViews });
});

app.delete('/api/views/:id', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { id } = req.params;
  store.savedViews = store.savedViews.filter((v) => v.id !== id);
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Saved Views', `Removed view ${id}`);
  schedulePersist();
  broadcast('views:delta', { savedViews: store.savedViews, audit });
  res.json({ revision: store.revision, savedViews: store.savedViews });
});

app.post('/api/period/lock', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, locked, scope = 'month', targetKey, reason = '' } = (req.body ?? {}) as {
    periodKey?: string;
    locked?: boolean;
    scope?: 'month' | 'week' | 'day';
    targetKey?: number;
    reason?: string;
  };
  const period = ensurePeriodInStore(periodKey);
  const isLocked = Boolean(locked);

  if (scope === 'week' && typeof targetKey === 'number') {
    period.lockedWeeks = period.lockedWeeks || {};
    period.lockedWeeks[targetKey] = isLocked;
  } else if (scope === 'day' && typeof targetKey === 'number') {
    period.lockedDays = period.lockedDays || {};
    period.lockedDays[targetKey] = isLocked;
  } else {
    period.locked = isLocked;
  }

  store.revision += 1;
  const targetDesc =
    scope === 'week' ? `Week ${targetKey}` : scope === 'day' ? `Day ${targetKey}` : period.label;
  const audit = appendAudit(
    user.displayName,
    user.role,
    'Period Lock',
    `${isLocked ? 'Locked' : 'Unlocked'} ${targetDesc}${reason ? ` (${reason})` : ''}`
  );
  schedulePersist();
  broadcast('period:lock', {
    periodKey: period.periodKey,
    periodLocked: period.locked,
    lockedDays: period.lockedDays,
    lockedWeeks: period.lockedWeeks,
    audit,
  });
  res.json({
    revision: store.revision,
    periodKey: period.periodKey,
    periodLocked: period.locked,
    lockedDays: period.lockedDays,
    lockedWeeks: period.lockedWeeks,
  });
});

app.post('/api/sync/reset', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const prevRevision = store.revision;
  store = createSeedSnapshot(store.users);
  store.revision = prevRevision + 1;
  appendAudit(user.displayName, user.role, 'Workspace', 'Reset workspace to imported December 2026 dataset (116 employees)');
  schedulePersist();
  broadcastSyncInitAll();
  res.json({ revision: store.revision, snapshot: buildClientSnapshot(user.role) });
});

// ================= INDEPENDENT OT RECORDS =================
const VALID_OT_SHIFTS: OtShiftOption[] = ['A', 'B', 'C', 'G', 'EXTRA'];

app.post('/api/ot', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, empId, dayIdx, otShift, hours = 0, minutes = 0, startTime, endTime, reason = 'Production requirement', clientId } = (req.body ?? {}) as {
    periodKey?: string;
    empId?: string;
    dayIdx?: number;
    otShift?: OtShiftOption;
    hours?: number;
    minutes?: number;
    startTime?: string;
    endTime?: string;
    reason?: string;
    clientId?: string;
  };

  const period = ensurePeriodInStore(periodKey);
  if (period.locked && !['admin', 'hr'].includes(user.role)) {
    res.status(403).json({ error: `${period.label} is locked.` });
    return;
  }
  if (!empId || !store.employees.some((e) => e.id === empId)) {
    res.status(400).json({ error: 'Valid employee is required.' });
    return;
  }
  if (typeof dayIdx !== 'number' || dayIdx < 0 || dayIdx >= period.daysInMonth) {
    res.status(400).json({ error: 'Invalid date index.' });
    return;
  }
  if (!otShift || !VALID_OT_SHIFTS.includes(otShift)) {
    res.status(400).json({ error: 'OT Shift attribution (A, B, C, G, or EXTRA) must be explicitly selected.' });
    return;
  }
  const safeH = Math.max(0, Math.min(24, Math.floor(Number(hours) || 0)));
  const safeM = Math.max(0, Math.min(59, Math.floor(Number(minutes) || 0)));
  const totalHours = computeOtRecordTotalHours(safeH, safeM);
  if (totalHours <= 0 || totalHours > 24) {
    res.status(400).json({ error: 'OT duration must be greater than 0 and up to 24 hours.' });
    return;
  }

  const now = new Date().toISOString();
  const requireApproval = store.settings.approvalSettings.otApprovalStages.length > 0;
  const record: OtRecord = {
    id: `ot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    periodKey: period.periodKey,
    empId,
    dayIdx,
    otShift,
    hours: safeH,
    minutes: safeM,
    totalHours,
    startTime: startTime?.trim() || undefined,
    endTime: endTime?.trim() || undefined,
    reason: reason.trim().slice(0, 120) || 'Production requirement',
    status: requireApproval ? 'pending' : 'approved',
    approvalStage: requireApproval ? store.settings.approvalSettings.otApprovalStages[0] : 'completed',
    createdBy: user.displayName,
    updatedBy: user.displayName,
    updatedAt: now,
  };

  if (!store.otRecords[period.periodKey]) store.otRecords[period.periodKey] = [];
  store.otRecords[period.periodKey] = [...store.otRecords[period.periodKey], record];
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Overtime Record', `Added ${totalHours}h OT (${otShift}) for ${empId} Day ${dayIdx + 1}`);
  schedulePersist();
  broadcast('ot:delta', { periodKey: period.periodKey, records: store.otRecords[period.periodKey], audit, sourceClientId: clientId });
  res.status(201).json({ revision: store.revision, periodKey: period.periodKey, records: store.otRecords[period.periodKey], record });
});

app.patch('/api/ot/:id', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { id } = req.params;
  const { periodKey = store.activePeriod, otShift, hours, minutes, startTime, endTime, reason, clientId } = (req.body ?? {}) as {
    periodKey?: string;
    otShift?: OtShiftOption;
    hours?: number;
    minutes?: number;
    startTime?: string;
    endTime?: string;
    reason?: string;
    clientId?: string;
  };
  const period = ensurePeriodInStore(periodKey);
  if (period.locked && !['admin', 'hr'].includes(user.role)) {
    res.status(403).json({ error: `${period.label} is locked.` });
    return;
  }
  const list = store.otRecords[period.periodKey] ?? [];
  const idx = list.findIndex((o) => o.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'OT record not found.' });
    return;
  }
  const existing = list[idx];
  const nextH = hours !== undefined ? Math.max(0, Math.min(24, Math.floor(Number(hours) || 0))) : existing.hours;
  const nextM = minutes !== undefined ? Math.max(0, Math.min(59, Math.floor(Number(minutes) || 0))) : existing.minutes;
  const totalHours = computeOtRecordTotalHours(nextH, nextM);
  if (totalHours <= 0 || totalHours > 24) {
    res.status(400).json({ error: 'OT duration must be > 0 and <= 24h.' });
    return;
  }

  const updated: OtRecord = {
    ...existing,
    otShift: otShift && VALID_OT_SHIFTS.includes(otShift) ? otShift : existing.otShift,
    hours: nextH,
    minutes: nextM,
    totalHours,
    startTime: startTime !== undefined ? startTime.trim() || undefined : existing.startTime,
    endTime: endTime !== undefined ? endTime.trim() || undefined : existing.endTime,
    reason: reason !== undefined ? reason.trim().slice(0, 120) || existing.reason : existing.reason,
    updatedBy: user.displayName,
    updatedAt: new Date().toISOString(),
  };
  const nextList = [...list];
  nextList[idx] = updated;
  store.otRecords[period.periodKey] = nextList;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Overtime Record', `Updated ${updated.empId} Day ${updated.dayIdx + 1} OT to ${totalHours}h (${updated.otShift})`);
  schedulePersist();
  broadcast('ot:delta', { periodKey: period.periodKey, records: nextList, audit, sourceClientId: clientId });
  res.json({ revision: store.revision, periodKey: period.periodKey, records: nextList, record: updated });
});

app.delete('/api/ot/:id', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { id } = req.params;
  const { periodKey = store.activePeriod, clientId } = (req.body ?? {}) as { periodKey?: string; clientId?: string };
  const period = ensurePeriodInStore(periodKey);
  if (period.locked && !['admin', 'hr'].includes(user.role)) {
    res.status(403).json({ error: `${period.label} is locked.` });
    return;
  }
  const list = store.otRecords[period.periodKey] ?? [];
  const target = list.find((o) => o.id === id);
  if (!target) {
    res.status(404).json({ error: 'OT record not found.' });
    return;
  }
  if (target.status === 'approved' && !['admin', 'hr'].includes(user.role)) {
    res.status(403).json({ error: 'Only HR or Admin can delete approved OT records.' });
    return;
  }
  const nextList = list.filter((o) => o.id !== id);
  store.otRecords[period.periodKey] = nextList;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Overtime Record', `Removed OT record (${target.totalHours}h) for ${target.empId}`);
  schedulePersist();
  broadcast('ot:delta', { periodKey: period.periodKey, records: nextList, audit, sourceClientId: clientId });
  res.json({ revision: store.revision, periodKey: period.periodKey, records: nextList });
});

app.post('/api/ot/:id/approve', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const allowed = store.settings.approvalSettings.otApproverRoles ?? ['admin', 'hr', 'supervisor'];
  if (!allowed.includes(user.role)) {
    res.status(403).json({ error: 'Your role does not have OT approval permission.' });
    return;
  }
  const { id } = req.params;
  const { periodKey = store.activePeriod, status, rejectionReason, clientId } = (req.body ?? {}) as {
    periodKey?: string;
    status?: 'approved' | 'rejected' | 'pending';
    rejectionReason?: string;
    clientId?: string;
  };
  if (status !== 'approved' && status !== 'rejected' && status !== 'pending') {
    res.status(400).json({ error: 'Invalid approval status.' });
    return;
  }
  const period = ensurePeriodInStore(periodKey);
  const list = store.otRecords[period.periodKey] ?? [];
  const idx = list.findIndex((o) => o.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'OT record not found.' });
    return;
  }
  const now = new Date().toISOString();
  const nextItem: OtRecord = {
    ...list[idx],
    status,
    approvalStage: status === 'approved' ? 'completed' : list[idx].approvalStage,
    approvedBy: status === 'pending' ? undefined : user.displayName,
    approvedAt: status === 'pending' ? undefined : now,
    rejectionReason: status === 'rejected' ? rejectionReason?.trim() || 'Rejected by reviewer' : undefined,
    updatedBy: user.displayName,
    updatedAt: now,
  };
  const nextList = [...list];
  nextList[idx] = nextItem;
  store.otRecords[period.periodKey] = nextList;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'OT Approval', `${status.toUpperCase()} ${nextItem.totalHours}h OT for ${nextItem.empId} Day ${nextItem.dayIdx + 1}`);
  schedulePersist();
  broadcast('ot:delta', { periodKey: period.periodKey, records: nextList, audit, sourceClientId: clientId });
  res.json({ revision: store.revision, periodKey: period.periodKey, records: nextList, record: nextItem });
});

// ================= CENTRAL SETTINGS & CALENDAR =================
app.put('/api/settings', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { settings, note, clientId } = (req.body ?? {}) as {
    settings?: Partial<SystemSettings>;
    note?: string;
    clientId?: string;
  };
  if (!settings || typeof settings !== 'object') {
    res.status(400).json({ error: 'Settings payload is required.' });
    return;
  }

  store.settings = {
    ...store.settings,
    ...settings,
    shifts: settings.shifts ? { ...store.settings.shifts, ...settings.shifts } : store.settings.shifts,
    coffPolicy: settings.coffPolicy ? { ...store.settings.coffPolicy, ...settings.coffPolicy } : store.settings.coffPolicy,
    approvalSettings: settings.approvalSettings
      ? { ...store.settings.approvalSettings, ...settings.approvalSettings }
      : store.settings.approvalSettings,
  };

  // Sync projected period.holidays maps across periods
  for (const period of Object.values(store.periods)) {
    period.holidays = derivePeriodHolidaysMap(period.year, period.month, period.daysInMonth, store.settings);
  }

  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Central Settings', note || 'Updated workforce policy & calendar configuration');
  schedulePersist();
  broadcast('settings:delta', { settings: store.settings, periods: store.periods, audit, sourceClientId: clientId });
  res.json({ revision: store.revision, settings: store.settings, periods: store.periods });
});

// ================= EMPLOYEE LEAVES & COFF LEDGER =================
app.post('/api/leaves', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, empId, dayIdx, leaveType = 'annual', duration = 'full', reason, status = 'approved' } = (req.body ?? {}) as Partial<EmployeeLeaveRecord>;
  const period = ensurePeriodInStore(periodKey);
  if (!empId || typeof dayIdx !== 'number' || dayIdx < 0 || dayIdx >= period.daysInMonth) {
    res.status(400).json({ error: 'Valid employee and date are required.' });
    return;
  }
  const now = new Date().toISOString();
  const rec: EmployeeLeaveRecord = {
    id: `lv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    empId,
    periodKey: period.periodKey,
    dayIdx,
    leaveType,
    duration,
    reason: reason?.trim() || undefined,
    status,
    updatedBy: user.displayName,
    updatedAt: now,
  };
  store.leaveRecords = [
    rec,
    ...store.leaveRecords.filter((l) => !(l.periodKey === period.periodKey && l.empId === empId && l.dayIdx === dayIdx)),
  ];
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Employee Leave', `Recorded ${duration} ${leaveType} leave for ${empId} Day ${dayIdx + 1}`);
  schedulePersist();
  broadcast('leaves:delta', { leaveRecords: store.leaveRecords, audit });
  res.status(201).json({ revision: store.revision, leaveRecords: store.leaveRecords });
});

app.delete('/api/leaves/:id', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { id } = req.params;
  const before = store.leaveRecords.length;
  store.leaveRecords = store.leaveRecords.filter((l) => l.id !== id);
  if (store.leaveRecords.length === before) {
    res.status(404).json({ error: 'Leave record not found.' });
    return;
  }
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Employee Leave', `Removed leave record ${id}`);
  schedulePersist();
  broadcast('leaves:delta', { leaveRecords: store.leaveRecords, audit });
  res.json({ revision: store.revision, leaveRecords: store.leaveRecords });
});

app.post('/api/coff/adjust', requireAuth, requireRole('admin', 'hr'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { empId, date, periodKey = store.activePeriod, type = 'adjustment', hours = 8, credits = 1, reason = 'Manual adjustment' } = (req.body ?? {}) as Partial<CoffLedgerEntry>;
  if (!empId || !store.employees.some((e) => e.id === empId)) {
    res.status(400).json({ error: 'Valid employee is required.' });
    return;
  }
  const now = new Date().toISOString();
  const entry: CoffLedgerEntry = {
    id: `coff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    empId,
    date: date || now.slice(0, 10),
    periodKey,
    type,
    hours: Number(hours) || 0,
    credits: Number(credits) || 0,
    reason: reason.trim().slice(0, 120) || 'Manual adjustment',
    approvedBy: user.displayName,
    createdAt: now,
    createdBy: user.displayName,
  };
  store.coffLedger = [entry, ...store.coffLedger];
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'COFF Ledger', `${type.toUpperCase()} ${credits}d (${hours}h) for ${empId}`);
  schedulePersist();
  broadcast('coff:delta', { coffLedger: store.coffLedger, audit });
  res.status(201).json({ revision: store.revision, coffLedger: store.coffLedger });
});

// ================= SHIFT ROTATIONS & ROSTERS =================
app.put('/api/rotations', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { rotationGroups } = (req.body ?? {}) as { rotationGroups?: RotationGroup[] };
  if (!Array.isArray(rotationGroups)) {
    res.status(400).json({ error: 'rotationGroups array is required.' });
    return;
  }
  store.rotationGroups = rotationGroups.map((g) => ({
    ...g,
    updatedBy: user.displayName,
    updatedAt: new Date().toISOString(),
  }));
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Shift Rotations', `Updated ${store.rotationGroups.length} rotation group(s)`);
  schedulePersist();
  broadcast('rotations:delta', { rotationGroups: store.rotationGroups, audit });
  res.json({ revision: store.revision, rotationGroups: store.rotationGroups });
});

app.post('/api/rotations/generate', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod } = (req.body ?? {}) as { periodKey?: string };
  const period = ensurePeriodInStore(periodKey);
  const existing = store.rosters[period.periodKey] ?? [];
  const nextRoster = generateMonthlyRosterFromGroups({
    periodKey: period.periodKey,
    year: period.year,
    month: period.month,
    daysInMonth: period.daysInMonth,
    groups: store.rotationGroups,
    existingRosters: existing,
    actor: user.displayName,
  });
  store.rosters[period.periodKey] = nextRoster;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Shift Roster', `Generated ${nextRoster.length} planned shift entries for ${period.label}`);
  schedulePersist();
  broadcast('rosters:delta', { periodKey: period.periodKey, roster: nextRoster, audit });
  res.json({ revision: store.revision, periodKey: period.periodKey, roster: nextRoster });
});

app.post('/api/rotations/override', requireAuth, requireRole('admin', 'hr', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, empId, dayIdx, plannedShift, note } = (req.body ?? {}) as {
    periodKey?: string;
    empId?: string;
    dayIdx?: number;
    plannedShift?: ShiftCode;
    note?: string;
  };
  const period = ensurePeriodInStore(periodKey);
  if (!empId || typeof dayIdx !== 'number' || !plannedShift || !['A', 'B', 'C', 'G'].includes(plannedShift)) {
    res.status(400).json({ error: 'Valid employee, dayIdx, and shift (A/B/C/G) are required.' });
    return;
  }
  const existing = store.rosters[period.periodKey] ?? [];
  const now = new Date().toISOString();
  const entry: ShiftRosterEntry = {
    id: `ros-${period.periodKey}-${empId}-${dayIdx}`,
    periodKey: period.periodKey,
    empId,
    dayIdx,
    plannedShift,
    source: 'override',
    note: note?.trim() || undefined,
    updatedBy: user.displayName,
    updatedAt: now,
  };
  const nextRoster = [
    ...existing.filter((r) => !(r.empId === empId && r.dayIdx === dayIdx)),
    entry,
  ];
  store.rosters[period.periodKey] = nextRoster;
  store.revision += 1;
  const audit = appendAudit(user.displayName, user.role, 'Roster Override', `${empId} Day ${dayIdx + 1} planned → Shift ${plannedShift}`);
  schedulePersist();
  broadcast('rosters:delta', { periodKey: period.periodKey, roster: nextRoster, audit });
  res.json({ revision: store.revision, periodKey: period.periodKey, roster: nextRoster });
});

// ================= MONTHLY CLOSING WORKFLOW =================
app.post('/api/closing/update', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { periodKey = store.activePeriod, action, step, note, reason, snapshotMetrics } = (req.body ?? {}) as {
    periodKey?: string;
    action: 'toggle_step' | 'approve_supervisor' | 'approve_hr' | 'lock' | 'reopen';
    step?: number;
    note?: string;
    reason?: string;
    snapshotMetrics?: MonthlyClosingMetrics;
  };
  const period = ensurePeriodInStore(periodKey);
  const current: MonthlyClosingRecord = store.closings[period.periodKey] ?? {
    periodKey: period.periodKey,
    status: period.locked ? 'locked' : 'open',
    completedSteps: [],
    reopenHistory: [],
  };

  const now = new Date().toISOString();
  const approvalCfg = store.settings.approvalSettings;

  if (action === 'toggle_step') {
    if (!['admin', 'hr', 'supervisor'].includes(user.role)) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    if (typeof step !== 'number' || step < 1 || step > 12) {
      res.status(400).json({ error: 'Valid closing step (1–12) required.' });
      return;
    }
    const exists = current.completedSteps.includes(step);
    current.completedSteps = exists
      ? current.completedSteps.filter((s) => s !== step)
      : [...current.completedSteps, step].sort((a, b) => a - b);
    if (current.status === 'open' && current.completedSteps.length > 0) {
      current.status = 'in_review';
    }
  } else if (action === 'approve_supervisor') {
    if (!approvalCfg.monthlyApprovalRoles.includes(user.role)) {
      res.status(403).json({ error: 'Role not authorized for monthly supervisor sign-off.' });
      return;
    }
    current.supervisorApproval = { by: user.displayName, at: now, note };
    if (!current.completedSteps.includes(11) && current.hrApproval) {
      current.completedSteps = [...current.completedSteps, 11];
    }
    current.status = current.hrApproval ? 'approved' : 'in_review';
  } else if (action === 'approve_hr') {
    if (!['admin', 'hr'].includes(user.role)) {
      res.status(403).json({ error: 'Only HR or Admin can perform HR closing approval.' });
      return;
    }
    current.hrApproval = { by: user.displayName, at: now, note };
    if (!current.completedSteps.includes(11) && current.supervisorApproval) {
      current.completedSteps = [...current.completedSteps, 11];
    }
    current.status = current.supervisorApproval ? 'approved' : 'in_review';
  } else if (action === 'lock') {
    if (!approvalCfg.monthLockRoles.includes(user.role)) {
      res.status(403).json({ error: 'Role not authorized to lock monthly attendance.' });
      return;
    }
    current.status = 'locked';
    current.lockedBy = user.displayName;
    current.lockedAt = now;
    if (snapshotMetrics) current.snapshotMetrics = snapshotMetrics;
    if (!current.completedSteps.includes(12)) current.completedSteps = [...current.completedSteps, 12];
    period.locked = true;
  } else if (action === 'reopen') {
    if (!approvalCfg.monthReopenRoles.includes(user.role)) {
      res.status(403).json({ error: 'Only authorized Administrators can reopen a closed month.' });
      return;
    }
    if (approvalCfg.requireReasonOnReopen && !reason?.trim()) {
      res.status(400).json({ error: 'An audit reason is required to reopen a closed month.' });
      return;
    }
    current.status = 'in_review';
    current.reopenHistory = [
      { by: user.displayName, at: now, reason: reason?.trim() || 'Reopened by Admin' },
      ...current.reopenHistory,
    ];
    current.completedSteps = current.completedSteps.filter((s) => s !== 12);
    period.locked = false;
  }

  store.closings[period.periodKey] = current;
  store.revision += 1;
  const audit = appendAudit(
    user.displayName,
    user.role,
    `Monthly Closing (${period.label})`,
    `Action ${action}${reason ? `: ${reason}` : ''}`
  );
  schedulePersist();
  broadcast('closing:delta', {
    periodKey: period.periodKey,
    closing: current,
    periodLocked: period.locked,
    audit,
  });
  res.json({ revision: store.revision, periodKey: period.periodKey, closing: current, periodLocked: period.locked });
});

// Mount Vite middleware in development or serve static dist in production
const isProd = process.env.NODE_ENV === 'production';
if (!isProd) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Attendance Sync Server listening on http://0.0.0.0:${PORT}`);
});
