import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckSquare,
  Clock,
  Lock,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  computeRetentionForRange,
  EXIT_REASONS,
  getLiveDefaultDay,
  isEmployeeInPeriod,
  MONTH_NAMES,
} from '../data/seedDecember2026';
import { getCellShiftDetails } from '../engines/attendanceParser';
import { resolveDayCalendar } from '../engines/calendarEngine';
import { calculateDailyWorkingHours } from '../engines/workingHoursEngine';
import type {
  AuditEntry,
  Category,
  DepartmentRecord,
  EmployeeLeaveRecord,
  EmployeeRow,
  EmployeeStatus,
  OtRecord,
  PeriodData,
  ShiftRosterEntry,
  SystemSettings,
  UserRole,
} from '../types/attendance';
import {
  downloadCsv,
  downloadExcelWorkbook,
  downloadJson,
  downloadMultiSectionCsv,
} from '../utils/exportUtils';
import { EmployeeAvatar } from './EmployeeAvatar';
import { ExportMenu } from './ExportMenu';

type StandingTab = 'all' | 'active' | 'hold' | 'exited';
type BulkPanelMode = 'none' | 'resign' | 'transfer' | 'delete';

interface OperationsOverviewProps {
  period: PeriodData;
  employees: EmployeeRow[];
  departments: DepartmentRecord[];
  departmentFilter: string;
  onChangeDepartmentFilter: (dept: string) => void;
  onManageDepartments?: () => void;
  onNavigateClosing?: () => void;
  onNavigateRotations?: () => void;
  auditLog: AuditEntry[];
  operatorRole: UserRole;
  settings: SystemSettings;
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  rosters: ShiftRosterEntry[];
  onApproveOt: (
    id: string,
    status: 'approved' | 'rejected' | 'pending'
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenEmployee: (emp: EmployeeRow) => void;
  onOpenAddEmployee: () => void;
  onModerateStatus: (empId: string, status: EmployeeStatus) => void;
  onDeleteEmployee: (empId: string) => void;
  onBulkAction: (payload: {
    ids: string[];
    action: 'activate' | 'hold' | 'resign' | 'terminate' | 'transfer' | 'delete';
    date?: string;
    reason?: string;
    departmentOrContractor?: string;
    shiftDefault?: 'A' | 'B' | 'C' | 'G';
  }) => Promise<{ ok: boolean; error?: string }>;
  onJumpToCell: (category: Category, empId: string, dayIdx: number) => void;
}

const SHIFT_BAR_STYLE: Record<string, { label: string; bar: string; text: string }> = {
  A: { label: 'Shift A', bar: 'bg-blue-600', text: 'text-blue-700 dark:text-blue-300' },
  B: { label: 'Shift B', bar: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
  C: { label: 'Shift C', bar: 'bg-violet-600', text: 'text-violet-700 dark:text-violet-300' },
  G: { label: 'General', bar: 'bg-emerald-600', text: 'text-emerald-700 dark:text-emerald-300' },
};

export function OperationsOverview({
  period,
  employees,
  departments,
  departmentFilter,
  onChangeDepartmentFilter,
  onManageDepartments,
  onNavigateClosing,
  onNavigateRotations,
  auditLog,
  operatorRole,
  settings,
  otRecords,
  leaveRecords,
  onApproveOt,
  onOpenEmployee,
  onOpenAddEmployee,
  onModerateStatus,
  onDeleteEmployee,
  onBulkAction,
  onJumpToCell,
}: OperationsOverviewProps) {
  const [selectedDay, setSelectedDay] = useState<number>(() =>
    getLiveDefaultDay(period.year, period.month)
  );
  const [rosterSearch, setRosterSearch] = useState('');
  const [standingTab, setStandingTab] = useState<StandingTab>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkMode, setBulkMode] = useState<BulkPanelMode>('none');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState('');
  const [resignDate, setResignDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [resignReason, setResignReason] = useState<string>(EXIT_REASONS[0]);
  const [resignType, setResignType] = useState<'resign' | 'terminate'>('resign');
  const [transferDept, setTransferDept] = useState(
    () => departments.find((d) => d.isActive)?.name ?? 'GENERAL'
  );
  const [transferShift, setTransferShift] = useState<'A' | 'B' | 'C' | 'G' | ''>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDay(getLiveDefaultDay(period.year, period.month));
  }, [period.month, period.periodKey, period.year]);

  useEffect(() => {
    if (selectedDay > period.daysInMonth) {
      setSelectedDay(period.daysInMonth);
    }
  }, [period.daysInMonth, selectedDay]);

  useEffect(() => {
    if (departments.length > 0 && !departments.some((d) => d.name === transferDept)) {
      const firstActive = departments.find((d) => d.isActive) ?? departments[0];
      if (firstActive) setTransferDept(firstActive.name);
    }
  }, [departments, transferDept]);

  useEffect(() => {
    const valid = new Set(employees.map((e) => e.id));
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)));
  }, [employees]);

  const safeDay = Math.min(selectedDay, period.daysInMonth);
  const dayIdx = safeDay - 1;
  const monthShort = (MONTH_NAMES[period.month - 1] ?? 'Month').slice(0, 3);

  const canModerate = operatorRole !== 'viewer';
  const canDelete = operatorRole === 'admin' || operatorRole === 'hr';
  const canApproveOt = settings.approvalSettings.otApproverRoles.includes(operatorRole);

  const dayCalendar = useMemo(
    () =>
      resolveDayCalendar(period.year, period.month, safeDay, settings, {
        departmentFilter,
        legacyHolidays: period.holidays,
      }),
    [departmentFilter, period.holidays, period.month, period.year, safeDay, settings]
  );

  const scopedEmployees = useMemo(() => {
    if (departmentFilter === 'ALL') return employees;
    const target = departmentFilter.toUpperCase();
    return employees.filter((e) => e.departmentOrContractor.toUpperCase() === target);
  }, [departmentFilter, employees]);

  const annualRetention = useMemo(
    () =>
      computeRetentionForRange(
        scopedEmployees,
        `${period.year}-01-01`,
        `${period.year}-12-31`,
        String(period.year)
      ),
    [period.year, scopedEmployees]
  );

  const periodOts = useMemo(
    () => otRecords.filter((o) => o.periodKey === period.periodKey),
    [otRecords, period.periodKey]
  );

  const periodLeaves = useMemo(
    () =>
      leaveRecords.filter((l) => l.periodKey === period.periodKey && l.status !== 'rejected'),
    [leaveRecords, period.periodKey]
  );

  const summary = useMemo(() => {
    let present = 0;
    let leave = 0;
    let unmarked = 0;
    let dailyNetHours = 0;
    let dailyShortfallHours = 0;
    let dailyOtHours = 0;
    let onHoldCount = 0;
    let exitedCount = 0;
    let periodRosterCount = 0;
    const shiftCounts: Record<string, number> = { A: 0, B: 0, C: 0, G: 0 };

    const scopedIds = new Set(scopedEmployees.map((e) => e.id));
    const leaveTodaySet = new Set(
      periodLeaves.filter((l) => l.dayIdx === dayIdx).map((l) => l.empId)
    );

    for (const o of periodOts) {
      if (scopedIds.has(o.empId) && o.dayIdx === dayIdx && o.status !== 'rejected') {
        dailyOtHours += o.totalHours;
      }
    }

    for (const emp of scopedEmployees) {
      if (emp.status === 'hold') onHoldCount += 1;
      if (emp.status === 'resigned' || emp.status === 'terminated') exitedCount += 1;

      if (!isEmployeeInPeriod(emp, period.year, period.month)) continue;
      periodRosterCount += 1;

      const row = period.cells[emp.id] ?? [];
      const dayCell = row[dayIdx];
      const details = getCellShiftDetails(dayCell);
      const dailyWh = calculateDailyWorkingHours(
        emp,
        dayCell,
        period.year,
        period.month,
        safeDay,
        settings,
        period.holidays
      );
      dailyNetHours += dailyWh.netActualHours;
      dailyShortfallHours += dailyWh.shortfallHours;

      if (details.length > 0) {
        present += 1;
        for (const d of details) {
          shiftCounts[d.shift] = (shiftCounts[d.shift] ?? 0) + 1;
        }
      } else if (leaveTodaySet.has(emp.id)) {
        leave += 1;
      } else {
        unmarked += 1;
      }
    }

    const pendingOtList = periodOts
      .filter((o) => scopedIds.has(o.empId) && o.status === 'pending')
      .map((o) => {
        const emp = scopedEmployees.find((e) => e.id === o.empId);
        return {
          ...o,
          empName: emp?.name ?? o.empId,
          category: emp?.category ?? ('STAFF' as Category),
        };
      });

    const attendanceRate =
      periodRosterCount > 0 ? Math.round((present / periodRosterCount) * 100) : 0;

    return {
      present,
      leave,
      unmarked,
      dailyNetHours: Number(dailyNetHours.toFixed(1)),
      dailyShortfallHours: Number(dailyShortfallHours.toFixed(1)),
      dailyOtHours: Number(dailyOtHours.toFixed(1)),
      onHoldCount,
      exitedCount,
      periodRosterCount,
      attendanceRate,
      shiftCounts,
      pendingOtList,
    };
  }, [dayIdx, period.cells, period.holidays, period.month, period.year, periodLeaves, periodOts, safeDay, scopedEmployees, settings]);

  const departmentBreakdown = useMemo(() => {
    const unitMeta = new Map(departments.map((d) => [d.name.toUpperCase(), d]));
    const buckets = new Map<
      string,
      {
        name: string;
        code: string;
        type: 'department' | 'contractor';
        headName?: string;
        roster: number;
        present: number;
        leave: number;
        unmarked: number;
        otHours: number;
      }
    >();

    for (const d of departments) {
      if (!d.isActive) continue;
      buckets.set(d.name.toUpperCase(), {
        name: d.name,
        code: d.code,
        type: d.type,
        headName: d.headName,
        roster: 0,
        present: 0,
        leave: 0,
        unmarked: 0,
        otHours: 0,
      });
    }

    const leaveTodaySet = new Set(
      periodLeaves.filter((l) => l.dayIdx === dayIdx).map((l) => l.empId)
    );
    const otTodayByEmp = new Map<string, number>();
    for (const o of periodOts) {
      if (o.dayIdx === dayIdx && o.status !== 'rejected') {
        otTodayByEmp.set(o.empId, (otTodayByEmp.get(o.empId) ?? 0) + o.totalHours);
      }
    }

    for (const emp of employees) {
      if (!isEmployeeInPeriod(emp, period.year, period.month)) continue;
      const key = emp.departmentOrContractor.toUpperCase();
      const meta = unitMeta.get(key);
      const b = buckets.get(key) ?? {
        name: key,
        code: meta?.code ?? key.slice(0, 6),
        type: meta?.type ?? (emp.category === 'CL' ? 'contractor' : 'department'),
        headName: meta?.headName,
        roster: 0,
        present: 0,
        leave: 0,
        unmarked: 0,
        otHours: 0,
      };
      b.roster += 1;
      const details = getCellShiftDetails(period.cells[emp.id]?.[dayIdx]);
      if (details.length > 0) {
        b.present += 1;
      } else if (leaveTodaySet.has(emp.id)) {
        b.leave += 1;
      } else {
        b.unmarked += 1;
      }
      b.otHours += otTodayByEmp.get(emp.id) ?? 0;
      buckets.set(key, b);
    }

    return Array.from(buckets.values()).sort((a, b) => {
      if (b.roster !== a.roster) return b.roster - a.roster;
      return a.name.localeCompare(b.name);
    });
  }, [dayIdx, departments, employees, period.cells, period.month, period.year, periodLeaves, periodOts]);

  const standingCounts = useMemo(() => {
    let active = 0;
    let hold = 0;
    let exited = 0;
    for (const emp of scopedEmployees) {
      if (emp.status === 'active') active += 1;
      else if (emp.status === 'hold') hold += 1;
      else exited += 1;
    }
    return { all: scopedEmployees.length, active, hold, exited };
  }, [scopedEmployees]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return scopedEmployees.filter((e) => {
      if (standingTab === 'active' && e.status !== 'active') return false;
      if (standingTab === 'hold' && e.status !== 'hold') return false;
      if (standingTab === 'exited' && e.status !== 'resigned' && e.status !== 'terminated') {
        return false;
      }
      if (!q) return true;
      return `${e.id} ${e.name} ${e.departmentOrContractor} ${e.supervisor ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [rosterSearch, scopedEmployees, standingTab]);

  const allVisibleSelected =
    filteredRoster.length > 0 && filteredRoster.every((e) => selectedIds.includes(e.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visible = new Set(filteredRoster.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filteredRoster.map((e) => e.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleSelectOne = (empId: string) => {
    setSelectedIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const runBulk = async (
    action: 'activate' | 'hold' | 'resign' | 'terminate' | 'transfer' | 'delete',
    extra?: {
      date?: string;
      reason?: string;
      departmentOrContractor?: string;
      shiftDefault?: 'A' | 'B' | 'C' | 'G';
    }
  ) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setBulkFeedback('');
    const res = await onBulkAction({ ids: selectedIds, action, ...extra });
    setBulkBusy(false);
    if (!res.ok) {
      setBulkFeedback(res.error || 'Bulk operation failed.');
      return;
    }
    setBulkFeedback(`Updated ${selectedIds.length} employee record(s).`);
    setSelectedIds([]);
    setBulkMode('none');
  };

  const buildRosterSheetData = () => {
    const focusHeader = `${monthShort} ${safeDay}`;
    const headers = [
      'Period',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Default Shift',
      'Standing',
      'DOJ',
      'DOR',
      focusHeader,
      'Month Present Days',
      'Month OT Hours',
    ];
    const rows = filteredRoster.map((emp) => {
      const row = period.cells[emp.id] ?? [];
      const dayCode = row[dayIdx]?.code ?? '';
      let pDays = 0;
      for (const rec of row) {
        if (getCellShiftDetails(rec).length > 0) pDays += 1;
      }
      const otSum = periodOts
        .filter((o) => o.empId === emp.id && o.status !== 'rejected')
        .reduce((s, o) => s + o.totalHours, 0);
      return [
        period.periodKey,
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        emp.supervisor ?? '',
        emp.shiftDefault ?? '',
        emp.status,
        emp.doj ?? '',
        emp.dor ?? '',
        dayCode,
        pDays,
        Number(otSum.toFixed(1)),
      ];
    });
    return { headers, rows };
  };

  const exportDashboardExcel = async () => {
    const roster = buildRosterSheetData();
    await downloadExcelWorkbook(
      `daily-operations-${period.periodKey}-day${String(safeDay).padStart(2, '0')}.xlsx`,
      [
        {
          title: 'Daily Roster',
          headers: roster.headers,
          rows: roster.rows,
          stickyColumnsCount: 3,
        },
        {
          title: 'Daily Summary',
          headers: ['Metric', 'Value'],
          rows: [
            ['Period', period.label],
            ['Focus Day', `${String(safeDay).padStart(2, '0')} ${monthShort} ${period.year}`],
            ['Calendar Event', dayCalendar.fullDescription || 'Regular Working Day'],
            ['Active Roster in Period', summary.periodRosterCount],
            ['Present', summary.present],
            ['Deployment %', `${summary.attendanceRate}%`],
            ['Daily Net Working Hours', summary.dailyNetHours],
            ['Daily Shortfall Hours', summary.dailyShortfallHours],
            ['Individual Leaves', summary.leave],
            ['Unmarked', summary.unmarked],
            ['Daily OT Hours', summary.dailyOtHours],
            ['Pending OT Approvals', summary.pendingOtList.length],
            [`${period.year} Retain Ratio %`, `${annualRetention.retainRatioPct}%`],
            ...(['A', 'B', 'C', 'G'] as const).map((s) => [
              `${SHIFT_BAR_STYLE[s].label} Deployment`,
              summary.shiftCounts[s] ?? 0,
            ]),
          ],
        },
        {
          title: 'Pending OT Queue',
          headers: ['Employee ID', 'Name', 'Day', 'OT Shift', 'Hours', 'Reason'],
          rows:
            summary.pendingOtList.length > 0
              ? summary.pendingOtList.map((o) => [
                  o.empId,
                  o.empName,
                  `${monthShort} ${o.dayIdx + 1}`,
                  o.otShift,
                  o.totalHours,
                  o.reason,
                ])
              : [['—', 'No pending OT entries', '', '', '', '']],
        },
      ]
    );
  };

  const exportDailyRosterCsv = () => {
    const { headers, rows } = buildRosterSheetData();
    downloadCsv(
      `dashboard-roster-${period.periodKey}-day${String(safeDay).padStart(2, '0')}.csv`,
      headers,
      rows
    );
  };

  const exportDailySummaryCsv = () => {
    downloadMultiSectionCsv(
      `dashboard-summary-${period.periodKey}-day${String(safeDay).padStart(2, '0')}.csv`,
      [
        {
          title: `Daily Operations Summary (${String(safeDay).padStart(2, '0')} ${monthShort} ${period.year})`,
          headers: ['Metric', 'Value'],
          rows: [
            ['Period', period.label],
            ['Focus Day', `${String(safeDay).padStart(2, '0')} ${monthShort} ${period.year}`],
            ['Present', summary.present],
            ['Net Working Hours', summary.dailyNetHours],
            ['Individual Leaves', summary.leave],
            ['Unmarked', summary.unmarked],
            ['Daily OT Hours', summary.dailyOtHours],
            ['Pending OT Approvals', summary.pendingOtList.length],
          ],
        },
      ]
    );
  };

  const exportDashboardJson = () => {
    downloadJson(`dashboard-${period.periodKey}-day${String(safeDay).padStart(2, '0')}.json`, {
      period: period.periodKey,
      label: period.label,
      focusDay: safeDay,
      calendar: dayCalendar,
      annualRetention,
      summary,
      rosterCount: filteredRoster.length,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Day & Department Focus Strip */}
      <div className="flex flex-col gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">
              Daily Workforce Operations · {period.label}
              {departmentFilter !== 'ALL' ? ` · ${departmentFilter}` : ''}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All-department live overview.
              {dayCalendar.fullDescription ? ` · Calendar: ${dayCalendar.fullDescription}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onNavigateRotations && (
              <button
                type="button"
                onClick={onNavigateRotations}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Rotations</span>
              </button>
            )}
            {onNavigateClosing && (
              <button
                type="button"
                onClick={onNavigateClosing}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-emerald-600" />
                <span>Closing</span>
              </button>
            )}
            <select
              aria-label="Filter department"
              value={departmentFilter}
              onChange={(e) => onChangeDepartmentFilter(e.target.value)}
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 max-w-[180px]"
            >
              <option value="ALL">All Departments ({employees.length})</option>
              {departmentBreakdown.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name} ({d.roster})
                </option>
              ))}
            </select>
            {onManageDepartments && (
              <button
                type="button"
                onClick={onManageDepartments}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Depts</span>
              </button>
            )}
            <select
              aria-label="Focus Day"
              value={safeDay}
              onChange={(e) => setSelectedDay(Number(e.target.value))}
              className="h-8 px-2.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {Array.from({ length: period.daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {String(d).padStart(2, '0')} {monthShort} {period.year}
                </option>
              ))}
            </select>
            <ExportMenu
              options={[
                {
                  id: 'dashboard-xlsx',
                  label: 'Export Daily Operations (.xlsx)',
                  description: `3-sheet Excel workbook: Roster (${filteredRoster.length}), Summary & OT Queue`,
                  onSelect: exportDashboardExcel,
                },
                {
                  id: 'roster-csv',
                  label: 'Export Filtered Roster (CSV)',
                  description: `${filteredRoster.length} employees with ${monthShort} ${safeDay} & month totals`,
                  onSelect: exportDailyRosterCsv,
                },
                {
                  id: 'summary-csv',
                  label: 'Export Daily Summary (CSV)',
                  description: 'KPIs & metrics summary',
                  onSelect: exportDailySummaryCsv,
                },
                {
                  id: 'dashboard-json',
                  label: 'Export Dashboard Snapshot (JSON)',
                  description: 'Structured daily metrics & retention summary',
                  onSelect: exportDashboardJson,
                },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Modern Colored 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-gradient-to-br from-blue-50 to-white dark:from-blue-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-300 font-medium">
            <span>
              Present on {monthShort} {safeDay}
            </span>
            <Users className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {summary.present}
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
              {' '}
              / {summary.periodRosterCount}
            </span>
          </div>
          <div className="text-xs text-blue-700/80 dark:text-blue-300/80 mt-1">
            {summary.attendanceRate}% · {summary.dailyNetHours}h net ({summary.dailyShortfallHours}h short)
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            <span>Independent OT Logged</span>
            <Clock className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {summary.dailyOtHours.toFixed(1)}
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400"> hrs</span>
          </div>
          <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-1">
            {summary.pendingOtList.length} pending OT approval(s) in {monthShort}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/70 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-amber-800 dark:text-amber-300 font-medium">
            <span>Leaves & Unmarked</span>
            <AlertTriangle className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {summary.leave}
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
              {' '}
              leave · {summary.unmarked} unmarked
            </span>
          </div>
          <div className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-1">
            {dayCalendar.shortLabel ? `Calendar: ${dayCalendar.shortLabel}` : 'Standard Working Day'}
          </div>
        </div>

        <div className="rounded-xl border border-violet-200/80 dark:border-violet-900/70 bg-gradient-to-br from-violet-50 to-white dark:from-violet-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-violet-700 dark:text-violet-300 font-medium">
            <span>{period.year} Retain Ratio</span>
            <ShieldCheck className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {annualRetention.retainRatioPct}%
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
              {' '}
              · {annualRetention.turnoverPct}% exit
            </span>
          </div>
          <div className="text-xs text-violet-700/80 dark:text-violet-300/80 mt-1">
            +{annualRetention.joined} joined · -{annualRetention.exited} exited · {summary.onHoldCount} hold
          </div>
        </div>
      </div>

      {/* Live Department Attendance Breakdown */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold">
              Department & Contractor Live Coverage ({monthShort} {safeDay})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any unit to scope dashboard metrics and personnel roster
            </p>
          </div>
          {departmentFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onChangeDepartmentFilter('ALL')}
              className="h-7 px-2.5 text-xs font-medium rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 cursor-pointer"
            >
              Show All Departments
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 tabular-nums">
          {departmentBreakdown.map((dept) => {
            const pct = dept.roster > 0 ? Math.round((dept.present / dept.roster) * 100) : 0;
            const isSelected = departmentFilter.toUpperCase() === dept.name.toUpperCase();
            return (
              <button
                key={dept.name}
                type="button"
                onClick={() => onChangeDepartmentFilter(isSelected ? 'ALL' : dept.name)}
                className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                    {dept.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    {dept.code}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-base font-bold font-mono text-slate-900 dark:text-white">
                    {dept.present}
                    <span className="text-xs font-normal text-slate-500"> / {dept.roster}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {dept.leave}L · {dept.otHours.toFixed(1)}h OT
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${isSelected ? 'bg-blue-600' : 'bg-emerald-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Dashboard Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Personnel Directory & Lifecycle</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select rows for bulk actions, or click a name for portfolio & leave manager
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Filter roster..."
                className="h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-40"
              />
              {canModerate && (
                <button
                  type="button"
                  onClick={onOpenAddEmployee}
                  className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add / Import</span>
                </button>
              )}
            </div>
          </div>

          <div className="px-5 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ['all', `All (${standingCounts.all})`],
                  ['active', `Active (${standingCounts.active})`],
                  ['hold', `On Hold (${standingCounts.hold})`],
                  ['exited', `Resigned / Exited (${standingCounts.exited})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStandingTab(key)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    standingTab === key
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {bulkFeedback && (
              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                {bulkFeedback}
              </span>
            )}
          </div>

          {canModerate && selectedIds.length > 0 && (
            <div className="px-5 py-2.5 border-b border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 flex flex-col gap-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-blue-800 dark:text-blue-200">
                  <CheckSquare className="w-4 h-4" />
                  <span>{selectedIds.length} selected</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds([]);
                      setBulkMode('none');
                    }}
                    className="text-[11px] font-normal underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulk('activate')}
                    className="h-7 px-2.5 rounded border border-emerald-300 bg-white dark:bg-slate-900 text-emerald-700 font-medium cursor-pointer"
                  >
                    Activate / Rejoin
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulk('hold')}
                    className="h-7 px-2.5 rounded border border-amber-300 bg-white dark:bg-slate-900 text-amber-700 font-medium cursor-pointer"
                  >
                    Put on Hold
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setBulkMode((m) => (m === 'resign' ? 'none' : 'resign'))}
                    className="h-7 px-2.5 rounded border border-rose-300 bg-white dark:bg-slate-900 text-rose-700 font-medium cursor-pointer"
                  >
                    Mark Exited
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setBulkMode((m) => (m === 'transfer' ? 'none' : 'transfer'))}
                    className="h-7 px-2.5 rounded border border-slate-300 bg-white dark:bg-slate-900 font-medium cursor-pointer"
                  >
                    Transfer
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => setBulkMode((m) => (m === 'delete' ? 'none' : 'delete'))}
                      className="h-7 px-2.5 rounded bg-rose-600 text-white font-medium cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {bulkMode === 'resign' && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-blue-200/70">
                  <select
                    value={resignType}
                    onChange={(e) => setResignType(e.target.value as 'resign' | 'terminate')}
                    className="h-7 px-2 rounded border border-slate-300 bg-white dark:bg-slate-900"
                  >
                    <option value="resign">Resigned</option>
                    <option value="terminate">Terminated</option>
                  </select>
                  <input
                    type="date"
                    value={resignDate}
                    onChange={(e) => setResignDate(e.target.value)}
                    className="h-7 px-2 rounded border border-slate-300 bg-white dark:bg-slate-900 font-mono"
                  />
                  <select
                    value={resignReason}
                    onChange={(e) => setResignReason(e.target.value)}
                    className="h-7 px-2 rounded border border-slate-300 bg-white dark:bg-slate-900"
                  >
                    {EXIT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      void runBulk(resignType, { date: resignDate, reason: resignReason })
                    }
                    className="h-7 px-3 rounded bg-rose-600 text-white font-medium cursor-pointer"
                  >
                    Apply Exit
                  </button>
                </div>
              )}

              {bulkMode === 'transfer' && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-blue-200/70">
                  <select
                    value={transferDept}
                    onChange={(e) => setTransferDept(e.target.value)}
                    className="h-7 px-2 rounded border border-slate-300 bg-white dark:bg-slate-900"
                  >
                    {departments
                      .filter((d) => d.isActive)
                      .map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                  <select
                    value={transferShift}
                    onChange={(e) =>
                      setTransferShift(e.target.value as 'A' | 'B' | 'C' | 'G' | '')
                    }
                    className="h-7 px-2 rounded border border-slate-300 bg-white dark:bg-slate-900"
                  >
                    <option value="">Keep shift</option>
                    <option value="A">Shift A</option>
                    <option value="B">Shift B</option>
                    <option value="C">Shift C</option>
                    <option value="G">General (G)</option>
                  </select>
                  <button
                    type="button"
                    disabled={bulkBusy || !transferDept.trim()}
                    onClick={() =>
                      void runBulk('transfer', {
                        departmentOrContractor: transferDept.trim().toUpperCase(),
                        shiftDefault: transferShift || undefined,
                      })
                    }
                    className="h-7 px-3 rounded bg-blue-600 text-white font-medium cursor-pointer"
                  >
                    Apply Transfer
                  </button>
                </div>
              )}

              {bulkMode === 'delete' && canDelete && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-rose-200 text-rose-700">
                  <span>Delete {selectedIds.length} employee record(s)?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkMode('none')}
                      className="h-7 px-2.5 rounded border border-slate-300 bg-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void runBulk('delete')}
                      className="h-7 px-3 rounded bg-rose-600 text-white font-medium cursor-pointer"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="overflow-x-auto max-h-[430px]">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  {canModerate && (
                    <th className="px-3 py-2.5 text-center w-8">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible employees"
                      />
                    </th>
                  )}
                  <th className="px-3 py-2.5 text-left font-semibold">ID</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Name</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Group</th>
                  <th className="px-3 py-2.5 text-center font-semibold">
                    {monthShort} {safeDay}
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">Month P / OT</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Standing</th>
                  {canModerate && <th className="px-3 py-2.5 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRoster.map((emp) => {
                  const row = period.cells[emp.id] ?? [];
                  const dayCode = row[dayIdx]?.code ?? '';
                  let pDays = 0;
                  for (const rec of row) {
                    if (getCellShiftDetails(rec).length > 0) pDays += 1;
                  }
                  const otSum = periodOts
                    .filter((o) => o.empId === emp.id && o.status !== 'rejected')
                    .reduce((s, o) => s + o.totalHours, 0);
                  const checked = selectedIds.includes(emp.id);

                  return (
                    <tr
                      key={emp.id}
                      className={
                        checked
                          ? 'bg-blue-50/60 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      {canModerate && (
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(emp.id)}
                            aria-label={`Select ${emp.name}`}
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-mono text-slate-500">{emp.id}</td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenEmployee(emp)}
                          className="inline-flex items-center gap-2 font-semibold text-blue-700 dark:text-blue-400 hover:underline text-left cursor-pointer"
                        >
                          <EmployeeAvatar name={emp.name} photoUrl={emp.photoUrl} size="xs" />
                          <span>{emp.name}</span>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        <div>
                          {emp.category} · {emp.departmentOrContractor}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          DOJ {emp.doj || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold">
                        {dayCode || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {pDays}d · {otSum.toFixed(1)}h
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-medium whitespace-nowrap ${
                            emp.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : emp.status === 'hold'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {emp.status === 'active'
                            ? 'Active'
                            : emp.status === 'hold'
                            ? 'On Hold'
                            : emp.status === 'terminated'
                            ? 'Terminated'
                            : 'Resigned'}
                        </span>
                      </td>
                      {canModerate && (
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {emp.status === 'active' ? (
                              <button
                                type="button"
                                title="Put on Hold"
                                onClick={() => onModerateStatus(emp.id, 'hold')}
                                className="p-1.5 rounded hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-700 cursor-pointer"
                              >
                                <PauseCircle className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                title="Activate"
                                onClick={() => onModerateStatus(emp.id, 'active')}
                                className="p-1.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-700 cursor-pointer"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {emp.status !== 'resigned' && emp.status !== 'terminated' && (
                              <button
                                type="button"
                                title="Record Resignation in Profile"
                                onClick={() => onOpenEmployee(emp)}
                                className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete &&
                              (confirmDeleteId === emp.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteEmployee(emp.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-medium cursor-pointer"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title="Delete Employee"
                                  onClick={() => setConfirmDeleteId(emp.id)}
                                  className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Col: Shift Bars + Pending OT Queue + Audit */}
        <div className="flex flex-col gap-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h3 className="text-sm font-semibold mb-3">
              Shift Coverage ({monthShort} {safeDay})
            </h3>
            <div className="flex flex-col gap-2.5 text-xs tabular-nums">
              {(['A', 'B', 'C', 'G'] as const).map((s) => {
                const count = summary.shiftCounts[s] ?? 0;
                const pct =
                  summary.periodRosterCount > 0
                    ? Math.round((count / summary.periodRosterCount) * 100)
                    : 0;
                const cfg = SHIFT_BAR_STYLE[s];
                return (
                  <div key={s} className="flex items-center gap-3">
                    <span className={`w-14 font-medium ${cfg.text}`}>{cfg.label}</span>
                    <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className={`h-full ${cfg.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-12 text-right font-mono font-semibold">{count}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h3 className="text-sm font-semibold mb-2">
              Pending OT Approvals ({summary.pendingOtList.length})
            </h3>
            {summary.pendingOtList.length === 0 ? (
              <p className="text-xs text-slate-500">All OT entries for {period.label} are reviewed.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                {summary.pendingOtList.map((item) => (
                  <div
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToCell(item.category, item.empId, item.dayIdx)}
                      className="text-left min-w-0 hover:underline cursor-pointer"
                    >
                      <div className="truncate">
                        <span className="font-mono font-semibold">{item.empId}</span> · {item.empName}
                      </div>
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                        {monthShort} {item.dayIdx + 1} · {item.totalHours}h ({item.otShift}) · {item.reason}
                      </div>
                    </button>
                    {canApproveOt ? (
                      <button
                        type="button"
                        onClick={() => void onApproveOt(item.id, 'approved')}
                        className="h-6 px-2 rounded bg-emerald-600 text-white text-[11px] font-medium shrink-0 cursor-pointer"
                      >
                        Approve
                      </button>
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h3 className="text-sm font-semibold mb-2">Recent Synced Activity</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto text-xs">
              {auditLog.slice(0, 6).map((entry) => (
                <div key={entry.id} className="py-1.5 flex items-baseline justify-between gap-2">
                  <div className="truncate">
                    <span className="font-medium">{entry.actor}</span> ·{' '}
                    <span className="text-slate-600 dark:text-slate-300">{entry.detail}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
