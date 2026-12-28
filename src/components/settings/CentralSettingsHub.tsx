import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarDays,
  Check,
  Clock,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { SHIFT_ORDER } from '../../engines/attendanceParser';
import { getDayTypeLabel } from '../../engines/calendarEngine';
import type {
  ApprovalWorkflowSettings,
  AuditEntry,
  CalendarDayType,
  CalendarEntry,
  Category,
  CoffLedgerEntry,
  CoffPolicy,
  ConnectedOperator,
  DepartmentRecord,
  EmployeeRow,
  OtApprovalStage,
  OtPolicy,
  PeriodData,
  PolicyAssignment,
  PolicyProfile,
  ShiftCode,
  ShiftConfig,
  SystemSettings,
  UserRole,
  WorkingHoursPolicy,
} from '../../types/attendance';
import {
  downloadCsv,
  downloadExcelWorkbook,
  downloadJson,
} from '../../utils/exportUtils';
import { ExportMenu } from '../ExportMenu';

export type SettingsTabId =
  | 'shifts'
  | 'working_hours'
  | 'overtime'
  | 'coff'
  | 'calendar'
  | 'assignments'
  | 'approvals_sync';

interface CentralSettingsHubProps {
  period: PeriodData;
  periods: Record<string, PeriodData>;
  employees: EmployeeRow[];
  departments: DepartmentRecord[];
  settings: SystemSettings;
  coffLedger: CoffLedgerEntry[];
  revision: number;
  operators: ConnectedOperator[];
  offlineQueueCount: number;
  auditLog: AuditEntry[];
  operatorRole: UserRole;
  initialTab?: SettingsTabId;
  onUpdateSettings: (
    nextSettings: Partial<SystemSettings>,
    note?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onAddCoffAdjustment: (payload: {
    empId: string;
    type: CoffLedgerEntry['type'];
    hours: number;
    credits: number;
    reason: string;
    date?: string;
    periodKey?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSelectPeriod: (year: number, month: number) => void;
  onTogglePeriodLock: (
    locked: boolean,
    reason: string,
    scope?: 'month' | 'week' | 'day',
    targetKey?: number
  ) => void;
  onForceResync: () => void;
  onResetWorkspace: () => void;
}

const TABS: { id: SettingsTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'shifts', label: 'Shifts (A/B/C/G)', icon: Clock },
  { id: 'working_hours', label: 'Working Hours', icon: Sliders },
  { id: 'overtime', label: 'Overtime & Reasons', icon: Sparkles },
  { id: 'coff', label: 'COFF & Ledger', icon: Layers },
  { id: 'calendar', label: 'Calendar & Weekly Offs', icon: CalendarDays },
  { id: 'assignments', label: 'Policy Assignments', icon: Users },
  { id: 'approvals_sync', label: 'Approvals, Locks & Sync', icon: ShieldCheck },
];

const WEEKDAYS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
];

const CALENDAR_DAY_TYPES: CalendarDayType[] = [
  'weekly_off',
  'public_holiday',
  'festival_holiday',
  'factory_leave',
  'maintenance',
  'shutdown',
  'special_holiday',
  'custom',
];

const ROLES: UserRole[] = ['admin', 'hr', 'supervisor', 'viewer'];
const CATEGORIES: Category[] = ['STAFF', 'DET', 'TRAINEE', 'CL'];
const OT_STAGES: OtApprovalStage[] = ['supervisor', 'manager', 'hr', 'payroll'];

export function CentralSettingsHub({
  period,
  periods,
  employees,
  departments,
  settings,
  coffLedger,
  revision,
  operators,
  offlineQueueCount,
  auditLog,
  operatorRole,
  initialTab = 'shifts',
  onUpdateSettings,
  onAddCoffAdjustment,
  onSelectPeriod,
  onTogglePeriodLock,
  onForceResync,
  onResetWorkspace,
}: CentralSettingsHubProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Local editable states synced from props
  const [draftShifts, setDraftShifts] = useState<Record<ShiftCode, ShiftConfig>>(settings.shifts);
  const [draftWhPolicies, setDraftWhPolicies] = useState<WorkingHoursPolicy[]>(settings.workingHoursPolicies);
  const [selectedWhId, setSelectedWhId] = useState<string>(settings.workingHoursPolicies[0]?.id ?? '');
  const [draftOtPolicies, setDraftOtPolicies] = useState<OtPolicy[]>(settings.otPolicies);
  const [selectedOtId, setSelectedOtId] = useState<string>(settings.otPolicies[0]?.id ?? '');
  const [draftOtReasons, setDraftOtReasons] = useState<string[]>(settings.otReasons);
  const [newReasonInput, setNewReasonInput] = useState('');
  const [draftCoff, setDraftCoff] = useState<CoffPolicy>(settings.coffPolicy);
  const [draftCalendar, setDraftCalendar] = useState<CalendarEntry[]>(settings.calendarEntries);
  const [draftProfiles, setDraftProfiles] = useState<PolicyProfile[]>(settings.policyProfiles);
  const [draftAssignments, setDraftAssignments] = useState<PolicyAssignment[]>(settings.policyAssignments);
  const [draftApprovals, setDraftApprovals] = useState<ApprovalWorkflowSettings>(settings.approvalSettings);

  useEffect(() => {
    setDraftShifts(settings.shifts);
    setDraftWhPolicies(settings.workingHoursPolicies);
    if (!settings.workingHoursPolicies.some((w) => w.id === selectedWhId)) {
      setSelectedWhId(settings.workingHoursPolicies[0]?.id ?? '');
    }
    setDraftOtPolicies(settings.otPolicies);
    if (!settings.otPolicies.some((o) => o.id === selectedOtId)) {
      setSelectedOtId(settings.otPolicies[0]?.id ?? '');
    }
    setDraftOtReasons(settings.otReasons);
    setDraftCoff(settings.coffPolicy);
    setDraftCalendar(settings.calendarEntries);
    setDraftProfiles(settings.policyProfiles);
    setDraftAssignments(settings.policyAssignments);
    setDraftApprovals(settings.approvalSettings);
  }, [settings]);

  // Calendar new/edit form state
  const [calEditingId, setCalEditingId] = useState<string | null>(null);
  const [calForm, setCalForm] = useState<{
    title: string;
    dayType: CalendarDayType;
    recurrence: 'once' | 'weekly' | 'date_range';
    date: string;
    endDate: string;
    weekday: number;
    weekOfMonth: number[];
    scope: 'factory' | 'department' | 'employee';
    targetIds: string[];
    description: string;
  }>({
    title: '',
    dayType: 'public_holiday',
    recurrence: 'once',
    date: `${period.year}-${String(period.month).padStart(2, '0')}-01`,
    endDate: `${period.year}-${String(period.month).padStart(2, '0')}-01`,
    weekday: 0,
    weekOfMonth: [],
    scope: 'factory',
    targetIds: [],
    description: '',
  });

  // COFF adjustment form
  const [coffForm, setCoffForm] = useState({
    empId: employees[0]?.id ?? '',
    type: 'earned' as CoffLedgerEntry['type'],
    hours: 8,
    credits: 1,
    reason: 'Extra duty compensation',
    date: new Date().toISOString().slice(0, 10),
  });

  // Policy assignment form
  const [assignForm, setAssignForm] = useState({
    profileId: settings.policyProfiles[0]?.id ?? '',
    level: 'department' as PolicyAssignment['level'],
    targetId: departments[0]?.name ?? 'PRODUCTION',
    effectiveFrom: `${period.year}-01-01`,
    effectiveTo: '',
  });

  // Lock reason for Sync/Locks tab
  const [lockReason, setLockReason] = useState('');

  const canModifySettings = operatorRole === 'admin' || operatorRole === 'hr';
  const canLock = operatorRole === 'admin' || operatorRole === 'hr';

  const commitPatch = async (patch: Partial<SystemSettings>, note: string) => {
    setBusy(true);
    setBanner(null);
    const res = await onUpdateSettings(patch, note);
    setBusy(false);
    if (!res.ok) {
      setBanner({ kind: 'err', text: res.error || 'Failed to save settings.' });
    } else {
      setBanner({ kind: 'ok', text: `${note} saved & synced across workspace.` });
    }
  };

  // Working hours active item
  const activeWh = draftWhPolicies.find((w) => w.id === selectedWhId) ?? draftWhPolicies[0];
  const updateActiveWh = (updates: Partial<WorkingHoursPolicy>) => {
    if (!activeWh) return;
    setDraftWhPolicies((prev) =>
      prev.map((w) => (w.id === activeWh.id ? { ...w, ...updates } : w))
    );
  };

  // OT Policy active item
  const activeOt = draftOtPolicies.find((o) => o.id === selectedOtId) ?? draftOtPolicies[0];
  const updateActiveOt = (updates: Partial<OtPolicy>) => {
    if (!activeOt) return;
    setDraftOtPolicies((prev) =>
      prev.map((o) => (o.id === activeOt.id ? { ...o, ...updates } : o))
    );
  };

  const sortedPeriods = useMemo(
    () => Object.values(periods).sort((a, b) => b.periodKey.localeCompare(a.periodKey)),
    [periods]
  );

  // Archive Exports (preserved & upgraded)
  const buildPeriodTable = () => {
    const header = [
      'Period',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Status',
      'DOJ',
      'DOR',
      ...Array.from({ length: period.daysInMonth }, (_, i) => `Day ${i + 1}`),
    ];
    const rows = employees.map((emp) => {
      const vals = Array.from(
        { length: period.daysInMonth },
        (_, i) => period.cells[emp.id]?.[i]?.code ?? ''
      );
      return [
        period.periodKey,
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        emp.supervisor ?? '',
        emp.status,
        emp.doj ?? '',
        emp.dor ?? '',
        ...vals,
      ];
    });
    return { header, rows };
  };

  const buildAllYearsTable = () => {
    const header = [
      'Period',
      'Locked',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Status',
      'DOJ',
      'DOR',
      ...Array.from({ length: 31 }, (_, i) => `Day ${i + 1}`),
    ];
    const rows: (string | number)[][] = [];
    for (const p of sortedPeriods) {
      for (const emp of employees) {
        const vals = Array.from({ length: 31 }, (_, i) =>
          i < p.daysInMonth ? p.cells[emp.id]?.[i]?.code ?? '' : ''
        );
        rows.push([
          p.periodKey,
          p.locked ? 'Yes' : 'No',
          emp.id,
          emp.name,
          emp.category,
          emp.departmentOrContractor,
          emp.supervisor ?? '',
          emp.status,
          emp.doj ?? '',
          emp.dor ?? '',
          ...vals,
        ]);
      }
    }
    return { header, rows };
  };

  const exportArchiveWorkbookExcel = async () => {
    const activeTbl = buildPeriodTable();
    const allTbl = buildAllYearsTable();
    const calRows = settings.calendarEntries.map((c) => [
      c.title,
      getDayTypeLabel(c.dayType),
      c.recurrence,
      c.date || (c.weekday !== undefined ? WEEKDAYS[c.weekday]?.label : ''),
      c.scope,
      (c.targetIds ?? []).join(', ') || 'Factory',
      c.isActive ? 'Active' : 'Disabled',
    ]);

    await downloadExcelWorkbook(`workforce-attendance-archive-${period.periodKey}.xlsx`, [
      { title: period.label, headers: activeTbl.header, rows: activeTbl.rows, stickyColumnsCount: 3 },
      { title: 'All Stored Years', headers: allTbl.header, rows: allTbl.rows, stickyColumnsCount: 4 },
      {
        title: 'Calendar Rules',
        headers: ['Title', 'Type', 'Recurrence', 'Date / Day', 'Scope', 'Targets', 'Status'],
        rows: calRows.length > 0 ? calRows : [['—', 'No calendar rules configured', '', '', '', '', '']],
      },
      {
        title: 'Audit Log',
        headers: ['Timestamp', 'Actor', 'Role', 'Target', 'Detail'],
        rows: auditLog.map((a) => [a.timestamp, a.actor, a.role, a.target, a.detail]),
      },
    ]);
  };

  const exportSinglePeriodExcel = async () => {
    const activeTbl = buildPeriodTable();
    await downloadExcelWorkbook(`workforce-attendance-${period.periodKey}.xlsx`, [
      { title: period.label, headers: activeTbl.header, rows: activeTbl.rows, stickyColumnsCount: 3 },
    ]);
  };

  const exportPeriodCsv = () => {
    const { header, rows } = buildPeriodTable();
    downloadCsv(`workforce-attendance-${period.periodKey}.csv`, header, rows);
  };

  const exportAllYearsCsv = () => {
    const { header, rows } = buildAllYearsTable();
    downloadCsv('workforce-attendance-all-years-archive.csv', header, rows);
  };

  const exportAuditLogCsv = () => {
    downloadCsv(
      `attendance-audit-log-rev-${revision}.csv`,
      ['Timestamp', 'Actor', 'Role', 'Target', 'Detail'],
      auditLog.map((a) => [a.timestamp, a.actor, a.role, a.target, a.detail])
    );
  };

  const exportWorkspaceBackupJson = () => {
    downloadJson(`attendance-workspace-backup-rev-${revision}.json`, {
      exportedAt: new Date().toISOString(),
      revision,
      activePeriod: period.periodKey,
      settings,
      employees,
      periods,
      coffLedger,
      auditLog,
    });
  };

  const handleSaveCalendarEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calForm.title.trim()) return;
    const now = new Date().toISOString();
    const entry: CalendarEntry = {
      id: calEditingId ?? `cal-${Date.now()}`,
      title: calForm.title.trim(),
      dayType: calForm.dayType,
      recurrence: calForm.recurrence,
      date: calForm.recurrence !== 'weekly' ? calForm.date : undefined,
      endDate: calForm.recurrence === 'date_range' ? calForm.endDate : undefined,
      weekday: calForm.recurrence === 'weekly' ? calForm.weekday : undefined,
      weekOfMonth:
        calForm.recurrence === 'weekly' && calForm.weekOfMonth.length > 0
          ? calForm.weekOfMonth
          : undefined,
      scope: calForm.scope,
      targetIds: calForm.scope === 'factory' ? [] : calForm.targetIds,
      description: calForm.description.trim() || undefined,
      isActive: true,
      updatedBy: operatorRole,
      updatedAt: now,
    };

    const next = calEditingId
      ? draftCalendar.map((c) => (c.id === calEditingId ? entry : c))
      : [...draftCalendar, entry];

    setDraftCalendar(next);
    setCalEditingId(null);
    setCalForm({
      ...calForm,
      title: '',
      description: '',
      targetIds: [],
      weekOfMonth: [],
    });
    await commitPatch({ calendarEntries: next }, `Saved Calendar Entry "${entry.title}"`);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      {/* Header & Tab Ribbon */}
      <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl px-4 py-3 flex flex-col gap-3 shrink-0 shadow-[0_6px_24px_rgb(0,0,0,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
              Central Settings & Policy Engine
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All shift timings, working-hour modes, overtime caps, COFF conversions, weekly offs, and approvals are configured here.
            </p>
          </div>
          {!canModifySettings && (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
              Read-only ({operatorRole})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`h-8 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                  active
                    ? 'bg-[#007AFF] text-white shadow-xs'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 hover:bg-black/[0.08] dark:hover:bg-white/[0.1]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`px-4 py-2 rounded-xl text-xs font-medium border flex items-center justify-between gap-3 shrink-0 ${
            banner.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-4 pb-6">
        {/* TAB 1: SHIFTS */}
        {activeTab === 'shifts' && (
          <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Shift Definitions (A, B, C, G)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure timings, standard hours, unpaid/paid break durations, grace windows, and overnight boundaries.
                </p>
              </div>
              {canModifySettings && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitPatch({ shifts: draftShifts }, 'Updated Shift Configurations')}
                  className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0066D6] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{busy ? 'Saving...' : 'Save Shift Rules'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
              {SHIFT_ORDER.map((code) => {
                const cfg = draftShifts[code];
                const patchShift = (upd: Partial<ShiftConfig>) =>
                  setDraftShifts((prev) => ({
                    ...prev,
                    [code]: { ...prev[code], ...upd },
                  }));
                return (
                  <div
                    key={code}
                    className="rounded-xl border border-black/10 dark:border-white/10 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-[#007AFF]/12 text-[#007AFF] font-mono font-bold inline-flex items-center justify-center">
                          {code}
                        </span>
                        <input
                          type="text"
                          disabled={!canModifySettings}
                          value={cfg.name}
                          onChange={(e) => patchShift({ name: e.target.value })}
                          className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-semibold"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canModifySettings}
                          checked={cfg.isActive}
                          onChange={(e) => patchShift({ isActive: e.target.checked })}
                        />
                        <span>Active</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Start Time</label>
                        <input
                          type="time"
                          disabled={!canModifySettings}
                          value={cfg.startTime}
                          onChange={(e) => patchShift({ startTime: e.target.value })}
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">End Time</label>
                        <input
                          type="time"
                          disabled={!canModifySettings}
                          value={cfg.endTime}
                          onChange={(e) => patchShift({ endTime: e.target.value })}
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Standard Hrs</label>
                        <input
                          type="number"
                          step="0.25"
                          min={1}
                          max={24}
                          disabled={!canModifySettings}
                          value={cfg.standardHours}
                          onChange={(e) => patchShift({ standardHours: Number(e.target.value) || 8 })}
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Break (mins)</label>
                        <input
                          type="number"
                          min={0}
                          max={180}
                          disabled={!canModifySettings}
                          value={cfg.breakDurationMinutes}
                          onChange={(e) =>
                            patchShift({ breakDurationMinutes: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Late Grace (m)</label>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          disabled={!canModifySettings}
                          value={cfg.lateGraceMinutes}
                          onChange={(e) =>
                            patchShift({ lateGraceMinutes: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Early Tol (m)</label>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          disabled={!canModifySettings}
                          value={cfg.earlyDepartureToleranceMinutes}
                          onChange={(e) =>
                            patchShift({
                              earlyDepartureToleranceMinutes: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-black/[0.06] dark:border-white/10">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canModifySettings}
                          checked={cfg.breakPaid}
                          onChange={(e) => patchShift({ breakPaid: e.target.checked })}
                        />
                        <span>Paid Break</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canModifySettings}
                          checked={cfg.overnight}
                          onChange={(e) => patchShift({ overnight: e.target.checked })}
                        />
                        <span>Overnight Rollover</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 2: WORKING HOURS */}
        {activeTab === 'working_hours' && activeWh && (
          <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm">Working Hours Policies</span>
                <select
                  value={activeWh.id}
                  onChange={(e) => setSelectedWhId(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-medium"
                >
                  {draftWhPolicies.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                {canModifySettings && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = `wh-${Date.now()}`;
                      const created: WorkingHoursPolicy = {
                        ...activeWh,
                        id,
                        name: `Policy ${draftWhPolicies.length + 1}`,
                      };
                      setDraftWhPolicies((p) => [...p, created]);
                      setSelectedWhId(id);
                    }}
                    className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Template</span>
                  </button>
                )}
              </div>
              {canModifySettings && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void commitPatch(
                      { workingHoursPolicies: draftWhPolicies },
                      'Updated Working Hours Policies'
                    )
                  }
                  className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white font-semibold inline-flex items-center gap-1.5 hover:bg-[#0066D6] cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Policies</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              <div className="sm:col-span-2">
                <label className="block text-slate-500 mb-1">Policy Name</label>
                <input
                  disabled={!canModifySettings}
                  value={activeWh.name}
                  onChange={(e) => updateActiveWh({ name: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Hours Mode</label>
                <select
                  disabled={!canModifySettings}
                  value={activeWh.hoursMode}
                  onChange={(e) => updateActiveWh({ hoursMode: e.target.value as 'gross' | 'net' })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                >
                  <option value="gross">Gross Hours (Incl. Break)</option>
                  <option value="net">Net Hours (Deduct Unpaid Break)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Break Deduction</label>
                <select
                  disabled={!canModifySettings}
                  value={activeWh.breakDeductionMethod}
                  onChange={(e) =>
                    updateActiveWh({
                      breakDeductionMethod: e.target.value as WorkingHoursPolicy['breakDeductionMethod'],
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                >
                  <option value="fixed_per_shift">Fixed per shift</option>
                  <option value="proportional">Proportional to hours</option>
                  <option value="none">None</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Standard Daily Hrs</label>
                <input
                  type="number"
                  step="0.5"
                  disabled={!canModifySettings}
                  value={activeWh.standardDailyHours}
                  onChange={(e) => updateActiveWh({ standardDailyHours: Number(e.target.value) || 8 })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Standard Weekly Hrs</label>
                <input
                  type="number"
                  step="1"
                  disabled={!canModifySettings}
                  value={activeWh.standardWeeklyHours}
                  onChange={(e) => updateActiveWh({ standardWeeklyHours: Number(e.target.value) || 48 })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Standard Monthly Hrs</label>
                <input
                  type="number"
                  step="1"
                  disabled={!canModifySettings}
                  value={activeWh.standardMonthlyHours}
                  onChange={(e) => updateActiveWh({ standardMonthlyHours: Number(e.target.value) || 208 })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Working Days / Week</label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  disabled={!canModifySettings}
                  value={activeWh.workingDaysPerWeek}
                  onChange={(e) => updateActiveWh({ workingDaysPerWeek: Number(e.target.value) || 6 })}
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Rounding Precision</label>
                <select
                  disabled={!canModifySettings}
                  value={activeWh.precision}
                  onChange={(e) =>
                    updateActiveWh({ precision: Number(e.target.value) as WorkingHoursPolicy['precision'] })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                >
                  <option value={0.01}>0.01h (Exact)</option>
                  <option value={0.1}>0.1h</option>
                  <option value={0.25}>0.25h (15m)</option>
                  <option value={0.5}>0.5h (30m)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Rounding Method</label>
                <select
                  disabled={!canModifySettings}
                  value={activeWh.roundingMethod}
                  onChange={(e) =>
                    updateActiveWh({ roundingMethod: e.target.value as WorkingHoursPolicy['roundingMethod'] })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                >
                  <option value="nearest">Nearest</option>
                  <option value="down">Round Down</option>
                  <option value="up">Round Up</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Min Hrs for Full Day</label>
                <input
                  type="number"
                  step="0.5"
                  disabled={!canModifySettings}
                  value={activeWh.minimumWorkingHoursForFullDay}
                  onChange={(e) =>
                    updateActiveWh({ minimumWorkingHoursForFullDay: Number(e.target.value) || 6 })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Multi-Shift Calculation</label>
                <select
                  disabled={!canModifySettings}
                  value={activeWh.multiShiftCalculation}
                  onChange={(e) =>
                    updateActiveWh({
                      multiShiftCalculation: e.target.value as WorkingHoursPolicy['multiShiftCalculation'],
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                >
                  <option value="sum">Sum All Shifts</option>
                  <option value="cap_daily">Cap at 2× Standard Daily</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-black/[0.06] dark:border-white/10">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canModifySettings}
                  checked={activeWh.shortfallEnabled}
                  onChange={(e) => updateActiveWh({ shortfallEnabled: e.target.checked })}
                />
                <span>Track Working-Hour Shortfalls vs Scheduled Daily Hours</span>
              </label>
              <div className="flex items-center gap-2 ml-auto">
                <span className="text-slate-500">Effective From:</span>
                <input
                  type="date"
                  disabled={!canModifySettings}
                  value={activeWh.effectiveFrom}
                  onChange={(e) => updateActiveWh({ effectiveFrom: e.target.value })}
                  className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: OVERTIME & REASONS */}
        {activeTab === 'overtime' && activeOt && (
          <div className="space-y-4 text-xs">
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm">Overtime Policies</span>
                  <select
                    value={activeOt.id}
                    onChange={(e) => setSelectedOtId(e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-medium"
                  >
                    {draftOtPolicies.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  {canModifySettings && (
                    <button
                      type="button"
                      onClick={() => {
                        const id = `otpol-${Date.now()}`;
                        const created: OtPolicy = {
                          ...activeOt,
                          id,
                          name: `OT Policy ${draftOtPolicies.length + 1}`,
                        };
                        setDraftOtPolicies((p) => [...p, created]);
                        setSelectedOtId(id);
                      }}
                      className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New OT Rule</span>
                    </button>
                  )}
                </div>
                {canModifySettings && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void commitPatch(
                        { otPolicies: draftOtPolicies, otReasons: draftOtReasons },
                        'Updated Overtime Policies & Reasons'
                      )
                    }
                    className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white font-semibold inline-flex items-center gap-1.5 hover:bg-[#0066D6] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save OT Settings</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                <div className="sm:col-span-2">
                  <label className="block text-slate-500 mb-1">Policy Name</label>
                  <input
                    disabled={!canModifySettings}
                    value={activeOt.name}
                    onChange={(e) => updateActiveOt({ name: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Calculation Method</label>
                  <select
                    disabled={!canModifySettings}
                    value={activeOt.calculationMethod}
                    onChange={(e) =>
                      updateActiveOt({
                        calculationMethod: e.target.value as OtPolicy['calculationMethod'],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    <option value="daily">Daily Threshold Only</option>
                    <option value="weekly">Weekly Threshold Only</option>
                    <option value="combined">Combined (No Double Counting)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Compensation Method</label>
                  <select
                    disabled={!canModifySettings}
                    value={activeOt.compensationMethod}
                    onChange={(e) =>
                      updateActiveOt({
                        compensationMethod: e.target.value as OtPolicy['compensationMethod'],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    <option value="paid">100% Paid OT</option>
                    <option value="coff">Convert to COFF</option>
                    <option value="split">Split Paid / COFF</option>
                    <option value="manual_approval">Manual Decision</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Daily OT Threshold (h)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canModifySettings}
                    value={activeOt.dailyOtThreshold}
                    onChange={(e) => updateActiveOt({ dailyOtThreshold: Number(e.target.value) || 8 })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Weekly OT Threshold (h)</label>
                  <input
                    type="number"
                    step="1"
                    disabled={!canModifySettings}
                    value={activeOt.weeklyOtThreshold}
                    onChange={(e) => updateActiveOt({ weeklyOtThreshold: Number(e.target.value) || 48 })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Min Eligible Mins</label>
                  <input
                    type="number"
                    step="5"
                    disabled={!canModifySettings}
                    value={activeOt.minEligibleOtMinutes}
                    onChange={(e) =>
                      updateActiveOt({ minEligibleOtMinutes: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Paid Split %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!canModifySettings || activeOt.compensationMethod !== 'split'}
                    value={activeOt.splitPaidPercent}
                    onChange={(e) =>
                      updateActiveOt({
                        splitPaidPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Max OT / Day (h)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canModifySettings}
                    value={activeOt.maxOtPerDay}
                    onChange={(e) => updateActiveOt({ maxOtPerDay: Number(e.target.value) || 8 })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Max OT / Week (h)</label>
                  <input
                    type="number"
                    step="1"
                    disabled={!canModifySettings}
                    value={activeOt.maxOtPerWeek}
                    onChange={(e) => updateActiveOt({ maxOtPerWeek: Number(e.target.value) || 24 })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Max OT / Month (h)</label>
                  <input
                    type="number"
                    step="1"
                    disabled={!canModifySettings}
                    value={activeOt.maxOtPerMonth}
                    onChange={(e) => updateActiveOt({ maxOtPerMonth: Number(e.target.value) || 60 })}
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Monthly Warning (h)</label>
                  <input
                    type="number"
                    step="1"
                    disabled={!canModifySettings}
                    value={activeOt.warningThresholdHoursPerMonth}
                    onChange={(e) =>
                      updateActiveOt({ warningThresholdHoursPerMonth: Number(e.target.value) || 45 })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 flex flex-wrap items-center gap-4">
                {(
                  [
                    ['regularDays', 'Regular Days'],
                    ['weeklyOffs', 'Weekly Offs'],
                    ['publicHolidays', 'Public Holidays'],
                    ['additionalShifts', 'Additional Shifts'],
                    ['emergencyExtraDuty', 'Emergency Extra Duty'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canModifySettings}
                      checked={activeOt.eligibility[k]}
                      onChange={(e) =>
                        updateActiveOt({
                          eligibility: { ...activeOt.eligibility, [k]: e.target.checked },
                        })
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
                <label className="inline-flex items-center gap-1.5 cursor-pointer ml-auto font-medium">
                  <input
                    type="checkbox"
                    disabled={!canModifySettings}
                    checked={activeOt.requireApprovalBeforeCredit}
                    onChange={(e) =>
                      updateActiveOt({ requireApprovalBeforeCredit: e.target.checked })
                    }
                  />
                  <span>Require Approval Before Payroll Credit</span>
                </label>
              </div>
            </section>

            {/* Configurable OT Reasons */}
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-3">
              <h4 className="text-sm font-semibold">Configurable Overtime Reasons</h4>
              <div className="flex flex-wrap gap-2">
                {draftOtReasons.map((reason, idx) => (
                  <div
                    key={reason}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-black/10 dark:border-white/15 bg-slate-50 dark:bg-slate-800/70"
                  >
                    <span>{reason}</span>
                    {canModifySettings && draftOtReasons.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftOtReasons((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        aria-label={`Remove ${reason}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canModifySettings && (
                <div className="flex items-center gap-2 max-w-md">
                  <input
                    type="text"
                    value={newReasonInput}
                    onChange={(e) => setNewReasonInput(e.target.value)}
                    placeholder="Add new OT reason label..."
                    className="flex-1 h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = newReasonInput.trim();
                      if (trimmed && !draftOtReasons.includes(trimmed)) {
                        setDraftOtReasons((p) => [...p, trimmed]);
                        setNewReasonInput('');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-700 text-white font-medium cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: COFF & LEDGER */}
        {activeTab === 'coff' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 text-xs">
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Compensatory Off (COFF) Policy</h3>
                {canModifySettings && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void commitPatch({ coffPolicy: draftCoff }, 'Updated COFF Policy')}
                    className="h-8 px-3 rounded-lg bg-[#007AFF] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save COFF Policy</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <label className="col-span-2 inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canModifySettings}
                    checked={draftCoff.enabled}
                    onChange={(e) => setDraftCoff({ ...draftCoff, enabled: e.target.checked })}
                  />
                  <span>Enable Compensatory Off Ledger System</span>
                </label>

                <div>
                  <label className="block text-slate-500 mb-1">Conversion Mode</label>
                  <select
                    disabled={!canModifySettings}
                    value={draftCoff.conversionMode}
                    onChange={(e) =>
                      setDraftCoff({
                        ...draftCoff,
                        conversionMode: e.target.value as CoffPolicy['conversionMode'],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    <option value="hourly">Proportional Hourly Credit</option>
                    <option value="full_shift">Full / Half Shift Blocks</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Hours per 1 Day Credit</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canModifySettings}
                    value={draftCoff.conversionRatioHoursPerDay}
                    onChange={(e) =>
                      setDraftCoff({
                        ...draftCoff,
                        conversionRatioHoursPerDay: Math.max(1, Number(e.target.value) || 8),
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Min Additional Hrs</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canModifySettings}
                    value={draftCoff.minAdditionalWorkingHours}
                    onChange={(e) =>
                      setDraftCoff({
                        ...draftCoff,
                        minAdditionalWorkingHours: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Max Accumulated Days</label>
                  <input
                    type="number"
                    disabled={!canModifySettings}
                    value={draftCoff.maxAccumulatedDays}
                    onChange={(e) =>
                      setDraftCoff({
                        ...draftCoff,
                        maxAccumulatedDays: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Expiry Days</label>
                  <input
                    type="number"
                    disabled={!canModifySettings}
                    value={draftCoff.expiryDays}
                    onChange={(e) =>
                      setDraftCoff({
                        ...draftCoff,
                        expiryDays: Math.max(1, Number(e.target.value) || 90),
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canModifySettings}
                      checked={draftCoff.carryForwardEnabled}
                      onChange={(e) =>
                        setDraftCoff({ ...draftCoff, carryForwardEnabled: e.target.checked })
                      }
                    />
                    <span>Allow Carry Forward</span>
                  </label>
                </div>
              </div>

              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 space-y-2">
                <div className="font-medium text-slate-600 dark:text-slate-300">Eligible Categories</div>
                <div className="flex flex-wrap gap-3">
                  {CATEGORIES.map((cat) => (
                    <label key={cat} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canModifySettings}
                        checked={draftCoff.eligibleWorkCategories.includes(cat)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draftCoff.eligibleWorkCategories, cat]
                            : draftCoff.eligibleWorkCategories.filter((c) => c !== cat);
                          setDraftCoff({ ...draftCoff, eligibleWorkCategories: next });
                        }}
                      />
                      <span>{cat}</span>
                    </label>
                  ))}
                </div>
              </div>
            </section>

            {/* COFF Ledger Adjustments & History */}
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
              <h3 className="text-sm font-semibold">COFF Ledger & Manual Adjustments ({coffLedger.length})</h3>
              {canModifySettings && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    const res = await onAddCoffAdjustment({
                      ...coffForm,
                      periodKey: period.periodKey,
                    });
                    setBusy(false);
                    if (!res.ok) {
                      setBanner({ kind: 'err', text: res.error || 'Failed to record adjustment.' });
                    } else {
                      setBanner({ kind: 'ok', text: `COFF ledger entry recorded for ${coffForm.empId}.` });
                    }
                  }}
                  className="p-3 rounded-xl border border-black/10 dark:border-white/10 bg-slate-50/80 dark:bg-slate-950/60 grid grid-cols-2 sm:grid-cols-3 gap-2.5"
                >
                  <select
                    value={coffForm.empId}
                    onChange={(e) => setCoffForm({ ...coffForm, empId: e.target.value })}
                    className="col-span-2 h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.id} · {emp.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={coffForm.type}
                    onChange={(e) =>
                      setCoffForm({ ...coffForm, type: e.target.value as CoffLedgerEntry['type'] })
                    }
                    className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                  >
                    <option value="earned">Earned (+)</option>
                    <option value="utilised">Utilised (-)</option>
                    <option value="adjustment">Adjustment (+/-)</option>
                    <option value="expired">Expired (-)</option>
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Hours"
                    value={coffForm.hours}
                    onChange={(e) => setCoffForm({ ...coffForm, hours: Number(e.target.value) || 0 })}
                    className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                  />
                  <input
                    type="number"
                    step="0.25"
                    placeholder="Day Credits"
                    value={coffForm.credits}
                    onChange={(e) => setCoffForm({ ...coffForm, credits: Number(e.target.value) || 0 })}
                    className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                  />
                  <input
                    type="date"
                    value={coffForm.date}
                    onChange={(e) => setCoffForm({ ...coffForm, date: e.target.value })}
                    className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Adjustment reason..."
                    value={coffForm.reason}
                    onChange={(e) => setCoffForm({ ...coffForm, reason: e.target.value })}
                    className="col-span-2 h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-8 px-3 rounded-lg bg-[#007AFF] text-white font-semibold cursor-pointer"
                  >
                    Record Entry
                  </button>
                </form>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/10">
                {coffLedger.slice(0, 40).map((entry) => (
                  <div key={entry.id} className="py-2 flex items-center justify-between gap-2 tabular-nums">
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        <span className="font-mono font-semibold">{entry.empId}</span> · {entry.reason}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {entry.date} · {entry.type} · by {entry.createdBy}
                      </div>
                    </div>
                    <div className="text-right font-mono font-semibold shrink-0">
                      <span
                        className={
                          entry.type === 'earned' || (entry.type === 'adjustment' && entry.credits > 0)
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {entry.type === 'utilised' || entry.type === 'expired' ? '-' : '+'}
                        {Math.abs(entry.credits)}d ({Math.abs(entry.hours)}h)
                      </span>
                    </div>
                  </div>
                ))}
                {coffLedger.length === 0 && (
                  <div className="py-6 text-center text-slate-500">No COFF ledger entries yet.</div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: CALENDAR & WEEKLY OFFS */}
        {activeTab === 'calendar' && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 text-xs">
            <section className="xl:col-span-2 rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Configured Weekly Offs, Holidays & Events</h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    Drives the pinned Day Information panel, calendar shading, and scheduled working hours.
                  </p>
                </div>
                <span className="font-mono text-slate-500">{draftCalendar.length} rule(s)</span>
              </div>

              <div className="divide-y divide-black/[0.06] dark:divide-white/10">
                {draftCalendar.map((entry) => (
                  <div key={entry.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{entry.title}</span>
                        <span className="text-[11px] font-medium text-[#007AFF]">
                          {getDayTypeLabel(entry.dayType)}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {entry.recurrence === 'weekly' && entry.weekday !== undefined
                            ? `Every ${WEEKDAYS[entry.weekday]?.label}${
                                entry.weekOfMonth?.length
                                  ? ` (Week ${entry.weekOfMonth.join(', ')})`
                                  : ''
                              }`
                            : entry.recurrence === 'date_range'
                            ? `${entry.date} → ${entry.endDate}`
                            : entry.date}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Scope: <b className="capitalize">{entry.scope}</b>
                        {entry.targetIds?.length ? ` (${entry.targetIds.join(', ')})` : ''}
                        {entry.description ? ` · ${entry.description}` : ''}
                      </div>
                    </div>
                    {canModifySettings && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const next = draftCalendar.map((c) =>
                              c.id === entry.id ? { ...c, isActive: !c.isActive } : c
                            );
                            setDraftCalendar(next);
                            void commitPatch({ calendarEntries: next }, 'Toggled Calendar Rule');
                          }}
                          className={`h-7 px-2 rounded-lg border text-[11px] cursor-pointer ${
                            entry.isActive
                              ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-300 text-slate-500'
                          }`}
                        >
                          {entry.isActive ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = draftCalendar.filter((c) => c.id !== entry.id);
                            setDraftCalendar(next);
                            void commitPatch({ calendarEntries: next }, `Removed "${entry.title}"`);
                          }}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Delete calendar rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Create Calendar Entry Form */}
            {canModifySettings && (
              <form
                onSubmit={(e) => void handleSaveCalendarEntry(e)}
                className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold">Add Calendar / Weekly Off Rule</h3>
                <div>
                  <label className="block text-slate-500 mb-1">Title *</label>
                  <input
                    required
                    value={calForm.title}
                    onChange={(e) => setCalForm({ ...calForm, title: e.target.value })}
                    placeholder="e.g. Sunday Weekly Off, Pongal, Plant Maintenance"
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Day Type</label>
                  <select
                    value={calForm.dayType}
                    onChange={(e) =>
                      setCalForm({ ...calForm, dayType: e.target.value as CalendarDayType })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    {CALENDAR_DAY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {getDayTypeLabel(t)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Recurrence</label>
                  <select
                    value={calForm.recurrence}
                    onChange={(e) =>
                      setCalForm({
                        ...calForm,
                        recurrence: e.target.value as 'once' | 'weekly' | 'date_range',
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    <option value="once">Specific Single Date</option>
                    <option value="weekly">Repeating Weekly (e.g. Sunday / 2nd Sat)</option>
                    <option value="date_range">Date Range</option>
                  </select>
                </div>

                {calForm.recurrence === 'weekly' ? (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-slate-500 mb-1">Weekday</label>
                      <select
                        value={calForm.weekday}
                        onChange={(e) => setCalForm({ ...calForm, weekday: Number(e.target.value) })}
                        className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                      >
                        {WEEKDAYS.map((w) => (
                          <option key={w.value} value={w.value}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">Week of Month (empty = all)</label>
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4, 5].map((wk) => {
                          const active = calForm.weekOfMonth.includes(wk);
                          return (
                            <button
                              key={wk}
                              type="button"
                              onClick={() =>
                                setCalForm({
                                  ...calForm,
                                  weekOfMonth: active
                                    ? calForm.weekOfMonth.filter((w) => w !== wk)
                                    : [...calForm.weekOfMonth, wk],
                                })
                              }
                              className={`flex-1 h-8 rounded-lg border font-mono cursor-pointer ${
                                active
                                  ? 'bg-[#007AFF] text-white border-[#007AFF]'
                                  : 'border-black/10 dark:border-white/15'
                              }`}
                            >
                              {wk}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div className={calForm.recurrence === 'once' ? 'col-span-2' : ''}>
                      <label className="block text-slate-500 mb-1">Start Date</label>
                      <input
                        type="date"
                        required
                        value={calForm.date}
                        onChange={(e) => setCalForm({ ...calForm, date: e.target.value })}
                        className="w-full h-9 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    {calForm.recurrence === 'date_range' && (
                      <div>
                        <label className="block text-slate-500 mb-1">End Date</label>
                        <input
                          type="date"
                          required
                          value={calForm.endDate}
                          onChange={(e) => setCalForm({ ...calForm, endDate: e.target.value })}
                          className="w-full h-9 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-slate-500 mb-1">Scope</label>
                  <select
                    value={calForm.scope}
                    onChange={(e) =>
                      setCalForm({
                        ...calForm,
                        scope: e.target.value as 'factory' | 'department' | 'employee',
                        targetIds: [],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  >
                    <option value="factory">Entire Factory</option>
                    <option value="department">Specific Department / Contractor</option>
                    <option value="employee">Specific Employees</option>
                  </select>
                </div>

                {calForm.scope === 'department' && (
                  <div>
                    <label className="block text-slate-500 mb-1">Select Departments</label>
                    <select
                      multiple
                      value={calForm.targetIds}
                      onChange={(e) =>
                        setCalForm({
                          ...calForm,
                          targetIds: Array.from(e.target.selectedOptions, (o) => o.value),
                        })
                      }
                      className="w-full h-24 p-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {calForm.scope === 'employee' && (
                  <div>
                    <label className="block text-slate-500 mb-1">Select Employees</label>
                    <select
                      multiple
                      value={calForm.targetIds}
                      onChange={(e) =>
                        setCalForm({
                          ...calForm,
                          targetIds: Array.from(e.target.selectedOptions, (o) => o.value),
                        })
                      }
                      className="w-full h-28 p-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                    >
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.id} · {emp.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-slate-500 mb-1">Description / Note</label>
                  <input
                    value={calForm.description}
                    onChange={(e) => setCalForm({ ...calForm, description: e.target.value })}
                    placeholder="Optional notice for grid & Day Info panel"
                    className="w-full h-9 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || !calForm.title.trim()}
                  className="w-full h-9 rounded-lg bg-[#007AFF] text-white font-semibold hover:bg-[#0066D6] cursor-pointer"
                >
                  Add Calendar Entry
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 6: POLICY ASSIGNMENTS */}
        {activeTab === 'assignments' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 text-xs">
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Named Policy Profiles</h3>
                {canModifySettings && (
                  <button
                    type="button"
                    onClick={() => {
                      const next: PolicyProfile = {
                        id: `prof-${Date.now()}`,
                        name: `Profile ${draftProfiles.length + 1}`,
                        workingHoursPolicyId: draftWhPolicies[0]?.id ?? '',
                        otPolicyId: draftOtPolicies[0]?.id ?? '',
                        defaultShift: 'G',
                        effectiveFrom: `${period.year}-01-01`,
                      };
                      setDraftProfiles((p) => [...p, next]);
                    }}
                    className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Profile</span>
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {draftProfiles.map((prof) => {
                  const patchProf = (u: Partial<PolicyProfile>) =>
                    setDraftProfiles((prev) =>
                      prev.map((p) => (p.id === prof.id ? { ...p, ...u } : p))
                    );
                  return (
                    <div
                      key={prof.id}
                      className="p-3 rounded-xl border border-black/10 dark:border-white/10 bg-slate-50/70 dark:bg-slate-950/50 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          disabled={!canModifySettings}
                          value={prof.name}
                          onChange={(e) => patchProf({ name: e.target.value })}
                          className="flex-1 h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-semibold"
                        />
                        <select
                          disabled={!canModifySettings}
                          value={prof.defaultShift}
                          onChange={(e) => patchProf({ defaultShift: e.target.value as ShiftCode })}
                          className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                        >
                          {SHIFT_ORDER.map((s) => (
                            <option key={s} value={s}>
                              Shift {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          disabled={!canModifySettings}
                          value={prof.workingHoursPolicyId}
                          onChange={(e) => patchProf({ workingHoursPolicyId: e.target.value })}
                          className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                        >
                          {draftWhPolicies.map((w) => (
                            <option key={w.id} value={w.id}>
                              WH: {w.name}
                            </option>
                          ))}
                        </select>
                        <select
                          disabled={!canModifySettings}
                          value={prof.otPolicyId}
                          onChange={(e) => patchProf({ otPolicyId: e.target.value })}
                          className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                        >
                          {draftOtPolicies.map((o) => (
                            <option key={o.id} value={o.id}>
                              OT: {o.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              {canModifySettings && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void commitPatch(
                      { policyProfiles: draftProfiles, policyAssignments: draftAssignments },
                      'Updated Policy Profiles & Assignments'
                    )
                  }
                  className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Profiles & Assignments</span>
                </button>
              )}
            </section>

            {/* Assignment Scopes */}
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold">Scope Assignments (Precedence: Employee &gt; Dept &gt; Category &gt; Factory)</h3>

              {canModifySettings && (
                <div className="p-3 rounded-xl border border-black/10 dark:border-white/10 bg-slate-50/70 dark:bg-slate-950/50 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={assignForm.profileId}
                    onChange={(e) => setAssignForm({ ...assignForm, profileId: e.target.value })}
                    className="col-span-2 h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                  >
                    {draftProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.level}
                    onChange={(e) =>
                      setAssignForm({
                        ...assignForm,
                        level: e.target.value as PolicyAssignment['level'],
                        targetId:
                          e.target.value === 'category'
                            ? 'CL'
                            : e.target.value === 'employee'
                            ? employees[0]?.id ?? ''
                            : e.target.value === 'department'
                            ? departments[0]?.name ?? ''
                            : '',
                      })
                    }
                    className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                  >
                    <option value="factory">Factory</option>
                    <option value="category">Category</option>
                    <option value="department">Department</option>
                    <option value="employee">Employee</option>
                  </select>
                  {assignForm.level === 'factory' ? (
                    <div className="h-8 px-2 rounded-lg border border-dashed border-black/15 flex items-center text-slate-500">
                      All Staff
                    </div>
                  ) : assignForm.level === 'category' ? (
                    <select
                      value={assignForm.targetId}
                      onChange={(e) => setAssignForm({ ...assignForm, targetId: e.target.value })}
                      className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : assignForm.level === 'department' ? (
                    <select
                      value={assignForm.targetId}
                      onChange={(e) => setAssignForm({ ...assignForm, targetId: e.target.value })}
                      className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={assignForm.targetId}
                      onChange={(e) => setAssignForm({ ...assignForm, targetId: e.target.value })}
                      className="h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900"
                    >
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.id} · {emp.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="date"
                    value={assignForm.effectiveFrom}
                    onChange={(e) => setAssignForm({ ...assignForm, effectiveFrom: e.target.value })}
                    className="col-span-2 h-8 px-2 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const entry: PolicyAssignment = {
                        id: `pa-${Date.now()}`,
                        profileId: assignForm.profileId || draftProfiles[0]?.id || '',
                        level: assignForm.level,
                        targetId: assignForm.level === 'factory' ? undefined : assignForm.targetId,
                        effectiveFrom: assignForm.effectiveFrom,
                        effectiveTo: assignForm.effectiveTo || undefined,
                        updatedBy: operatorRole,
                        updatedAt: new Date().toISOString(),
                      };
                      setDraftAssignments((p) => [...p, entry]);
                    }}
                    className="col-span-2 h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-700 text-white font-semibold cursor-pointer"
                  >
                    + Assign Scope Rule
                  </button>
                </div>
              )}

              <div className="divide-y divide-black/[0.06] dark:divide-white/10">
                {draftAssignments.map((a) => {
                  const profName = draftProfiles.find((p) => p.id === a.profileId)?.name || a.profileId;
                  return (
                    <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">
                          {profName}{' '}
                          <span className="font-normal text-[#007AFF]">
                            [{a.level.toUpperCase()}
                            {a.targetId ? `: ${a.targetId}` : ''}]
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Effective from {a.effectiveFrom}
                          {a.effectiveTo ? ` to ${a.effectiveTo}` : ''}
                        </div>
                      </div>
                      {canModifySettings && draftAssignments.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftAssignments((prev) => prev.filter((x) => x.id !== a.id))
                          }
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 7: APPROVALS, LOCKS & SYNC */}
        {activeTab === 'approvals_sync' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Role Permissions & Multi-Stage OT Workflow */}
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Approval Workflow & Permissions</h3>
                {canModifySettings && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void commitPatch(
                        { approvalSettings: draftApprovals },
                        'Updated Approval & Role Permissions'
                      )
                    }
                    className="h-8 px-3 rounded-lg bg-[#007AFF] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Permissions</span>
                  </button>
                )}
              </div>

              {(
                [
                  ['attendanceEditRoles', 'Roles allowed to edit attendance'],
                  ['otApproverRoles', 'Roles allowed to approve/reject OT'],
                  ['monthlyApprovalRoles', 'Roles allowed to sign off monthly closing'],
                  ['monthLockRoles', 'Roles allowed to lock periods'],
                  ['monthReopenRoles', 'Roles allowed to reopen locked periods'],
                ] as const
              ).map(([field, label]) => (
                <div key={field} className="space-y-1.5">
                  <div className="font-medium text-slate-600 dark:text-slate-300">{label}</div>
                  <div className="flex flex-wrap gap-3">
                    {ROLES.map((r) => {
                      const arr = draftApprovals[field];
                      const checked = arr.includes(r);
                      return (
                        <label key={r} className="inline-flex items-center gap-1.5 cursor-pointer capitalize">
                          <input
                            type="checkbox"
                            disabled={!canModifySettings}
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...arr, r]
                                : arr.filter((x) => x !== r);
                              setDraftApprovals({ ...draftApprovals, [field]: next });
                            }}
                          />
                          <span>{r}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 space-y-2">
                <div className="font-medium text-slate-600 dark:text-slate-300">OT Approval Stages</div>
                <div className="flex flex-wrap gap-3">
                  {OT_STAGES.map((st) => {
                    const checked = draftApprovals.otApprovalStages.includes(st);
                    return (
                      <label key={st} className="inline-flex items-center gap-1.5 cursor-pointer capitalize">
                        <input
                          type="checkbox"
                          disabled={!canModifySettings}
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...draftApprovals.otApprovalStages, st]
                              : draftApprovals.otApprovalStages.filter((x) => x !== st);
                            setDraftApprovals({ ...draftApprovals, otApprovalStages: next });
                          }}
                        />
                        <span>{st}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 pt-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  disabled={!canModifySettings}
                  checked={draftApprovals.requireReasonOnReopen}
                  onChange={(e) =>
                    setDraftApprovals({ ...draftApprovals, requireReasonOnReopen: e.target.checked })
                  }
                />
                <span>Require written reason when Admin reopens a locked period</span>
              </label>
            </section>

            {/* Sync, Archives, Granular Locks & Exports */}
            <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Central Sync, Locks & Backups ({period.label})</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onForceResync}
                    className="h-8 px-2.5 inline-flex items-center gap-1.5 font-medium rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Resync</span>
                  </button>
                  <ExportMenu
                    variant="primary"
                    options={[
                      {
                        id: 'settings-archive-xlsx',
                        label: 'Export Multi-Year Archive (.xlsx)',
                        description: `4-sheet Excel: ${period.label}, All ${sortedPeriods.length} Months, Calendar & Audit`,
                        onSelect: exportArchiveWorkbookExcel,
                      },
                      {
                        id: 'settings-period-xlsx',
                        label: `Export ${period.label} Only (.xlsx)`,
                        description: `${employees.length} employees × ${period.daysInMonth} days`,
                        onSelect: exportSinglePeriodExcel,
                      },
                      {
                        id: 'settings-period-csv',
                        label: `Export ${period.label} (CSV)`,
                        description: `${employees.length} employees × ${period.daysInMonth} days`,
                        onSelect: exportPeriodCsv,
                      },
                      {
                        id: 'settings-all-years-csv',
                        label: 'Export All Stored Years (CSV)',
                        description: `Combined archive across ${sortedPeriods.length} stored month(s)`,
                        onSelect: exportAllYearsCsv,
                      },
                      {
                        id: 'settings-audit-csv',
                        label: 'Export Audit Log (CSV)',
                        description: `${auditLog.length} recorded changes & approvals`,
                        onSelect: exportAuditLogCsv,
                      },
                      {
                        id: 'settings-backup-json',
                        label: 'Export Full Workspace Backup (JSON)',
                        description: 'Complete settings, rosters, COFF & multi-year archive',
                        onSelect: exportWorkspaceBackupJson,
                      },
                    ]}
                  />
                </div>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-[11px] text-slate-500">Revision</div>
                  <div className="font-mono font-bold mt-0.5">#{revision}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-[11px] text-slate-500">Archives</div>
                  <div className="font-mono font-bold mt-0.5">{sortedPeriods.length} mos</div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-[11px] text-slate-500">Offline Queue</div>
                  <div className="font-mono font-bold mt-0.5">{offlineQueueCount}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-[11px] text-slate-500">Operators</div>
                  <div className="font-mono font-bold mt-0.5">{operators.length} live</div>
                </div>
              </dl>

              {/* Multi-Year Archives */}
              <div>
                <div className="flex items-center gap-1.5 font-medium text-slate-500 mb-1.5">
                  <Archive className="w-3.5 h-3.5" />
                  <span>Stored Monthly Archives</span>
                </div>
                <div className="max-h-32 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/10 border border-black/10 dark:border-white/10 rounded-xl px-3">
                  {sortedPeriods.map((p) => (
                    <div key={p.periodKey} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {p.label}
                        {p.periodKey === period.periodKey && (
                          <span className="ml-1.5 text-[11px] text-[#007AFF]">(active)</span>
                        )}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className={p.locked ? 'text-amber-600 font-mono' : 'text-emerald-600 font-mono'}>
                          {p.locked ? 'Locked' : 'Open'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectPeriod(p.year, p.month)}
                          className="text-[#007AFF] hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Granular Week & Month Lock Controls */}
              <div className="space-y-2 pt-2 border-t border-black/[0.06] dark:border-white/10">
                <div className="font-semibold">Granular Week & Month Locking</div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((wk) => {
                    const isWkLocked = Boolean(period.lockedWeeks?.[wk]);
                    return (
                      <button
                        key={wk}
                        type="button"
                        disabled={!canLock}
                        onClick={() =>
                          onTogglePeriodLock(!isWkLocked, lockReason || `Week ${wk} toggle`, 'week', wk)
                        }
                        className={`p-2 rounded-lg border font-mono font-medium flex flex-col items-center gap-1 disabled:opacity-50 cursor-pointer ${
                          isWkLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-black/10 dark:border-white/15'
                        }`}
                      >
                        <span className="text-[10px]">W{wk}</span>
                        {isWkLocked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={lockReason}
                    onChange={(e) => setLockReason(e.target.value)}
                    placeholder="Reason for lock/unlock..."
                    className="flex-1 min-w-[160px] h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={!canLock}
                    onClick={() => onTogglePeriodLock(!period.locked, lockReason, 'month')}
                    className="h-8 px-3 rounded-lg border border-black/10 dark:border-white/15 inline-flex items-center gap-1.5 font-medium cursor-pointer"
                  >
                    {period.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{period.locked ? 'Unlock Month' : 'Lock Month'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canLock}
                    onClick={onResetWorkspace}
                    className="h-8 px-3 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 inline-flex items-center gap-1.5 font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Seed</span>
                  </button>
                </div>
              </div>

              {/* Audit Stream */}
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10">
                <div className="font-semibold mb-1.5">Recent Audit Feed</div>
                <div className="max-h-36 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/10">
                  {auditLog.slice(0, 14).map((a) => (
                    <div key={a.id} className="py-1.5 flex justify-between gap-2">
                      <span className="truncate">
                        <b>{a.actor}</b> · {a.detail}
                      </span>
                      <span className="font-mono text-slate-400 shrink-0">
                        {new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
