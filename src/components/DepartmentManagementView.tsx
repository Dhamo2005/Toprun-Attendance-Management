import React, { useMemo, useState } from 'react';
import {
  Archive,
  Building2,
  Check,
  Edit3,
  FolderPlus,
  Layers,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  getLiveDefaultDay,
  isEmployeeInPeriod,
  MONTH_NAMES,
} from '../data/seedDecember2026';
import { getCellShiftDetails } from '../engines/attendanceParser';
import { calculateMonthlyWorkingHours } from '../engines/workingHoursEngine';
import type {
  DepartmentColor,
  DepartmentRecord,
  DepartmentType,
  EmployeeRow,
  OtRecord,
  PeriodData,
  SystemSettings,
} from '../types/attendance';
import {
  downloadCsv,
  downloadExcelWorkbook,
  downloadJson,
} from '../utils/exportUtils';
import { ExportMenu } from './ExportMenu';

interface DepartmentManagementViewProps {
  departments: DepartmentRecord[];
  employees: EmployeeRow[];
  period: PeriodData;
  otRecords: OtRecord[];
  settings: SystemSettings;
  onCreateDepartment: (payload: {
    name: string;
    code?: string;
    type: DepartmentType;
    headName?: string;
    defaultShift?: 'A' | 'B' | 'C' | 'G';
    color?: DepartmentColor;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateDepartment: (
    id: string,
    updates: Partial<DepartmentRecord>
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDepartment: (
    id: string,
    reassignTo?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onInspectDepartmentInDashboard?: (deptName: string) => void;
}

const COLOR_SWATCH: Record<DepartmentColor, { dot: string; bg: string; text: string; border: string }> = {
  blue: {
    dot: 'bg-blue-600',
    bg: 'bg-blue-50 dark:bg-blue-950/50',
    text: 'text-blue-700 dark:text-blue-300',
    border: 'border-blue-200 dark:border-blue-800',
  },
  emerald: {
    dot: 'bg-emerald-600',
    bg: 'bg-emerald-50 dark:bg-emerald-950/50',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-200 dark:border-emerald-800',
  },
  violet: {
    dot: 'bg-violet-600',
    bg: 'bg-violet-50 dark:bg-violet-950/50',
    text: 'text-violet-700 dark:text-violet-300',
    border: 'border-violet-200 dark:border-violet-800',
  },
  amber: {
    dot: 'bg-amber-500',
    bg: 'bg-amber-50 dark:bg-amber-950/50',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-200 dark:border-amber-800',
  },
  rose: {
    dot: 'bg-rose-600',
    bg: 'bg-rose-50 dark:bg-rose-950/50',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-200 dark:border-rose-800',
  },
  teal: {
    dot: 'bg-teal-600',
    bg: 'bg-teal-50 dark:bg-teal-950/50',
    text: 'text-teal-700 dark:text-teal-300',
    border: 'border-teal-200 dark:border-teal-800',
  },
  indigo: {
    dot: 'bg-indigo-600',
    bg: 'bg-indigo-50 dark:bg-indigo-950/50',
    text: 'text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-200 dark:border-indigo-800',
  },
  slate: {
    dot: 'bg-slate-600',
    bg: 'bg-slate-100 dark:bg-slate-800/70',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-300 dark:border-slate-700',
  },
};

const COLOR_OPTIONS: DepartmentColor[] = [
  'blue',
  'emerald',
  'violet',
  'amber',
  'teal',
  'indigo',
  'rose',
  'slate',
];

export function DepartmentManagementView({
  departments,
  employees,
  period,
  otRecords,
  settings,
  onCreateDepartment,
  onUpdateDepartment,
  onDeleteDepartment,
  onInspectDepartmentInDashboard,
}: DepartmentManagementViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | DepartmentType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');

  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createCode, setCreateCode] = useState('');
  const [createType, setCreateType] = useState<DepartmentType>('department');
  const [createHead, setCreateHead] = useState('');
  const [createShift, setCreateShift] = useState<'A' | 'B' | 'C' | 'G'>('G');
  const [createColor, setCreateColor] = useState<DepartmentColor>('blue');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [editingDept, setEditingDept] = useState<DepartmentRecord | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    code: string;
    type: DepartmentType;
    headName: string;
    defaultShift: 'A' | 'B' | 'C' | 'G';
    color: DepartmentColor;
  } | null>(null);

  const [deletingDept, setDeletingDept] = useState<DepartmentRecord | null>(null);
  const [reassignTarget, setReassignTarget] = useState('');

  const focusDay = Math.min(getLiveDefaultDay(period.year, period.month), period.daysInMonth);
  const focusDayIdx = focusDay - 1;
  const monthShort = (MONTH_NAMES[period.month - 1] ?? 'Mon').slice(0, 3);

  const deptMetrics = useMemo(() => {
    const map = new Map<
      string,
      { total: number; active: number; inPeriod: number; presentToday: number; otMonth: number; netHoursMonth: number }
    >();

    for (const d of departments) {
      map.set(d.name.toUpperCase(), {
        total: 0,
        active: 0,
        inPeriod: 0,
        presentToday: 0,
        otMonth: 0,
        netHoursMonth: 0,
      });
    }

    const otByEmp = new Map<string, number>();
    for (const o of otRecords) {
      if (o.periodKey === period.periodKey && o.status !== 'rejected') {
        otByEmp.set(o.empId, (otByEmp.get(o.empId) ?? 0) + o.totalHours);
      }
    }

    for (const emp of employees) {
      const key = emp.departmentOrContractor.toUpperCase();
      const bucket = map.get(key) ?? {
        total: 0,
        active: 0,
        inPeriod: 0,
        presentToday: 0,
        otMonth: 0,
        netHoursMonth: 0,
      };
      bucket.total += 1;
      if (emp.status === 'active') bucket.active += 1;
      if (isEmployeeInPeriod(emp, period.year, period.month)) {
        bucket.inPeriod += 1;
        const row = period.cells[emp.id] ?? [];
        if (getCellShiftDetails(row[focusDayIdx]).length > 0) {
          bucket.presentToday += 1;
        }
        bucket.otMonth += otByEmp.get(emp.id) ?? 0;
        const wh = calculateMonthlyWorkingHours(
          emp,
          row,
          period.year,
          period.month,
          period.daysInMonth,
          settings,
          period.holidays
        );
        bucket.netHoursMonth += wh.netActualWorkingHours;
      }
      map.set(key, bucket);
    }

    return map;
  }, [departments, employees, focusDayIdx, otRecords, period.cells, period.daysInMonth, period.holidays, period.month, period.periodKey, period.year, settings]);

  const kpis = useMemo(() => {
    const activeDepts = departments.filter((d) => d.isActive && d.type === 'department').length;
    const activeContractors = departments.filter((d) => d.isActive && d.type === 'contractor').length;
    const archived = departments.filter((d) => !d.isActive).length;
    const activePersonnel = employees.filter((e) => e.status === 'active').length;
    return {
      totalUnits: departments.length,
      activeDepts,
      activeContractors,
      archived,
      activePersonnel,
    };
  }, [departments, employees]);

  const filteredDepartments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return departments
      .filter((d) => {
        if (typeFilter !== 'all' && d.type !== typeFilter) return false;
        if (statusFilter === 'active' && !d.isActive) return false;
        if (statusFilter === 'archived' && d.isActive) return false;
        if (!q) return true;
        return `${d.name} ${d.code} ${d.headName ?? ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        if (a.type !== b.type) return a.type === 'department' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [departments, search, statusFilter, typeFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    setBusy(true);
    setFeedback(null);
    const res = await onCreateDepartment({
      name: createName.trim().toUpperCase(),
      code: createCode.trim().toUpperCase() || undefined,
      type: createType,
      headName: createHead.trim() || undefined,
      defaultShift: createShift,
      color: createColor,
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Could not create department.' });
      return;
    }
    setFeedback({ kind: 'ok', text: `Created "${createName.trim().toUpperCase()}".` });
    setCreateName('');
    setCreateCode('');
    setCreateHead('');
    setShowCreate(false);
  };

  const startEdit = (dept: DepartmentRecord) => {
    setEditingDept(dept);
    setEditDraft({
      name: dept.name,
      code: dept.code,
      type: dept.type,
      headName: dept.headName ?? '',
      defaultShift: dept.defaultShift ?? 'G',
      color: dept.color ?? 'blue',
    });
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDept || !editDraft) return;
    setBusy(true);
    setFeedback(null);
    const res = await onUpdateDepartment(editingDept.id, {
      name: editDraft.name.trim().toUpperCase(),
      code: editDraft.code.trim().toUpperCase(),
      type: editDraft.type,
      headName: editDraft.headName.trim(),
      defaultShift: editDraft.defaultShift,
      color: editDraft.color,
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to update department.' });
      return;
    }
    setFeedback({ kind: 'ok', text: `Updated "${editDraft.name.trim().toUpperCase()}".` });
    setEditingDept(null);
    setEditDraft(null);
  };

  const openDeletePrompt = (dept: DepartmentRecord) => {
    setDeletingDept(dept);
    const alternative = departments.find(
      (d) => d.id !== dept.id && d.isActive && d.type === dept.type
    ) ?? departments.find((d) => d.id !== dept.id && d.isActive);
    setReassignTarget(alternative?.name ?? '');
    setFeedback(null);
  };

  const confirmDelete = async () => {
    if (!deletingDept) return;
    const assigned = deptMetrics.get(deletingDept.name.toUpperCase())?.total ?? 0;
    setBusy(true);
    setFeedback(null);
    const res = await onDeleteDepartment(
      deletingDept.id,
      assigned > 0 ? reassignTarget : undefined
    );
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Failed to remove department.' });
      return;
    }
    setFeedback({
      kind: 'ok',
      text:
        assigned > 0
          ? `Removed "${deletingDept.name}" and reassigned ${assigned} employee(s) to "${reassignTarget}".`
          : `Removed "${deletingDept.name}".`,
    });
    setDeletingDept(null);
  };

  const buildExportTable = () => {
    const headers = [
      'Code',
      'Department / Contractor',
      'Type',
      'Head / Coordinator',
      'Default Shift',
      'Status',
      'Active Headcount',
      'Total Records',
      `${monthShort} ${focusDay} Present`,
      `${period.label} OT Hours`,
    ];
    const rows = filteredDepartments.map((d) => {
      const m = deptMetrics.get(d.name.toUpperCase()) ?? {
        total: 0,
        active: 0,
        inPeriod: 0,
        presentToday: 0,
        otMonth: 0,
      };
      return [
        d.code,
        d.name,
        d.type === 'contractor' ? 'Contractor' : 'Department',
        d.headName ?? '',
        d.defaultShift ?? 'G',
        d.isActive ? 'Active' : 'Archived',
        m.active,
        m.total,
        m.presentToday,
        Number(m.otMonth.toFixed(1)),
      ];
    });
    return { headers, rows };
  };

  const exportDepartmentsExcel = async () => {
    const { headers, rows } = buildExportTable();
    await downloadExcelWorkbook(`departments-${period.periodKey}.xlsx`, [
      {
        title: 'Departments & Contractors',
        headers,
        rows,
        stickyColumnsCount: 2,
      },
    ]);
  };

  const exportDepartmentsCsv = () => {
    const { headers, rows } = buildExportTable();
    downloadCsv(`departments-${period.periodKey}.csv`, headers, rows);
  };

  const exportDepartmentsJson = () => {
    downloadJson(`departments-${period.periodKey}.json`, {
      period: period.periodKey,
      exportedAt: new Date().toISOString(),
      departments: filteredDepartments.map((d) => ({
        ...d,
        metrics: deptMetrics.get(d.name.toUpperCase()) ?? null,
      })),
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 flex flex-col gap-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-gradient-to-br from-blue-50 to-white dark:from-blue-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-300 font-medium">
            <span>Internal Departments</span>
            <Building2 className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {kpis.activeDepts}
          </div>
          <div className="text-xs text-blue-700/80 dark:text-blue-300/80 mt-1">
            Active organizational units
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            <span>Contractors / Vendors</span>
            <Layers className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {kpis.activeContractors}
          </div>
          <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-1">
            Active CL supply partners
          </div>
        </div>

        <div className="rounded-xl border border-violet-200/80 dark:border-violet-900/70 bg-gradient-to-br from-violet-50 to-white dark:from-violet-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-violet-700 dark:text-violet-300 font-medium">
            <span>Active Workforce</span>
            <Users className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {kpis.activePersonnel}
          </div>
          <div className="text-xs text-violet-700/80 dark:text-violet-300/80 mt-1">
            Assigned across {kpis.totalUnits} unit(s)
          </div>
        </div>

        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/70 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-amber-800 dark:text-amber-300 font-medium">
            <span>Archived Units</span>
            <Archive className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-2 text-slate-900 dark:text-white">
            {kpis.archived}
          </div>
          <div className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-1">
            Preserved for multi-year history
          </div>
        </div>
      </div>

      {/* Header & Controls Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold">Department & Contractor Administration</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Create, rename, assign leads, or archive departments across the organization. Renaming cascades across all linked personnel in real time.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu
              options={[
                {
                  id: 'depts-xlsx',
                  label: 'Export Departments (.xlsx)',
                  description: `${filteredDepartments.length} units with headcount & attendance metrics`,
                  onSelect: exportDepartmentsExcel,
                },
                {
                  id: 'depts-csv',
                  label: 'Export Departments (CSV)',
                  description: 'Flat summary sheet for spreadsheets',
                  onSelect: exportDepartmentsCsv,
                },
                {
                  id: 'depts-json',
                  label: 'Export Departments (JSON)',
                  description: 'Structured configuration & live headcounts',
                  onSelect: exportDepartmentsJson,
                },
              ]}
            />
            <button
              type="button"
              onClick={() => {
                setShowCreate((v) => !v);
                setFeedback(null);
              }}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>{showCreate ? 'Hide Form' : 'New Department'}</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-3 py-2 rounded-lg text-xs border flex items-center justify-between gap-2 ${
              feedback.kind === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Create New Department / Contractor Form */}
        {showCreate && (
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs"
          >
            <div className="lg:col-span-2">
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Department / Contractor Name *
              </label>
              <input
                required
                autoFocus
                value={createName}
                onChange={(e) => setCreateName(e.target.value.toUpperCase())}
                placeholder="e.g. ENGINEERING or APEX LABOUR"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Short Code
              </label>
              <input
                value={createCode}
                onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                placeholder="Auto (e.g. ENG)"
                maxLength={12}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Unit Type
              </label>
              <select
                value={createType}
                onChange={(e) => setCreateType(e.target.value as DepartmentType)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="department">Department (Staff / All)</option>
                <option value="contractor">Contractor (CL Vendor)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Department Head / Lead
              </label>
              <input
                value={createHead}
                onChange={(e) => setCreateHead(e.target.value)}
                placeholder="Optional lead name"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                Default Shift
              </label>
              <select
                value={createShift}
                onChange={(e) => setCreateShift(e.target.value as 'A' | 'B' | 'C' | 'G')}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="G">General (G)</option>
                <option value="A">Shift A</option>
                <option value="B">Shift B</option>
                <option value="C">Shift C</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">Badge Color:</span>
                <div className="flex items-center gap-1.5">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCreateColor(c)}
                      title={c}
                      aria-label={`Color ${c}`}
                      className={`w-5 h-5 rounded-full ${COLOR_SWATCH[c].dot} cursor-pointer flex items-center justify-center ${
                        createColor === c ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : 'opacity-75 hover:opacity-100'
                      }`}
                    >
                      {createColor === c && <Check className="w-3 h-3 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !createName.trim()}
                  className="h-8 px-4 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Creating...' : 'Create Unit'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filter & Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {(
                [
                  ['all', 'All Units'],
                  ['department', 'Departments'],
                  ['contractor', 'Contractors'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTypeFilter(id)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    typeFilter === id
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {(
                [
                  ['all', 'All Standing'],
                  ['active', 'Active'],
                  ['archived', 'Archived'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    statusFilter === id
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search department, code, or head..."
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-60 text-xs"
          />
        </div>
      </div>

      {/* Reassign & Delete Confirmation Card */}
      {deletingDept && (
        <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-rose-900 dark:text-rose-200">
              Delete "{deletingDept.name}" ({deletingDept.code})?
            </div>
            {(deptMetrics.get(deletingDept.name.toUpperCase())?.total ?? 0) > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-rose-800 dark:text-rose-300">
                <span>
                  {deptMetrics.get(deletingDept.name.toUpperCase())?.total} assigned employee(s) will be reassigned to:
                </span>
                <select
                  value={reassignTarget}
                  onChange={(e) => setReassignTarget(e.target.value)}
                  className="h-8 px-2.5 rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 font-medium"
                >
                  {departments
                    .filter((d) => d.id !== deletingDept.id)
                    .map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name} ({d.type === 'contractor' ? 'Contractor' : 'Department'})
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div className="text-rose-700 dark:text-rose-300">
                No employees are currently assigned to this unit.
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDeletingDept(null)}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                busy ||
                ((deptMetrics.get(deletingDept.name.toUpperCase())?.total ?? 0) > 0 && !reassignTarget)
              }
              onClick={() => void confirmDelete()}
              className="h-8 px-3.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Removing...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      {/* Edit Department Inline Card */}
      {editingDept && editDraft && (
        <form
          onSubmit={(e) => void handleSaveEdit(e)}
          className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 flex flex-col gap-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-indigo-900 dark:text-indigo-200">
              Editing "{editingDept.name}"
              {(deptMetrics.get(editingDept.name.toUpperCase())?.total ?? 0) > 0 && (
                <span className="ml-2 font-normal text-slate-600 dark:text-slate-400">
                  (Renaming updates {deptMetrics.get(editingDept.name.toUpperCase())?.total} assigned employee records automatically)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingDept(null);
                setEditDraft(null);
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-slate-500 mb-1">Unit Name *</label>
              <input
                required
                value={editDraft.name}
                onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value.toUpperCase() })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Code *</label>
              <input
                required
                value={editDraft.code}
                onChange={(e) => setEditDraft({ ...editDraft, code: e.target.value.toUpperCase() })}
                maxLength={12}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Type</label>
              <select
                value={editDraft.type}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, type: e.target.value as DepartmentType })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="department">Department</option>
                <option value="contractor">Contractor</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Default Shift</label>
              <select
                value={editDraft.defaultShift}
                onChange={(e) =>
                  setEditDraft({
                    ...editDraft,
                    defaultShift: e.target.value as 'A' | 'B' | 'C' | 'G',
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="G">General (G)</option>
                <option value="A">Shift A</option>
                <option value="B">Shift B</option>
                <option value="C">Shift C</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={editDraft.headName}
                onChange={(e) => setEditDraft({ ...editDraft, headName: e.target.value })}
                placeholder="Department Head / Lead"
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 w-52"
              />
              <div className="flex items-center gap-1.5">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditDraft({ ...editDraft, color: c })}
                    aria-label={`Color ${c}`}
                    className={`w-5 h-5 rounded-full ${COLOR_SWATCH[c].dot} cursor-pointer flex items-center justify-center ${
                      editDraft.color === c
                        ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {editDraft.color === c && <Check className="w-3 h-3 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingDept(null);
                  setEditDraft(null);
                }}
                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-4 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Departments Directory Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Code</th>
                <th className="px-4 py-3 text-left font-semibold">Department / Contractor</th>
                <th className="px-4 py-3 text-left font-semibold">Type</th>
                <th className="px-4 py-3 text-left font-semibold">Head / Coordinator</th>
                <th className="px-4 py-3 text-center font-semibold">Shift</th>
                <th className="px-4 py-3 text-right font-semibold">Active / Total</th>
                <th className="px-4 py-3 text-right font-semibold">
                  {monthShort} {focusDay} Present
                </th>
                <th className="px-4 py-3 text-right font-semibold">Month OT</th>
                <th className="px-4 py-3 text-left font-semibold">Standing</th>
                <th className="px-4 py-3 text-right font-semibold">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDepartments.map((dept) => {
                const m = deptMetrics.get(dept.name.toUpperCase()) ?? {
                  total: 0,
                  active: 0,
                  inPeriod: 0,
                  presentToday: 0,
                  otMonth: 0,
                };
                const tone = COLOR_SWATCH[dept.color ?? 'blue'] ?? COLOR_SWATCH.blue;
                return (
                  <tr
                    key={dept.id}
                    className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      !dept.isActive ? 'opacity-65' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono font-semibold border ${tone.bg} ${tone.text} ${tone.border}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                        {dept.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                      {onInspectDepartmentInDashboard ? (
                        <button
                          type="button"
                          onClick={() => onInspectDepartmentInDashboard(dept.name)}
                          className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline text-left cursor-pointer"
                        >
                          {dept.name}
                        </button>
                      ) : (
                        dept.name
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {dept.type === 'contractor' ? 'Contractor' : 'Department'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {dept.headName || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3 text-center font-mono font-semibold">
                      {dept.defaultShift ?? 'G'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.active}
                      </span>
                      <span className="text-slate-400"> / {m.total}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <span className="font-semibold text-blue-700 dark:text-blue-300">
                        {m.presentToday}
                      </span>
                      <span className="text-slate-400"> / {m.inPeriod}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-700 dark:text-emerald-300">
                      {m.otMonth.toFixed(1)}h
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-medium ${
                          dept.isActive
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {dept.isActive ? 'Active' : 'Archived'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Edit or Rename Department"
                          onClick={() => startEdit(dept)}
                          className="p-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title={dept.isActive ? 'Archive Department' : 'Restore Department'}
                          onClick={() =>
                            void onUpdateDepartment(dept.id, { isActive: !dept.isActive })
                          }
                          className="p-1.5 rounded hover:bg-amber-50 dark:hover:bg-amber-950/60 text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                          {dept.isActive ? (
                            <Archive className="w-3.5 h-3.5" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {departments.length > 1 && (
                          <button
                            type="button"
                            title="Delete Department"
                            onClick={() => openDeletePrompt(dept)}
                            className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredDepartments.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                    No departments or contractors match the selected filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
