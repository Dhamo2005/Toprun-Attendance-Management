import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { SHIFT_ORDER } from '../../engines/attendanceParser';
import { detectRosterConflicts } from '../../engines/rotationEngine';
import type {
  DepartmentRecord,
  EmployeeRow,
  PeriodData,
  RotationGroup,
  ShiftCode,
  ShiftRosterEntry,
  UserRole,
} from '../../types/attendance';

interface ShiftRotationViewProps {
  period: PeriodData;
  employees: EmployeeRow[];
  departments: DepartmentRecord[];
  rotationGroups: RotationGroup[];
  rosters: ShiftRosterEntry[];
  operatorRole: UserRole;
  onSaveRotationGroups: (groups: RotationGroup[]) => Promise<{ ok: boolean; error?: string }>;
  onGenerateMonthlyRoster: (periodKey?: string) => Promise<{ ok: boolean; error?: string }>;
  onOverrideRosterShift: (payload: {
    empId: string;
    dayIdx: number;
    plannedShift: ShiftCode;
    note?: string;
    periodKey?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const SHIFT_PILL: Record<ShiftCode, string> = {
  A: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-300/60 dark:border-blue-800',
  B: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300/60 dark:border-amber-800',
  C: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-300/60 dark:border-violet-800',
  G: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300/60 dark:border-emerald-800',
};

export function ShiftRotationView({
  period,
  employees,
  departments,
  rotationGroups,
  rosters,
  operatorRole,
  onSaveRotationGroups,
  onGenerateMonthlyRoster,
  onOverrideRosterShift,
}: ShiftRotationViewProps) {
  const canEdit = operatorRole === 'admin' || operatorRole === 'hr' || operatorRole === 'supervisor';
  const [draftGroups, setDraftGroups] = useState<RotationGroup[]>(rotationGroups);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(rotationGroups[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [matrixSearch, setMatrixSearch] = useState('');
  const [daySlice, setDaySlice] = useState<'1_15' | '16_end'>('1_15');

  const activeGroup = draftGroups.find((g) => g.id === selectedGroupId) ?? draftGroups[0];

  const periodRoster = useMemo(
    () => rosters.filter((r) => r.periodKey === period.periodKey),
    [period.periodKey, rosters]
  );

  const rosterMap = useMemo(() => {
    const map = new Map<string, ShiftRosterEntry>();
    for (const r of periodRoster) {
      map.set(`${r.empId}:${r.dayIdx}`, r);
    }
    return map;
  }, [periodRoster]);

  const conflicts = useMemo(
    () => detectRosterConflicts(periodRoster, employees, period.periodKey),
    [employees, period.periodKey, periodRoster]
  );

  const visibleDays = useMemo(() => {
    const all = Array.from({ length: period.daysInMonth }, (_, i) => i);
    return daySlice === '1_15' ? all.slice(0, 15) : all.slice(15);
  }, [daySlice, period.daysInMonth]);

  const visibleEmployees = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (e.status !== 'active') return false;
      if (!q) return true;
      return `${e.id} ${e.name} ${e.departmentOrContractor}`.toLowerCase().includes(q);
    });
  }, [employees, matrixSearch]);

  const patchGroup = (id: string, updates: Partial<RotationGroup>) => {
    setDraftGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...updates } : g)));
  };

  const handleSaveAndGenerate = async () => {
    setBusy(true);
    setStatusMsg(null);
    const saveRes = await onSaveRotationGroups(draftGroups);
    if (!saveRes.ok) {
      setBusy(false);
      setStatusMsg({ kind: 'err', text: saveRes.error || 'Failed to save rotation groups.' });
      return;
    }
    const genRes = await onGenerateMonthlyRoster(period.periodKey);
    setBusy(false);
    if (!genRes.ok) {
      setStatusMsg({ kind: 'err', text: genRes.error || 'Saved groups, but roster generation failed.' });
      return;
    }
    setStatusMsg({ kind: 'ok', text: `Saved ${draftGroups.length} rotation group(s) & generated ${period.label} roster.` });
  };

  const nextShiftInCycle = (curr: ShiftCode): ShiftCode => {
    const idx = SHIFT_ORDER.indexOf(curr);
    return SHIFT_ORDER[(idx + 1) % SHIFT_ORDER.length];
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-y-auto pr-0.5 pb-6 text-xs">
      {/* Header Bar */}
      <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
            <CalendarClock className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Shift Rotation & Monthly Roster ({period.label})
            </h2>
            <p className="text-slate-500 dark:text-slate-400">
              Define weekly or custom shift rotation patterns (A/B/C/G) and compare planned roster vs actual attendance.
            </p>
          </div>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const newGrp: RotationGroup = {
                  id: `rot-${Date.now()}`,
                  name: `Rotation Group ${draftGroups.length + 1}`,
                  department: departments[0]?.name ?? 'PRODUCTION',
                  pattern: ['A', 'B', 'C'],
                  cadenceDays: 7,
                  startDate: `${period.year}-${String(period.month).padStart(2, '0')}-01`,
                  employeeIds: [],
                  isActive: true,
                };
                setDraftGroups((p) => [...p, newGrp]);
                setSelectedGroupId(newGrp.id);
              }}
              className="h-8 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-800 hover:bg-black/5 inline-flex items-center gap-1.5 font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Group</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveAndGenerate()}
              className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white font-semibold hover:bg-[#0066D6] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Save & Generate Roster</span>
            </button>
          </div>
        )}
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`px-4 py-2 rounded-xl border font-medium ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Rotation Group Configurator + Conflict Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 shrink-0">
        <section className="xl:col-span-2 rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {draftGroups.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setSelectedGroupId(grp.id)}
                  className={`h-8 px-3 rounded-lg font-medium border cursor-pointer transition-all ${
                    activeGroup?.id === grp.id
                      ? 'bg-[#007AFF] text-white border-[#007AFF]'
                      : 'border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  {grp.name} ({grp.employeeIds.length})
                </button>
              ))}
            </div>
            {canEdit && activeGroup && draftGroups.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const next = draftGroups.filter((g) => g.id !== activeGroup.id);
                  setDraftGroups(next);
                  setSelectedGroupId(next[0]?.id ?? '');
                }}
                className="h-8 px-2.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Group</span>
              </button>
            )}
          </div>

          {activeGroup && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
              <div>
                <label className="block text-slate-500 mb-1">Group Name</label>
                <input
                  disabled={!canEdit}
                  value={activeGroup.name}
                  onChange={(e) => patchGroup(activeGroup.id, { name: e.target.value })}
                  className="w-full h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-medium"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Cadence (Days / Step)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  disabled={!canEdit}
                  value={activeGroup.cadenceDays}
                  onChange={(e) =>
                    patchGroup(activeGroup.id, { cadenceDays: Math.max(1, Number(e.target.value) || 7) })
                  }
                  className="w-full h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Cycle Anchor Date</label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={activeGroup.startDate}
                  onChange={(e) => patchGroup(activeGroup.id, { startDate: e.target.value })}
                  className="w-full h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Pattern Sequence</label>
                <div className="flex items-center gap-1 flex-wrap">
                  {activeGroup.pattern.map((s, idx) => (
                    <button
                      key={`${s}-${idx}`}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => {
                        const nextPat = [...activeGroup.pattern];
                        nextPat[idx] = nextShiftInCycle(s);
                        patchGroup(activeGroup.id, { pattern: nextPat });
                      }}
                      title="Click to cycle A → B → C → G"
                      className={`h-8 w-8 rounded-lg border font-mono font-bold cursor-pointer ${SHIFT_PILL[s]}`}
                    >
                      {s}
                    </button>
                  ))}
                  {canEdit && activeGroup.pattern.length < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        patchGroup(activeGroup.id, { pattern: [...activeGroup.pattern, 'A'] })
                      }
                      className="h-8 px-2 rounded-lg border border-dashed border-black/20 dark:border-white/20 cursor-pointer"
                    >
                      +
                    </button>
                  )}
                  {canEdit && activeGroup.pattern.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        patchGroup(activeGroup.id, { pattern: activeGroup.pattern.slice(0, -1) })
                      }
                      className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 text-rose-500 cursor-pointer"
                    >
                      -
                    </button>
                  )}
                </div>
              </div>

              <div className="sm:col-span-4">
                <label className="block text-slate-500 mb-1">
                  Assigned Employees ({activeGroup.employeeIds.length})
                </label>
                <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded-xl border border-black/10 dark:border-white/10 bg-slate-50/60 dark:bg-slate-950/50">
                  {employees
                    .filter((e) => e.status === 'active')
                    .map((emp) => {
                      const assigned = activeGroup.employeeIds.includes(emp.id);
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            const nextIds = assigned
                              ? activeGroup.employeeIds.filter((id) => id !== emp.id)
                              : [...activeGroup.employeeIds, emp.id];
                            patchGroup(activeGroup.id, { employeeIds: nextIds });
                          }}
                          className={`px-2 py-1 rounded-md border text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                            assigned
                              ? 'bg-[#007AFF]/12 border-[#007AFF] text-[#007AFF] font-semibold'
                              : 'border-black/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {assigned && <Check className="w-3 h-3" />}
                          <span>{emp.id}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Conflicts & Adherence Summary */}
        <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Roster Conflicts ({conflicts.length})</span>
            </h3>
            {canEdit && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveRotationGroups(draftGroups)}
                className="h-7 px-2.5 rounded-lg border border-black/10 dark:border-white/15 inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3 h-3" />
                <span>Save Only</span>
              </button>
            )}
          </div>
          {conflicts.length === 0 ? (
            <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              No double-group assignments or rapid night-to-morning (C → A) rest conflicts detected in {period.label}.
            </div>
          ) : (
            <div className="max-h-44 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/10">
              {conflicts.map((c, idx) => (
                <div key={`${c.empId}-${c.dayIdx}-${idx}`} className="py-1.5">
                  <div className="font-semibold">
                    {c.empId} · {c.empName}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">{c.reason}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Planned vs Actual Monthly Matrix */}
      <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl overflow-hidden flex flex-col min-h-[360px]">
        <div className="px-4 py-2.5 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-sm">Planned Roster Matrix</span>
            <span className="ml-2 text-slate-500">Click any cell to override planned shift (A → B → C → G)</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={matrixSearch}
              onChange={(e) => setMatrixSearch(e.target.value)}
              placeholder="Search employee..."
              className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 w-44"
            />
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
              <button
                type="button"
                onClick={() => setDaySlice('1_15')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  daySlice === '1_15' ? 'bg-white dark:bg-slate-800 shadow-xs text-[#007AFF]' : ''
                }`}
              >
                Days 1–15
              </button>
              <button
                type="button"
                onClick={() => setDaySlice('16_end')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  daySlice === '16_end' ? 'bg-white dark:bg-slate-800 shadow-xs text-[#007AFF]' : ''
                }`}
              >
                Days 16–{period.daysInMonth}
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse tabular-nums">
            <thead className="sticky top-0 z-10 bg-slate-100/95 dark:bg-slate-800/95 backdrop-blur-md border-b border-black/10 dark:border-white/10">
              <tr>
                <th className="sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-left min-w-[160px] border-r border-black/10 dark:border-white/10">
                  Employee
                </th>
                {visibleDays.map((dIdx) => (
                  <th key={dIdx} className="px-2 py-2 text-center font-mono min-w-[44px] border-r border-black/[0.06] dark:border-white/10">
                    {dIdx + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/10">
              {visibleEmployees.slice(0, 60).map((emp) => {
                const rowCells = period.cells[emp.id] ?? [];
                return (
                  <tr key={emp.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                    <td className="sticky left-0 z-10 bg-white/95 dark:bg-slate-900/95 px-3 py-1.5 border-r border-black/10 dark:border-white/10">
                      <div className="font-semibold truncate max-w-[160px]">{emp.name}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {emp.id} · {emp.departmentOrContractor}
                      </div>
                    </td>
                    {visibleDays.map((dIdx) => {
                      const planned = rosterMap.get(`${emp.id}:${dIdx}`);
                      const pShift = planned?.plannedShift ?? emp.shiftDefault ?? 'G';
                      const actualCode = rowCells[dIdx]?.code ?? '';
                      const mismatch = actualCode && !actualCode.includes(pShift);
                      return (
                        <td
                          key={dIdx}
                          className="p-1 text-center border-r border-black/[0.05] dark:border-white/[0.06]"
                        >
                          <button
                            type="button"
                            disabled={!canEdit}
                            title={
                              actualCode
                                ? `Planned: ${pShift} | Actual: ${actualCode}`
                                : `Planned: ${pShift} (click to override)`
                            }
                            onClick={() =>
                              void onOverrideRosterShift({
                                empId: emp.id,
                                dayIdx: dIdx,
                                plannedShift: nextShiftInCycle(pShift),
                                periodKey: period.periodKey,
                              })
                            }
                            className={`w-full py-1 rounded-md border font-mono text-[11px] font-bold cursor-pointer ${
                              planned?.source === 'override'
                                ? 'ring-1 ring-[#007AFF] ' + SHIFT_PILL[pShift]
                                : SHIFT_PILL[pShift]
                            } ${mismatch ? 'underline decoration-rose-500 decoration-2' : ''}`}
                          >
                            {pShift}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
