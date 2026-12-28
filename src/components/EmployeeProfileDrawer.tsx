import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  ClockPlus,
  Edit3,
  ExternalLink,
  History,
  Layers,
  PauseCircle,
  Phone,
  PlayCircle,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { EXIT_REASONS, maskMobile, MONTH_NAMES } from '../data/seedDecember2026';
import {
  getCellShiftDetails,
  validateAndNormalizeAttendance,
} from '../engines/attendanceParser';
import { formatIsoDate, resolveDayCalendar } from '../engines/calendarEngine';
import { summarizeEmployeeCoffLedger } from '../engines/coffEngine';
import { evaluateMonthlyOt } from '../engines/otEngine';
import { calculateMonthlyWorkingHours } from '../engines/workingHoursEngine';
import type {
  AuditEntry,
  Category,
  CoffLedgerEntry,
  DepartmentRecord,
  EmployeeLeaveRecord,
  EmployeeRow,
  EmployeeStatus,
  LeaveType,
  OtRecord,
  OtShiftOption,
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
import { EmployeeAvatar, resizeImageFileToDataUrl } from './EmployeeAvatar';
import { ExportMenu } from './ExportMenu';

interface EmployeeProfileDrawerProps {
  employee: EmployeeRow;
  period: PeriodData;
  periods: Record<string, PeriodData>;
  departments: DepartmentRecord[];
  auditLog: AuditEntry[];
  operatorRole: UserRole;
  settings: SystemSettings;
  otRecords: OtRecord[];
  allOtRecords?: Record<string, OtRecord[]>;
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  rosters: ShiftRosterEntry[];
  onClose: () => void;
  onUpdateEmployee: (
    empId: string,
    updates: Partial<EmployeeRow> & { effectiveDate?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEmployee: (empId: string) => Promise<{ ok: boolean; error?: string }>;
  onEditDayCell: (empId: string, dayIdx: number, code: string) => void;
  onAddLeave: (payload: {
    empId: string;
    dayIdx: number;
    leaveType: LeaveType;
    duration: 'full' | 'half';
    reason?: string;
    periodKey?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteLeave: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onAddOt: (payload: {
    empId: string;
    dayIdx: number;
    otShift: OtShiftOption;
    hours: number;
    minutes: number;
    startTime?: string;
    endTime?: string;
    reason: string;
    periodKey?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onApproveOt: (
    id: string,
    status: 'approved' | 'rejected' | 'pending'
  ) => Promise<{ ok: boolean; error?: string }>;
  onJumpToGridCell: (category: Category, empId: string, dayIdx: number) => void;
}

const DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function tileTone(code: string, isNonWorking: boolean, hasLeave: boolean): string {
  const details = getCellShiftDetails({ code });
  if (details.length === 0) {
    if (hasLeave) {
      return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-800';
    }
    return isNonWorking
      ? 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-700'
      : 'bg-white dark:bg-slate-900 text-slate-400 border-slate-200 dark:border-slate-800';
  }
  if (details.length > 1) {
    return 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800';
  }
  const s = details[0].shift;
  if (s === 'A') return 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800';
  if (s === 'B') return 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800';
  if (s === 'C') return 'bg-violet-50 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200 border-violet-200 dark:border-violet-800';
  return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800';
}

export function EmployeeProfileDrawer({
  employee,
  period,
  periods,
  departments,
  auditLog,
  operatorRole,
  settings,
  otRecords,
  allOtRecords,
  leaveRecords,
  coffLedger,
  rosters,
  onClose,
  onUpdateEmployee,
  onDeleteEmployee,
  onEditDayCell,
  onAddLeave,
  onDeleteLeave,
  onAddOt,
  onApproveOt,
  onJumpToGridCell,
}: EmployeeProfileDrawerProps) {
  const canModerate = operatorRole !== 'viewer';
  const canDelete = operatorRole === 'admin' || operatorRole === 'hr';
  const canEditCells =
    settings.approvalSettings.attendanceEditRoles.includes(operatorRole) &&
    (!period.locked || operatorRole === 'admin');
  const canApproveOt = settings.approvalSettings.otApproverRoles.includes(operatorRole);

  const rowCells = period.cells[employee.id] ?? [];
  const monthShort = MONTH_NAMES[period.month - 1]?.slice(0, 3) ?? 'Mon';

  const [editingProfile, setEditingProfile] = useState(false);
  const [showExitForm, setShowExitForm] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [cellError, setCellError] = useState('');
  const [formError, setFormError] = useState('');

  // Leave creation form
  const [leaveForm, setLeaveForm] = useState<{
    day: number;
    leaveType: LeaveType;
    duration: 'full' | 'half';
    reason: string;
  }>({
    day: 1,
    leaveType: 'casual',
    duration: 'full',
    reason: '',
  });
  const [leaveBusy, setLeaveBusy] = useState(false);

  // Quick OT form on selected day
  const [otQuickForm, setOtQuickForm] = useState<{
    otShift: OtShiftOption;
    hours: number;
    minutes: number;
    reason: string;
  }>({
    otShift: 'EXTRA',
    hours: 2,
    minutes: 0,
    reason: settings.otReasons[0] ?? 'Production Target',
  });
  const [otBusy, setOtBusy] = useState(false);

  const [exitForm, setExitForm] = useState<{
    status: 'resigned' | 'terminated';
    dor: string;
    exitReason: string;
  }>({
    status: 'resigned',
    dor: new Date().toISOString().slice(0, 10),
    exitReason: EXIT_REASONS[0],
  });

  const [draft, setDraft] = useState({
    name: employee.name,
    category: employee.category,
    departmentOrContractor: employee.departmentOrContractor,
    supervisor: employee.supervisor ?? '',
    shiftDefault: employee.shiftDefault ?? 'A',
    status: employee.status,
    doj: employee.doj ?? '',
    dor: employee.dor ?? '',
    exitReason: employee.exitReason ?? '',
    mobile: employee.mobile ?? '',
    photoUrl: employee.photoUrl ?? '',
    notes: employee.notes ?? '',
  });

  const empPeriodOts = useMemo(
    () => otRecords.filter((o) => o.periodKey === period.periodKey && o.empId === employee.id),
    [employee.id, otRecords, period.periodKey]
  );

  const empPeriodLeaves = useMemo(
    () =>
      leaveRecords
        .filter((l) => l.periodKey === period.periodKey && l.empId === employee.id)
        .sort((a, b) => a.dayIdx - b.dayIdx),
    [employee.id, leaveRecords, period.periodKey]
  );

  const leaveByDayIdx = useMemo(() => {
    const map = new Map<number, EmployeeLeaveRecord>();
    for (const l of empPeriodLeaves) {
      if (l.status !== 'rejected') map.set(l.dayIdx, l);
    }
    return map;
  }, [empPeriodLeaves]);

  const otByDayIdx = useMemo(() => {
    const map = new Map<number, OtRecord[]>();
    for (const o of empPeriodOts) {
      const list = map.get(o.dayIdx) ?? [];
      list.push(o);
      map.set(o.dayIdx, list);
    }
    return map;
  }, [empPeriodOts]);

  const rosterByDayIdx = useMemo(() => {
    const map = new Map<number, ShiftRosterEntry>();
    for (const r of rosters) {
      if (r.periodKey === period.periodKey && r.empId === employee.id) {
        map.set(r.dayIdx, r);
      }
    }
    return map;
  }, [employee.id, period.periodKey, rosters]);

  const workingHoursSummary = useMemo(
    () =>
      calculateMonthlyWorkingHours(
        employee,
        rowCells,
        period.year,
        period.month,
        period.daysInMonth,
        settings,
        period.holidays
      ),
    [employee, period.daysInMonth, period.holidays, period.month, period.year, rowCells, settings]
  );

  const otSummary = useMemo(
    () =>
      evaluateMonthlyOt(
        employee,
        rowCells,
        empPeriodOts,
        period.year,
        period.month,
        period.daysInMonth,
        settings,
        period.holidays
      ),
    [
      empPeriodOts,
      employee,
      period.daysInMonth,
      period.holidays,
      period.month,
      period.year,
      rowCells,
      settings,
    ]
  );

  const coffSummary = useMemo(() => {
    const endDateStr = formatIsoDate(period.year, period.month, period.daysInMonth);
    return summarizeEmployeeCoffLedger(employee.id, coffLedger, settings.coffPolicy, endDateStr);
  }, [coffLedger, employee.id, period.daysInMonth, period.month, period.year, settings.coffPolicy]);

  const metrics = useMemo(() => {
    const remarks: { day: number; code: string; remark: string }[] = [];
    for (let i = 0; i < period.daysInMonth; i++) {
      const rec = rowCells[i];
      if (rec?.remark) {
        remarks.push({ day: i + 1, code: rec.code ?? '', remark: rec.remark });
      }
    }
    const leaveDays = empPeriodLeaves
      .filter((l) => l.status !== 'rejected')
      .reduce((sum, l) => sum + (l.duration === 'half' ? 0.5 : 1), 0);
    const totalMarked = workingHoursSummary.presentDays + leaveDays + workingHoursSummary.unmarkedDays;
    const rate =
      totalMarked > 0 ? Math.round((workingHoursSummary.presentDays / totalMarked) * 100) : 0;
    return {
      present: workingHoursSummary.presentDays,
      leaveDays,
      approvedOt: otSummary.approvedOtHours,
      pendingOt: otSummary.pendingOtHours,
      rate,
      remarks,
    };
  }, [empPeriodLeaves, otSummary.approvedOtHours, otSummary.pendingOtHours, period.daysInMonth, rowCells, workingHoursSummary.presentDays, workingHoursSummary.unmarkedDays]);

  // Multi-Year Attendance Summary across all stored periods
  const yearlySummary = useMemo(() => {
    const byYear: Record<number, { months: number; present: number; leave: number; otHours: number }> = {};
    for (const p of Object.values(periods)) {
      const cells = p.cells[employee.id];
      if (!cells) continue;
      let pCount = 0;
      for (const rec of cells) {
        if (getCellShiftDetails(rec).length > 0) pCount += 1;
      }
      const pLeaves = leaveRecords
        .filter((l) => l.periodKey === p.periodKey && l.empId === employee.id && l.status !== 'rejected')
        .reduce((s, l) => s + (l.duration === 'half' ? 0.5 : 1), 0);

      const pOtList = allOtRecords?.[p.periodKey] ?? (p.periodKey === period.periodKey ? otRecords : []);
      const pOtHrs = pOtList
        .filter((o) => o.empId === employee.id && o.status !== 'rejected')
        .reduce((s, o) => s + o.totalHours, 0);

      if (!byYear[p.year]) {
        byYear[p.year] = { months: 0, present: 0, leave: 0, otHours: 0 };
      }
      if (pCount + pLeaves > 0) {
        byYear[p.year].months += 1;
      }
      byYear[p.year].present += pCount;
      byYear[p.year].leave += pLeaves;
      byYear[p.year].otHours += pOtHrs;
    }
    return Object.entries(byYear)
      .map(([yr, stats]) => ({ year: Number(yr), ...stats }))
      .sort((a, b) => b.year - a.year);
  }, [allOtRecords, employee.id, leaveRecords, otRecords, period.periodKey, periods]);

  const employeeHistory = useMemo(
    () =>
      auditLog.filter(
        (a) => a.target.includes(employee.id) || a.detail.includes(employee.id)
      ),
    [auditLog, employee.id]
  );

  const handlePhotoUpload = async (file?: File) => {
    if (!file) return;
    setFormError('');
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      setDraft((d) => ({ ...d, photoUrl: dataUrl }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to process photo.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const res = await onUpdateEmployee(employee.id, {
      name: draft.name,
      category: draft.category,
      departmentOrContractor: draft.departmentOrContractor,
      supervisor: draft.supervisor || undefined,
      shiftDefault: draft.shiftDefault as EmployeeRow['shiftDefault'],
      status: draft.status,
      doj: draft.doj || undefined,
      dor: draft.dor || undefined,
      exitReason: draft.exitReason || undefined,
      mobile: draft.mobile || undefined,
      photoUrl: draft.photoUrl,
      notes: draft.notes || undefined,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Failed to save changes.');
      return;
    }
    setEditingProfile(false);
  };

  const handleRecordExit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const res = await onUpdateEmployee(employee.id, {
      status: exitForm.status,
      dor: exitForm.dor,
      exitReason: exitForm.exitReason,
      effectiveDate: exitForm.dor,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Failed to record exit.');
      return;
    }
    setShowExitForm(false);
  };

  const handleStatusChange = async (nextStatus: EmployeeStatus) => {
    await onUpdateEmployee(employee.id, {
      status: nextStatus,
      effectiveDate: new Date().toISOString().slice(0, 10),
    });
  };

  const handleDelete = async () => {
    const res = await onDeleteEmployee(employee.id);
    if (res.ok) {
      onClose();
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  const statusTone =
    employee.status === 'active'
      ? 'text-emerald-700 dark:text-emerald-300'
      : employee.status === 'hold'
      ? 'text-amber-700 dark:text-amber-300'
      : 'text-rose-700 dark:text-rose-300';

  const statusLabel =
    employee.status === 'active'
      ? 'Active'
      : employee.status === 'hold'
      ? 'On Hold'
      : employee.status === 'terminated'
      ? 'Terminated'
      : 'Resigned';

  const isExited = employee.status === 'resigned' || employee.status === 'terminated';

  const buildTimesheetRows = () => {
    return Array.from({ length: period.daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const dt = new Date(period.year, period.month - 1, dayNum);
      const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()];
      const cal = resolveDayCalendar(period.year, period.month, dayNum, settings, {
        employee,
        legacyHolidays: period.holidays,
      });
      const rec = rowCells[i];
      const code = rec?.code ?? '';
      const dayOt = (otByDayIdx.get(i) ?? []).reduce((s, o) => s + o.totalHours, 0);
      const dayLv = leaveByDayIdx.get(i);
      return [
        `${String(dayNum).padStart(2, '0')} ${monthShort} ${period.year}`,
        weekday,
        cal.fullDescription,
        code,
        dayLv ? `${dayLv.leaveType} (${dayLv.duration})` : '',
        Number(dayOt.toFixed(2)),
        rec?.remark ?? '',
        rec?.updatedBy ?? '',
      ];
    });
  };

  const buildPortfolioSections = () => [
    {
      title: 'Profile',
      headers: ['Field', 'Value'],
      rows: [
        ['ID', employee.id],
        ['Name', employee.name],
        ['Category', employee.category],
        ['Dept / Contractor', employee.departmentOrContractor],
        ['Supervisor', employee.supervisor ?? ''],
        ['Default Shift', employee.shiftDefault ?? 'A'],
        ['Standing', statusLabel],
        ['Date of Joining', employee.doj ?? ''],
        ['Date of Exit', employee.dor ?? ''],
        ['Exit Reason', employee.exitReason ?? ''],
        ['Mobile', maskMobile(employee.mobile, operatorRole)],
        ['COFF Balance (Days)', coffSummary.balanceDays],
        ['Notes', employee.notes ?? ''],
      ],
    },
    {
      title: `${period.label} Timesheet`,
      headers: ['Date', 'Day', 'Calendar Note', 'Shifts', 'Leave', 'OT Hours', 'Remark', 'Updated By'],
      rows: buildTimesheetRows(),
    },
    {
      title: 'Multi-Year Summary',
      headers: ['Year', 'Months Logged', 'Present Days', 'Leave Days', 'OT Hours'],
      rows: yearlySummary.map((y) => [
        y.year,
        y.months,
        y.present,
        y.leave,
        Number(y.otHours.toFixed(1)),
      ]),
    },
    {
      title: 'Lifecycle History',
      headers: ['Date', 'Event', 'Reason', 'Recorded By'],
      rows: (employee.lifecycleHistory ?? []).map((ev) => [
        ev.date,
        ev.type,
        ev.reason ?? '',
        ev.recordedBy,
      ]),
    },
  ];

  const exportPortfolioExcel = async () => {
    await downloadExcelWorkbook(
      `employee-${employee.id}-portfolio-${period.periodKey}.xlsx`,
      buildPortfolioSections()
    );
  };

  const exportPeriodTimesheetCsv = () => {
    downloadCsv(
      `employee-${employee.id}-timesheet-${period.periodKey}.csv`,
      ['Date', 'Day', 'Calendar Note', 'Shifts', 'Leave', 'OT Hours', 'Remark', 'Updated By'],
      buildTimesheetRows()
    );
  };

  const exportFullPortfolioCsv = () => {
    downloadMultiSectionCsv(`employee-${employee.id}-portfolio.csv`, buildPortfolioSections());
  };

  const exportPortfolioJson = () => {
    downloadJson(`employee-${employee.id}-portfolio.json`, {
      employee: {
        ...employee,
        mobile: maskMobile(employee.mobile, operatorRole),
        photoUrl: undefined,
      },
      activePeriod: period.periodKey,
      workingHoursSummary,
      otSummary,
      coffSummary,
      yearlySummary,
      lifecycleHistory: employee.lifecycleHistory ?? [],
    });
  };

  const selectedDayCalendar =
    selectedDayIdx !== null
      ? resolveDayCalendar(period.year, period.month, selectedDayIdx + 1, settings, {
          employee,
          legacyHolidays: period.holidays,
        })
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex justify-end"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label={`${employee.name} profile and attendance portfolio`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Top Profile Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white px-6 py-5 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <EmployeeAvatar
              name={employee.name}
              photoUrl={editingProfile ? draft.photoUrl : employee.photoUrl}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-blue-200 font-mono">
                <span>{employee.id}</span>
                <span aria-hidden="true">·</span>
                <span>{employee.category}</span>
                <span aria-hidden="true">·</span>
                <span>Shift {employee.shiftDefault ?? 'A'}</span>
              </div>
              <h2 className="text-lg font-semibold truncate mt-0.5">{employee.name}</h2>
              <div className="text-xs text-slate-300 truncate">
                {employee.departmentOrContractor}
                {employee.supervisor ? ` · Supervisor: ${employee.supervisor}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ExportMenu
              variant="subtle"
              options={[
                {
                  id: 'emp-portfolio-xlsx',
                  label: 'Export Employee Portfolio (.xlsx)',
                  description: `4-sheet Excel workbook: Profile, ${period.label}, Yearly & Lifecycle`,
                  onSelect: exportPortfolioExcel,
                },
                {
                  id: 'emp-timesheet-csv',
                  label: `Export ${period.label} Timesheet (CSV)`,
                  description: `All ${period.daysInMonth} days, shifts, leaves & OT`,
                  onSelect: exportPeriodTimesheetCsv,
                },
                {
                  id: 'emp-portfolio-csv',
                  label: 'Export Multi-Year Portfolio (CSV)',
                  description: 'Profile, yearly totals & lifecycle history',
                  onSelect: exportFullPortfolioCsv,
                },
                {
                  id: 'emp-portfolio-json',
                  label: 'Export Employee Data (JSON)',
                  description: 'Structured profile, working hours, OT & COFF summary',
                  onSelect: exportPortfolioJson,
                },
              ]}
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close employee profile"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Moderation & Lifecycle Action Bar */}
        <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Standing:</span>
            <span className={`font-semibold ${statusTone}`}>{statusLabel}</span>
            {employee.dor && (
              <span className="text-slate-500 font-mono">· Exited {employee.dor}</span>
            )}
          </div>

          {canModerate && (
            <div className="flex flex-wrap items-center gap-2">
              {employee.status !== 'active' && (
                <button
                  type="button"
                  onClick={() => void handleStatusChange('active')}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 cursor-pointer"
                >
                  {isExited ? <RotateCcw className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                  <span>{isExited ? 'Rejoin / Rehire' : 'Activate'}</span>
                </button>
              )}
              {employee.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void handleStatusChange('hold')}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 cursor-pointer"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Hold</span>
                </button>
              )}
              {!isExited && (
                <button
                  type="button"
                  onClick={() => setShowExitForm((v) => !v)}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-100 cursor-pointer"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>Record Resignation</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingProfile((v) => !v)}
                className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editingProfile ? 'Cancel' : 'Edit'}</span>
              </button>
              {canDelete && !confirmDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Portfolio Content */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
          {formError && (
            <div className="px-3 py-2 text-xs text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-md">
              {formError}
            </div>
          )}

          {showExitForm && (
            <form
              onSubmit={(e) => void handleRecordExit(e)}
              className="p-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
            >
              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1">Exit Type</label>
                <select
                  value={exitForm.status}
                  onChange={(e) =>
                    setExitForm({ ...exitForm, status: e.target.value as 'resigned' | 'terminated' })
                  }
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="resigned">Resigned</option>
                  <option value="terminated">Terminated</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1">Exit Date *</label>
                <input
                  type="date"
                  required
                  value={exitForm.dor}
                  onChange={(e) => setExitForm({ ...exitForm, dor: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1">Reason *</label>
                <select
                  value={exitForm.exitReason}
                  onChange={(e) => setExitForm({ ...exitForm, exitReason: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {EXIT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExitForm(false)}
                  className="h-8 px-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-3 rounded bg-rose-600 text-white font-medium hover:bg-rose-700 cursor-pointer"
                >
                  Confirm Exit
                </button>
              </div>
            </form>
          )}

          {confirmDelete && (
            <div className="p-4 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-rose-900 dark:text-rose-200">
                  Remove {employee.name} ({employee.id}) permanently?
                </div>
                <div className="text-rose-700 dark:text-rose-300 mt-0.5">
                  This removes their historical attendance across all years. Consider marking Resigned instead.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 px-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="h-8 px-3 rounded bg-rose-600 text-white font-medium hover:bg-rose-700 cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          )}

          {/* Profile Editor Form */}
          {editingProfile ? (
            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
            >
              <div>
                <label className="block text-slate-500 mb-1">Full Name</label>
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Category</label>
                <select
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value as Category })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="STAFF">STAFF</option>
                  <option value="DET">DET</option>
                  <option value="TRAINEE">TRAINEE</option>
                  <option value="CL">CL</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Department / Contractor</label>
                {departments.length > 0 ? (
                  <select
                    required
                    value={draft.departmentOrContractor}
                    onChange={(e) => setDraft({ ...draft, departmentOrContractor: e.target.value })}
                    className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {departments
                      .filter((d) => d.isActive || d.name === draft.departmentOrContractor)
                      .map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name} ({d.type === 'contractor' ? 'Contractor' : 'Dept'})
                        </option>
                      ))}
                    {!departments.some((d) => d.name === draft.departmentOrContractor) && (
                      <option value={draft.departmentOrContractor}>
                        {draft.departmentOrContractor}
                      </option>
                    )}
                  </select>
                ) : (
                  <input
                    required
                    value={draft.departmentOrContractor}
                    onChange={(e) => setDraft({ ...draft, departmentOrContractor: e.target.value })}
                    className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                )}
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Supervisor</label>
                <input
                  value={draft.supervisor}
                  onChange={(e) => setDraft({ ...draft, supervisor: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Default Shift</label>
                <select
                  value={draft.shiftDefault}
                  onChange={(e) =>
                    setDraft({ ...draft, shiftDefault: e.target.value as 'A' | 'B' | 'C' | 'G' })
                  }
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="A">Shift A</option>
                  <option value="B">Shift B</option>
                  <option value="C">Shift C</option>
                  <option value="G">General (G)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Status</label>
                <select
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as EmployeeStatus })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="active">Active</option>
                  <option value="hold">On Hold</option>
                  <option value="resigned">Resigned</option>
                  <option value="terminated">Terminated</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Mobile Number</label>
                <input
                  value={draft.mobile}
                  onChange={(e) => setDraft({ ...draft, mobile: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Date of Joining</label>
                <input
                  type="date"
                  value={draft.doj}
                  onChange={(e) => setDraft({ ...draft, doj: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-slate-500 mb-1">Employee Photo</label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <EmployeeAvatar name={draft.name || employee.name} photoUrl={draft.photoUrl} size="sm" />
                  <label className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => void handlePhotoUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="h-9 px-3 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[#007AFF] text-white font-medium hover:bg-[#0066D6] cursor-pointer"
                >
                  Save Profile
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="text-slate-500 flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  <span>Mobile</span>
                </div>
                <div className="font-mono font-medium mt-0.5">
                  {maskMobile(employee.mobile, operatorRole)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  <span>Joined</span>
                </div>
                <div className="font-mono font-medium mt-0.5">{employee.doj || '—'}</div>
              </div>
              <div>
                <div className="text-slate-500 flex items-center gap-1">
                  <UserCheck className="w-3 h-3" />
                  <span>{monthShort} Rate</span>
                </div>
                <div className="font-mono font-semibold mt-0.5 text-emerald-700 dark:text-emerald-300">
                  {metrics.rate}%
                </div>
              </div>
              <div>
                <div className="text-slate-500 flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3" />
                  <span>{employee.exitReason ? 'Exit Reason' : 'Notes'}</span>
                </div>
                <div className="font-medium mt-0.5 truncate">
                  {employee.exitReason || employee.notes || 'None'}
                </div>
              </div>
            </div>
          )}

          {/* Working Hours, OT & COFF KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
            <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 p-3">
              <div className="text-[11px] text-blue-700 dark:text-blue-300">Present Days</div>
              <div className="text-lg font-semibold font-mono mt-0.5">{metrics.present}</div>
              <div className="text-[10px] text-slate-500">{metrics.leaveDays}d leave</div>
            </div>
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 p-3">
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Net Working</div>
              <div className="text-lg font-semibold font-mono mt-0.5">{workingHoursSummary.netActualWorkingHours}h</div>
              <div className="text-[10px] text-slate-500">vs {workingHoursSummary.scheduledHours}h sched</div>
            </div>
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/40 p-3">
              <div className="text-[11px] text-rose-700 dark:text-rose-300">Shortfall Hrs</div>
              <div className="text-lg font-semibold font-mono mt-0.5">{workingHoursSummary.shortfallHours}h</div>
              <div className="text-[10px] text-slate-500">+{workingHoursSummary.additionalWorkingHours}h extra</div>
            </div>
            <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/70 dark:bg-teal-950/40 p-3">
              <div className="text-[11px] text-teal-700 dark:text-teal-300">Approved OT</div>
              <div className="text-lg font-semibold font-mono mt-0.5">{otSummary.approvedOtHours.toFixed(1)}h</div>
              <div className="text-[10px] text-amber-700 dark:text-amber-300">{otSummary.pendingOtHours.toFixed(1)}h pending</div>
            </div>
            <div className="rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/70 dark:bg-violet-950/40 p-3">
              <div className="text-[11px] text-violet-700 dark:text-violet-300">COFF Balance</div>
              <div className="text-lg font-semibold font-mono mt-0.5">{coffSummary.balanceDays}d</div>
              <div className="text-[10px] text-slate-500">+{coffSummary.earnedDays} / -{coffSummary.utilisedDays}</div>
            </div>
          </div>

          {/* Selected Month Portfolio Matrix */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold">{period.label} Attendance Portfolio</h3>
              <span className="text-xs text-slate-500">Shift codes (A/B/C/G) · Click day to edit or add OT</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center tabular-nums">
              {Array.from({ length: period.daysInMonth }, (_, i) => {
                const day = i + 1;
                const dt = new Date(period.year, period.month - 1, day);
                const cal = resolveDayCalendar(period.year, period.month, day, settings, {
                  employee,
                  legacyHolidays: period.holidays,
                });
                const rec = rowCells[i];
                const code = rec?.code ?? '';
                const hasLeave = leaveByDayIdx.has(i);
                const dayOts = otByDayIdx.get(i) ?? [];
                const planned = rosterByDayIdx.get(i);
                const isSelected = selectedDayIdx === i;

                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      setSelectedDayIdx(i);
                      setQuickCodeInput(code);
                      setCellError('');
                    }}
                    className={`rounded-md border p-1.5 flex flex-col items-center justify-between min-h-[58px] cursor-pointer transition-transform ${tileTone(
                      code,
                      cal.isNonWorkingDay,
                      hasLeave
                    )} ${isSelected ? 'ring-2 ring-[#007AFF]' : ''}`}
                  >
                    <div className="w-full flex items-center justify-between text-[10px] opacity-75">
                      <span className="font-mono">{day}</span>
                      <span>{cal.shortLabel || DAY_SHORT[dt.getDay()]}</span>
                    </div>
                    <div className="font-mono text-xs font-bold truncate max-w-full">
                      {code || (hasLeave ? 'LV' : '—')}
                    </div>
                    <div className="w-full flex items-center justify-between text-[9px] font-mono opacity-80">
                      <span>{planned ? `P:${planned.plannedShift}` : ''}</span>
                      {dayOts.length > 0 && (
                        <span className="text-teal-700 dark:text-teal-300 font-semibold">
                          +{dayOts.reduce((s, o) => s + o.totalHours, 0).toFixed(1)}h
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedDayIdx !== null && (
              <div className="mt-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">
                      {monthShort} {selectedDayIdx + 1}, {period.year}
                    </span>
                    {selectedDayCalendar?.fullDescription && (
                      <span className="text-amber-700 dark:text-amber-300 ml-2">
                        ({selectedDayCalendar.fullDescription})
                      </span>
                    )}
                    {rosterByDayIdx.get(selectedDayIdx) && (
                      <span className="ml-2 font-mono text-[#007AFF]">
                        Planned: Shift {rosterByDayIdx.get(selectedDayIdx)?.plannedShift}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToGridCell(employee.category, employee.id, selectedDayIdx);
                      onClose();
                    }}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open in Grid</span>
                  </button>
                </div>

                {cellError && (
                  <div className="text-rose-600 dark:text-rose-400 font-medium">{cellError}</div>
                )}

                {canEditCells && (
                  <div className="flex flex-wrap items-center gap-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const res = validateAndNormalizeAttendance(quickCodeInput);
                        if (!res.valid) {
                          setCellError(res.error || 'Only shift codes A, B, C, G allowed.');
                          return;
                        }
                        setCellError('');
                        onEditDayCell(employee.id, selectedDayIdx, res.canonicalCode);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={quickCodeInput}
                        onChange={(e) => {
                          setQuickCodeInput(e.target.value.toUpperCase());
                          setCellError('');
                        }}
                        placeholder="A, A:7, B,C"
                        className="w-28 h-8 px-2 font-mono text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="submit"
                        className="h-8 px-2.5 rounded bg-[#007AFF] text-white font-medium cursor-pointer"
                      >
                        Save Shift
                      </button>
                    </form>

                    {/* Quick Add Independent OT */}
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setOtBusy(true);
                        const res = await onAddOt({
                          empId: employee.id,
                          dayIdx: selectedDayIdx,
                          otShift: otQuickForm.otShift,
                          hours: otQuickForm.hours,
                          minutes: otQuickForm.minutes,
                          reason: otQuickForm.reason,
                          periodKey: period.periodKey,
                        });
                        setOtBusy(false);
                        if (!res.ok) setCellError(res.error || 'Failed to add OT.');
                      }}
                      className="flex flex-wrap items-center gap-1.5 ml-auto"
                    >
                      <ClockPlus className="w-3.5 h-3.5 text-teal-600" />
                      <select
                        value={otQuickForm.otShift}
                        onChange={(e) =>
                          setOtQuickForm({ ...otQuickForm, otShift: e.target.value as OtShiftOption })
                        }
                        className="h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      >
                        <option value="EXTRA">Extra</option>
                        <option value="A">Shift A</option>
                        <option value="B">Shift B</option>
                        <option value="C">Shift C</option>
                        <option value="G">Shift G</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={24}
                        value={otQuickForm.hours}
                        onChange={(e) =>
                          setOtQuickForm({ ...otQuickForm, hours: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-14 h-8 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                      <button
                        type="submit"
                        disabled={otBusy}
                        className="h-8 px-2.5 rounded bg-teal-600 text-white font-medium cursor-pointer"
                      >
                        + Log OT
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Employee Leave Management (Separate from Shift Attendance) */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold">
                <CalendarOff className="w-4 h-4 text-rose-600" />
                <span>Individual Leave Records ({empPeriodLeaves.length})</span>
              </div>
              <span className="text-slate-500">Recorded here instead of attendance cells</span>
            </div>

            {canEditCells && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setLeaveBusy(true);
                  const res = await onAddLeave({
                    empId: employee.id,
                    dayIdx: Math.max(0, Math.min(period.daysInMonth - 1, leaveForm.day - 1)),
                    leaveType: leaveForm.leaveType,
                    duration: leaveForm.duration,
                    reason: leaveForm.reason.trim() || undefined,
                    periodKey: period.periodKey,
                  });
                  setLeaveBusy(false);
                  if (!res.ok) setFormError(res.error || 'Failed to record leave.');
                  else setLeaveForm({ ...leaveForm, reason: '' });
                }}
                className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
              >
                <input
                  type="number"
                  min={1}
                  max={period.daysInMonth}
                  value={leaveForm.day}
                  onChange={(e) => setLeaveForm({ ...leaveForm, day: Number(e.target.value) || 1 })}
                  placeholder="Day"
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
                <select
                  value={leaveForm.leaveType}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value as LeaveType })}
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 capitalize"
                >
                  <option value="casual">Casual</option>
                  <option value="annual">Annual</option>
                  <option value="sick">Sick</option>
                  <option value="personal">Personal</option>
                  <option value="unpaid">Unpaid</option>
                </select>
                <select
                  value={leaveForm.duration}
                  onChange={(e) =>
                    setLeaveForm({ ...leaveForm, duration: e.target.value as 'full' | 'half' })
                  }
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="full">Full Day</option>
                  <option value="half">Half Day</option>
                </select>
                <input
                  type="text"
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  placeholder="Reason..."
                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={leaveBusy}
                  className="h-8 px-3 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
                >
                  Add Leave
                </button>
              </form>
            )}

            {empPeriodLeaves.length === 0 ? (
              <div className="text-slate-500">No individual leaves recorded for {period.label}.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {empPeriodLeaves.map((lv) => (
                  <div key={lv.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold">
                        {String(lv.dayIdx + 1).padStart(2, '0')} {monthShort}
                      </span>{' '}
                      · <span className="capitalize font-medium">{lv.leaveType}</span> ({lv.duration})
                      {lv.reason ? ` — ${lv.reason}` : ''}
                    </div>
                    {canEditCells && (
                      <button
                        type="button"
                        onClick={() => void onDeleteLeave(lv.id)}
                        className="text-rose-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* OT Records & COFF Ledger History */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <ClockPlus className="w-3.5 h-3.5 text-teal-600" />
                  <span>OT History ({empPeriodOts.length})</span>
                </span>
                <span className="font-mono text-teal-700 dark:text-teal-300">
                  {otSummary.approvedOtHours.toFixed(1)}h app
                </span>
              </div>
              {empPeriodOts.length === 0 ? (
                <p className="text-slate-500">No overtime records in {period.label}.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {empPeriodOts.map((o) => (
                    <div key={o.id} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold">
                          Day {o.dayIdx + 1} · {o.totalHours}h ({o.otShift})
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{o.reason}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`capitalize font-medium text-[11px] ${
                            o.status === 'approved'
                              ? 'text-emerald-600'
                              : o.status === 'rejected'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {o.status}
                        </span>
                        {canApproveOt && o.status === 'pending' && !period.locked && (
                          <button
                            type="button"
                            onClick={() => void onApproveOt(o.id, 'approved')}
                            className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] cursor-pointer"
                          >
                            OK
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-violet-600" />
                  <span>COFF Ledger</span>
                </span>
                <span className="font-mono text-violet-700 dark:text-violet-300">
                  Bal {coffSummary.balanceDays}d
                </span>
              </div>
              {coffSummary.entries.length === 0 ? (
                <p className="text-slate-500">No COFF credits or utilisations logged.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {coffSummary.entries.map((c) => (
                    <div key={c.id} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{c.reason}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {c.date} · {c.type}
                        </div>
                      </div>
                      <span className="font-mono font-semibold shrink-0">
                        {c.type === 'utilised' || c.type === 'expired' ? '-' : '+'}
                        {Math.abs(c.credits)}d
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Multi-Year Attendance History Summary */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold mb-2">
              <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Multi-Year Attendance History</span>
            </div>
            <table className="w-full tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-1.5 text-left">Year</th>
                  <th className="py-1.5 text-right">Months</th>
                  <th className="py-1.5 text-right">Present</th>
                  <th className="py-1.5 text-right">Leave</th>
                  <th className="py-1.5 text-right">OT Hrs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {yearlySummary.map((yr) => (
                  <tr key={yr.year}>
                    <td className="py-1.5 font-mono font-semibold">{yr.year}</td>
                    <td className="py-1.5 text-right font-mono">{yr.months}</td>
                    <td className="py-1.5 text-right font-mono">{yr.present}</td>
                    <td className="py-1.5 text-right font-mono">{yr.leave}</td>
                    <td className="py-1.5 text-right font-mono font-semibold">{yr.otHours.toFixed(1)}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Lifecycle Timeline & Remarks */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <h4 className="font-semibold mb-2">Employment Lifecycle Timeline</h4>
              {!employee.lifecycleHistory || employee.lifecycleHistory.length === 0 ? (
                <p className="text-slate-500">Joined {employee.doj || '—'}</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-36 overflow-y-auto">
                  {[...employee.lifecycleHistory].reverse().map((ev) => (
                    <div key={ev.id} className="py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold capitalize">{ev.type}</span>
                        <span className="font-mono text-slate-500">{ev.date}</span>
                      </div>
                      {ev.reason && <div className="text-slate-600 dark:text-slate-300">{ev.reason}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <h4 className="font-semibold mb-2">Cell Remarks & Activity</h4>
              {metrics.remarks.length === 0 && employeeHistory.length === 0 ? (
                <p className="text-slate-500">No remarks or edits recorded.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-36 overflow-y-auto">
                  {metrics.remarks.map((r) => (
                    <div key={r.day} className="py-1.5">
                      <span className="font-mono font-semibold">
                        {monthShort} {r.day} ({r.code || '—'}):
                      </span>{' '}
                      <span className="text-slate-600 dark:text-slate-300">{r.remark}</span>
                    </div>
                  ))}
                  {employeeHistory.slice(0, 6).map((h) => (
                    <div key={h.id} className="py-1.5">
                      <div className="font-medium">{h.detail}</div>
                      <div className="text-[11px] text-slate-400">
                        {h.actor} ·{' '}
                        {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
