import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClockPlus, Copy, CopyCheck, FilterX, MessageSquarePlus, Trash2 } from 'lucide-react';
import { MONTH_NAMES } from '../data/seedDecember2026';
import {
  getCellShiftDetails,
  validateAndNormalizeAttendance,
} from '../engines/attendanceParser';
import { formatIsoDate, resolveDayCalendar } from '../engines/calendarEngine';
import { getCoffBalanceMap } from '../engines/coffEngine';
import { evaluateMonthlyOt, getOtStatusBadgeSummary } from '../engines/otEngine';
import {
  calculateDailyWorkingHours,
  calculateMonthlyWorkingHours,
} from '../engines/workingHoursEngine';
import type {
  BottomMetricKey,
  CalendarDayType,
  CellRecord,
  CoffLedgerEntry,
  DailyShiftDetail,
  EmployeeLeaveRecord,
  EmployeeRow,
  FilterState,
  NavSection,
  OtRecord,
  OtShiftOption,
  PeriodData,
  SavedView,
  ShiftCode,
  ShiftRosterEntry,
  SummaryColumnKey,
  SystemSettings,
  UserRole,
} from '../types/attendance';
import { downloadCsv, downloadExcelWorkbook, downloadJson } from '../utils/exportUtils';
import { ColumnFilterPopover, type ColumnFilterOption } from './ColumnFilterPopover';
import { EmployeeAvatar } from './EmployeeAvatar';
import type { ExportOption } from './ExportMenu';
import { GridActionRibbon } from './GridActionRibbon';
import { CellAttendancePopover } from './grid/CellAttendancePopover';
import { DayInformationPanel } from './grid/DayInformationPanel';
import {
  GridBottomSummaryDrawer,
  type DailyBottomSummaryRow,
} from './grid/GridBottomSummaryDrawer';
import { OtDetailsPopover } from './grid/OtDetailsPopover';
import { TouchShiftSheet } from './TouchShiftSheet';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const LS_KEYS = {
  showRightTotals: 'att-grid-show-right-totals-v1',
  summaryCols: 'att-grid-summary-cols-v1',
  showBottomSummary: 'att-grid-show-bottom-summary-v1',
  bottomMetrics: 'att-grid-bottom-metrics-v1',
  showDayInfo: 'att-grid-show-day-info-v1',
  showOtIcons: 'att-grid-show-ot-icons-v1',
};

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
  }
}

function readJsonPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Ignore storage quota issues
  }
}

interface SummaryColMeta {
  key: SummaryColumnKey;
  shortTitle: string;
  filterTitle: string;
  width: number;
}

const SUMMARY_COL_DEFS: SummaryColMeta[] = [
  { key: 'presentDays', shortTitle: 'P', filterTitle: 'Present Days (P)', width: 52 },
  { key: 'attendanceHours', shortTitle: 'Att h', filterTitle: 'Attendance Hours', width: 62 },
  { key: 'actualWorkingHours', shortTitle: 'Work h', filterTitle: 'Actual Working Hours', width: 64 },
  { key: 'shortfallHours', shortTitle: 'Short h', filterTitle: 'Shortfall Hours', width: 64 },
  { key: 'approvedOtHours', shortTitle: 'App OT', filterTitle: 'Approved OT Hours', width: 64 },
  { key: 'pendingOtHours', shortTitle: 'Pend OT', filterTitle: 'Pending OT Hours', width: 64 },
  { key: 'coffBalance', shortTitle: 'COFF', filterTitle: 'COFF Balance (days)', width: 58 },
];

interface AttendanceGridProps {
  section: NavSection;
  onChangeScope: (next: 'staff' | 'cl' | 'all') => void;
  period: PeriodData;
  employees: EmployeeRow[];
  totalCount: number;
  filters: FilterState;
  onChangeFilters: (next: FilterState) => void;
  contractors: string[];
  supervisors: string[];
  savedViews: SavedView[];
  onApplyView: (view: SavedView) => void;
  onSaveView: (name: string) => void;
  onDeleteView: (id: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  operatorRole: UserRole;
  settings: SystemSettings;
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  rosters: ShiftRosterEntry[];
  flashKeys: Record<string, boolean>;
  conflictKeys: Record<string, string>;
  focusedTarget: { empId: string; dayIdx: number } | null;
  onClearFocusedTarget: () => void;
  onCommitEdits: (
    edits: {
      empId: string;
      dayIdx: number;
      code: string;
      remark?: string;
      periodKey?: string;
    }[]
  ) => void;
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
  onUpdateOt: (
    id: string,
    updates: {
      otShift?: OtShiftOption;
      hours?: number;
      minutes?: number;
      startTime?: string;
      endTime?: string;
      reason?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteOt: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onApproveOt: (
    id: string,
    status: 'approved' | 'rejected' | 'pending'
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenEmployee: (emp: EmployeeRow) => void;
  onOpenCalendarSettings?: () => void;
}

interface UndoBatch {
  items: {
    empId: string;
    dayIdx: number;
    prevCode: string;
    prevRemark?: string;
    nextCode: string;
    nextRemark?: string;
  }[];
}

interface RowMetrics {
  presentDays: number;
  attendanceHours: number;
  actualWorkingHours: number;
  shortfallHours: number;
  approvedOtHours: number;
  pendingOtHours: number;
  coffBalance: number;
}

type ColumnFilterMap = Record<string, Set<string>>;

function getShiftCodeTone(details: DailyShiftDetail[]): string {
  if (details.length === 0) return 'text-slate-900 dark:text-slate-100';
  if (details.length > 1) {
    return 'bg-teal-500/[0.11] dark:bg-teal-500/25 text-teal-900 dark:text-teal-200';
  }
  const s = details[0].shift;
  if (s === 'A') return 'bg-[#007AFF]/[0.09] dark:bg-[#007AFF]/22 text-[#0055B8] dark:text-sky-200';
  if (s === 'B') return 'bg-amber-500/[0.11] dark:bg-amber-500/22 text-amber-900 dark:text-amber-200';
  if (s === 'C') return 'bg-violet-500/[0.10] dark:bg-violet-500/22 text-violet-900 dark:text-violet-200';
  return 'bg-emerald-500/[0.10] dark:bg-emerald-500/22 text-emerald-900 dark:text-emerald-200';
}

function getCalendarColTint(primaryType: CalendarDayType | null, isHeader = false): string {
  if (!primaryType) return '';
  switch (primaryType) {
    case 'weekly_off':
      return isHeader
        ? 'bg-slate-200/60 dark:bg-slate-800/75'
        : 'bg-slate-500/[0.045] dark:bg-slate-400/[0.06]';
    case 'maintenance':
    case 'shutdown':
      return isHeader
        ? 'bg-rose-500/[0.11] dark:bg-rose-950/60'
        : 'bg-rose-500/[0.045] dark:bg-rose-500/[0.07]';
    case 'public_holiday':
    case 'festival_holiday':
    case 'special_holiday':
    case 'factory_leave':
    default:
      return isHeader
        ? 'bg-amber-500/[0.12] dark:bg-amber-950/55'
        : 'bg-amber-500/[0.045] dark:bg-amber-500/[0.07]';
  }
}

function formatSummaryMetricValue(key: SummaryColumnKey, m: RowMetrics): string {
  switch (key) {
    case 'presentDays':
      return String(m.presentDays);
    case 'attendanceHours':
      return m.attendanceHours.toFixed(1);
    case 'actualWorkingHours':
      return m.actualWorkingHours.toFixed(1);
    case 'shortfallHours':
      return m.shortfallHours.toFixed(1);
    case 'approvedOtHours':
      return m.approvedOtHours.toFixed(1);
    case 'pendingOtHours':
      return m.pendingOtHours.toFixed(1);
    case 'coffBalance':
      return m.coffBalance.toFixed(1);
  }
}

interface AttendanceGridRowProps {
  rIdx: number;
  emp: EmployeeRow;
  rowCells: CellRecord[];
  metrics: RowMetrics;
  visibleDays: number[];
  dayCalendarByDay: Map<number, { primaryType: CalendarDayType | null; isNonWorking: boolean }>;
  todayDayNum: number | null;
  highlightedDay: number | null;
  otByCellKey: Map<string, OtRecord[]>;
  leaveByCellKey: Map<string, EmployeeLeaveRecord>;
  periodKey: string;
  showDeptCol: boolean;
  showSupervisorCol: boolean;
  showRightTotals: boolean;
  activeSummaryCols: { def: SummaryColMeta; rightOffset: number }[];
  showOtIndicators: boolean;
  compactRows: boolean;
  canEdit: boolean;
  scrolledLeft: boolean;
  scrolledRight: boolean;
  selStartC: number;
  selEndC: number;
  focusedC: number;
  editingC: number;
  editingDraft: string;
  flashKeys: Record<string, boolean>;
  conflictKeys: Record<string, string>;
  focusedCellRef: React.RefObject<HTMLTableCellElement | null>;
  onSelectRow: (rIdx: number) => void;
  onOpenEmployee: (emp: EmployeeRow) => void;
  onCellPointerDown: (
    rIdx: number,
    cIdx: number,
    shiftKey: boolean,
    button: number,
    pointerType: string
  ) => void;
  onCellMouseEnter: (rIdx: number, cIdx: number) => void;
  onCellClick: (
    rIdx: number,
    cIdx: number,
    cellEl: HTMLTableCellElement,
    shiftKey: boolean
  ) => void;
  onCellDoubleClick: (rIdx: number, cIdx: number) => void;
  onCellContextMenu: (
    rIdx: number,
    cIdx: number,
    x: number,
    y: number,
    inRange: boolean
  ) => void;
  onOpenOtClick: (
    empId: string,
    dayIdx: number,
    cellEl: HTMLTableCellElement
  ) => void;
  onDraftChange: (rIdx: number, cIdx: number, draft: string) => void;
  onInputBlur: (rIdx: number, cIdx: number, draft: string) => void;
  onInputKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    rIdx: number,
    cIdx: number,
    draft: string
  ) => void;
}

const AttendanceGridRow = React.memo(function AttendanceGridRow({
  rIdx,
  emp,
  rowCells,
  metrics,
  visibleDays,
  dayCalendarByDay,
  todayDayNum,
  highlightedDay,
  otByCellKey,
  leaveByCellKey,
  periodKey,
  showDeptCol,
  showSupervisorCol,
  showRightTotals,
  activeSummaryCols,
  showOtIndicators,
  compactRows,
  canEdit,
  scrolledLeft,
  scrolledRight,
  selStartC,
  selEndC,
  focusedC,
  editingC,
  editingDraft,
  flashKeys,
  conflictKeys,
  focusedCellRef,
  onSelectRow,
  onOpenEmployee,
  onCellPointerDown,
  onCellMouseEnter,
  onCellClick,
  onCellDoubleClick,
  onCellContextMenu,
  onOpenOtClick,
  onDraftChange,
  onInputBlur,
  onInputKeyDown,
}: AttendanceGridRowProps) {
  const cellHeightClass = compactRows ? 'h-10 md:h-8' : 'h-10 md:h-9';
  const stickyGlass =
    'bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/90';
  const stickySummaryGlass =
    'bg-slate-50 dark:bg-slate-900 group-hover:bg-slate-100 dark:group-hover:bg-slate-800/90';

  return (
    <tr className="group transition-colors duration-150 ease-out hover:bg-black/[0.025] dark:hover:bg-white/[0.035]">
      {/* Mobile (< md) Frozen Left: Compact Name + ID */}
      <td
        className={`md:hidden w-36 min-w-[144px] max-w-[144px] sticky left-0 z-20 ${stickyGlass} border-b border-r border-black/[0.07] dark:border-white/[0.08] px-2 py-1 overflow-hidden transition-all duration-150 ${
          scrolledLeft
            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.12)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.55)]'
            : ''
        }`}
      >
        <div className="flex flex-col min-w-0 leading-tight">
          <button
            type="button"
            onClick={() => onOpenEmployee(emp)}
            className="text-left text-[12px] font-semibold text-slate-900 dark:text-slate-100 hover:text-[#007AFF] truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded touch-manipulation"
          >
            {emp.name}
          </button>
          <button
            type="button"
            onClick={() => onSelectRow(rIdx)}
            title="Select row"
            className="text-left text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate cursor-pointer mt-0.5 touch-manipulation"
          >
            {emp.id}
            {emp.status !== 'active' ? ` · ${emp.status}` : ''}
          </button>
        </div>
      </td>

      {/* Desktop (md+) Frozen Left: ID */}
      <td
        onClick={() => onSelectRow(rIdx)}
        title="Click to select entire row"
        className={`hidden md:table-cell w-[84px] min-w-[84px] max-w-[84px] sticky left-0 z-20 ${stickyGlass} border-b border-r border-black/[0.07] dark:border-white/[0.08] px-3 py-1.5 font-mono text-[12px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer truncate overflow-hidden transition-colors duration-150`}
      >
        {emp.id}
      </td>

      {/* Desktop (md+) Frozen Left: Name */}
      <td
        className={`hidden md:table-cell w-[212px] min-w-[212px] max-w-[212px] sticky left-[84px] z-20 ${stickyGlass} border-b border-r border-black/[0.07] dark:border-white/[0.08] px-3 py-1.5 whitespace-nowrap overflow-hidden transition-all duration-150 ${
          scrolledLeft
            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.09)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.5)]'
            : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onOpenEmployee(emp)}
            className="inline-flex items-center gap-2 font-medium text-[13px] text-slate-900 dark:text-slate-100 hover:text-[#007AFF] dark:hover:text-sky-400 text-left cursor-pointer min-w-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded"
          >
            <EmployeeAvatar name={emp.name} photoUrl={emp.photoUrl} size="xs" />
            <span className="truncate">{emp.name}</span>
          </button>
          {emp.status !== 'active' && (
            <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 shrink-0">
              {emp.status}
            </span>
          )}
        </div>
      </td>

      {showDeptCol && (
        <td className="min-w-[148px] w-[148px] border-b border-r border-black/[0.07] dark:border-white/[0.08] px-3 py-1.5 text-[12px] text-slate-600 dark:text-slate-400 whitespace-nowrap truncate">
          {emp.departmentOrContractor}
        </td>
      )}

      {showSupervisorCol && (
        <td className="min-w-[130px] w-[130px] border-b border-r border-black/[0.07] dark:border-white/[0.08] px-3 py-1.5 text-[12px] text-slate-600 dark:text-slate-400 whitespace-nowrap truncate">
          {emp.supervisor ?? '—'}
        </td>
      )}

      {visibleDays.map((d, cIdx) => {
        const dayIdx = d - 1;
        const rec = rowCells[dayIdx];
        const val = rec?.code ?? '';
        const details = getCellShiftDetails(rec);
        const inRange = selStartC >= 0 && cIdx >= selStartC && cIdx <= selEndC;
        const isFocused = focusedC === cIdx;
        const isEditing = editingC === cIdx;
        const cellKey = `${periodKey}|${emp.id}|${dayIdx}`;
        const isFlashing = Boolean(flashKeys[cellKey]);
        const conflictMsg = conflictKeys[cellKey];

        const calMeta = dayCalendarByDay.get(d);
        const isToday = todayDayNum === d;
        const isDayHighlighted = highlightedDay === d;
        const cellOts = otByCellKey.get(`${emp.id}:${dayIdx}`) ?? [];
        const leaveRec = leaveByCellKey.get(`${emp.id}:${dayIdx}`);
        const otSummary = getOtStatusBadgeSummary(cellOts);

        const otButtonTone =
          cellOts.length > 0
            ? otSummary.state === 'pending'
              ? 'text-amber-950 dark:text-amber-100 bg-amber-400 dark:bg-amber-500 border border-amber-600 dark:border-amber-400 opacity-100 ring-1 ring-amber-500/50'
              : otSummary.state === 'approved'
              ? 'text-emerald-950 dark:text-emerald-100 bg-emerald-400 dark:bg-emerald-500 border border-emerald-600 dark:border-emerald-400 opacity-100 ring-1 ring-emerald-500/50'
              : 'text-rose-950 dark:text-rose-100 bg-rose-400 dark:bg-rose-500 border border-rose-600 dark:border-rose-400 opacity-100 ring-1 ring-rose-500/50'
            : 'text-slate-500 hover:text-[#007AFF] bg-white dark:bg-slate-800 border border-black/25 dark:border-white/25 opacity-0 group-hover/cell:opacity-90 focus:opacity-100';

        const tooltipParts = [
          val ? `Shifts: ${val}` : leaveRec ? `Leave (${leaveRec.leaveType})` : '',
          cellOts.length > 0 ? otSummary.tooltip : '',
          rec?.remark ? `Note: ${rec.remark}` : '',
          rec?.updatedBy ? `By: ${rec.updatedBy}` : '',
          conflictMsg ? `Conflict: ${conflictMsg}` : '',
        ].filter(Boolean);

        return (
          <td
            key={d}
            ref={isFocused ? focusedCellRef : undefined}
            title={tooltipParts.join(' · ')}
            onPointerDown={(e) =>
              onCellPointerDown(rIdx, cIdx, e.shiftKey, e.button, e.pointerType)
            }
            onMouseEnter={() => onCellMouseEnter(rIdx, cIdx)}
            onClick={(e) => onCellClick(rIdx, cIdx, e.currentTarget, e.shiftKey)}
            onDoubleClick={() => {
              if (canEdit) onCellDoubleClick(rIdx, cIdx);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              onCellContextMenu(rIdx, cIdx, e.clientX, e.clientY, inRange);
            }}
            className={`group/cell min-w-[54px] w-[54px] md:min-w-[64px] md:w-[64px] ${cellHeightClass} touch-manipulation border-b border-r border-black/[0.06] dark:border-white/[0.07] px-1 py-1 text-center font-mono text-[12px] font-semibold tabular-nums cursor-cell relative transition-colors duration-150 scroll-mt-14 scroll-mb-24 scroll-ml-[152px] md:scroll-ml-[304px] md:scroll-mr-[220px] ${
              details.length > 0
                ? getShiftCodeTone(details)
                : getCalendarColTint(calMeta?.primaryType ?? null, false)
            } ${
              inRange ? 'shadow-[inset_0_0_0_9999px_rgba(0,122,255,0.14)]' : ''
            } ${
              isDayHighlighted ? 'bg-[#007AFF]/[0.09] dark:bg-[#007AFF]/20' : ''
            } ${isToday ? 'border-x border-x-[#007AFF]/25' : ''} ${
              isEditing || isFocused
                ? 'z-[5] ring-2 ring-inset ring-[#007AFF]'
                : 'z-0'
            } ${
              isFlashing ? 'ring-2 ring-inset ring-emerald-500 bg-emerald-500/15' : ''
            } ${conflictMsg ? 'ring-2 ring-inset ring-amber-500' : ''}`}
          >
            {/* Note triangle in top-right corner (Excel style) */}
            {rec?.remark && (
              <span
                aria-label="Has note"
                title={`Note: ${rec.remark}`}
                className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-rose-500 border-l-[6px] border-l-transparent pointer-events-none z-10"
              />
            )}

            {/* OT Indicator & Button on top-left border corner (Excel drag handle style) */}
            {showOtIndicators && (cellOts.length > 0 || isFocused) && (
              <button
                type="button"
                tabIndex={-1}
                title={otSummary.tooltip || `OT for ${emp.name} day ${d}`}
                aria-label={`OT entry for ${emp.name} day ${d}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  const td = e.currentTarget.closest('td');
                  if (td) onOpenOtClick(emp.id, dayIdx, td);
                }}
                className={`absolute -top-1 -left-1 z-20 w-3.5 h-3.5 md:w-3.5 md:h-3.5 rounded-[2px] shadow-xs inline-flex items-center justify-center transition-all cursor-pointer touch-manipulation ${otButtonTone}`}
              >
                <ClockPlus className="w-2.5 h-2.5" />
              </button>
            )}

            {isEditing ? (
              <input
                autoFocus
                value={editingDraft}
                onChange={(e) => onDraftChange(rIdx, cIdx, e.target.value.toUpperCase())}
                onBlur={() => onInputBlur(rIdx, cIdx, editingDraft)}
                onKeyDown={(e) => onInputKeyDown(e, rIdx, cIdx, editingDraft)}
                onClick={(e) => e.stopPropagation()}
                className="w-full h-full text-center font-mono text-[12px] font-semibold bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none rounded-xs"
              />
            ) : (
              <div className="flex items-center justify-center min-w-0 h-full w-full">
                <span className="truncate leading-none">
                  {val || (leaveRec ? (
                    <span className="text-[10px] font-normal text-rose-500/75 dark:text-rose-300/75">
                      lv
                    </span>
                  ) : '')}
                </span>
              </div>
            )}
          </td>
        );
      })}

      {/* Collapsible Right-Side Summary Columns */}
      {showRightTotals &&
        activeSummaryCols.map(({ def, rightOffset }, idx) => (
          <td
            key={def.key}
            style={
              {
                '--col-right': `${rightOffset}px`,
                width: def.width,
                minWidth: def.width,
                maxWidth: def.width,
              } as React.CSSProperties
            }
            className={`md:sticky md:[right:var(--col-right)] md:z-20 ${stickySummaryGlass} border-b ${
              idx === 0 ? 'border-l' : ''
            } border-r border-black/[0.07] dark:border-white/[0.08] px-2 py-1.5 text-right font-mono text-[12px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 overflow-hidden transition-all duration-150 ${
              idx === 0 && scrolledRight
                ? 'md:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.09)] md:dark:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.5)]'
                : ''
            }`}
          >
            {formatSummaryMetricValue(def.key, metrics)}
          </td>
        ))}
    </tr>
  );
});

interface HeaderFilterTriggerProps {
  colId: string;
  colTitle: string;
  isFiltered: boolean;
  isOpen: boolean;
  onToggle: (colId: string, colTitle: string, anchorRect: DOMRect) => void;
}

function HeaderFilterTrigger({
  colId,
  colTitle,
  isFiltered,
  isOpen,
  onToggle,
}: HeaderFilterTriggerProps) {
  return (
    <button
      type="button"
      aria-label={`Filter ${colTitle}`}
      aria-expanded={isOpen}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        onToggle(colId, colTitle, rect);
      }}
      className={`relative p-1 rounded-md transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer shrink-0 touch-manipulation ${
        isFiltered || isOpen
          ? 'text-[#007AFF] bg-[#007AFF]/12 opacity-100'
          : 'text-slate-400 dark:text-slate-500 opacity-65 md:opacity-45 group-hover/th:opacity-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-slate-800 dark:hover:text-slate-100'
      }`}
    >
      <svg className="w-3 h-3 md:w-3.5 md:h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 6h18M7 12h10M10 18h4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {isFiltered && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#007AFF] ring-1 ring-white dark:ring-slate-900"
        />
      )}
    </button>
  );
}

export function AttendanceGrid({
  section,
  onChangeScope,
  period,
  employees,
  totalCount,
  filters,
  onChangeFilters,
  contractors,
  supervisors,
  savedViews,
  onApplyView,
  onSaveView,
  onDeleteView,
  searchInputRef,
  operatorRole,
  settings,
  otRecords,
  leaveRecords,
  coffLedger,
  flashKeys,
  conflictKeys,
  focusedTarget,
  onClearFocusedTarget,
  onCommitEdits,
  onAddOt,
  onUpdateOt,
  onDeleteOt,
  onApproveOt,
  onOpenEmployee,
  onOpenCalendarSettings,
}: AttendanceGridProps) {
  const {
    cells,
    holidays,
    locked: periodLocked,
    daysInMonth,
    year: periodYear,
    month: periodMonth,
    periodKey,
  } = period;
  const monthIdx = periodMonth - 1;
  const monthShort = MONTH_NAMES[monthIdx]?.slice(0, 3) ?? 'Mon';

  const canEdit =
    (settings.approvalSettings.attendanceEditRoles ?? ['admin', 'hr', 'supervisor']).includes(
      operatorRole
    ) && (!periodLocked || operatorRole === 'admin');

  const canApproveOt = (
    settings.approvalSettings.otApproverRoles ?? ['admin', 'hr', 'supervisor']
  ).includes(operatorRole);

  // Persistent Grid View Toggles
  const [showRightTotals, setShowRightTotals] = useState<boolean>(() =>
    readBoolPref(LS_KEYS.showRightTotals, true)
  );
  const [visibleSummaryColumns, setVisibleSummaryColumns] = useState<SummaryColumnKey[]>(() =>
    readJsonPref<SummaryColumnKey[]>(LS_KEYS.summaryCols, settings.defaultSummaryColumns)
  );
  const [showBottomSummary, setShowBottomSummary] = useState<boolean>(() =>
    readBoolPref(LS_KEYS.showBottomSummary, false)
  );
  const [visibleBottomMetrics, setVisibleBottomMetrics] = useState<BottomMetricKey[]>(() =>
    readJsonPref<BottomMetricKey[]>(LS_KEYS.bottomMetrics, settings.defaultBottomMetrics)
  );
  const [showDayInfoPanel, setShowDayInfoPanel] = useState<boolean>(() =>
    readBoolPref(LS_KEYS.showDayInfo, true)
  );
  const [showOtIndicators, setShowOtIndicators] = useState<boolean>(() =>
    readBoolPref(LS_KEYS.showOtIcons, true)
  );

  useEffect(() => writePref(LS_KEYS.showRightTotals, String(showRightTotals)), [showRightTotals]);
  useEffect(() => writePref(LS_KEYS.summaryCols, visibleSummaryColumns), [visibleSummaryColumns]);
  useEffect(
    () => writePref(LS_KEYS.showBottomSummary, String(showBottomSummary)),
    [showBottomSummary]
  );
  useEffect(() => writePref(LS_KEYS.bottomMetrics, visibleBottomMetrics), [visibleBottomMetrics]);
  useEffect(() => writePref(LS_KEYS.showDayInfo, String(showDayInfoPanel)), [showDayInfoPanel]);
  useEffect(() => writePref(LS_KEYS.showOtIcons, String(showOtIndicators)), [showOtIndicators]);

  const activeSummaryCols = useMemo(() => {
    const chosen = SUMMARY_COL_DEFS.filter((d) => visibleSummaryColumns.includes(d.key));
    const list = chosen.length > 0 ? chosen : [SUMMARY_COL_DEFS[0]];
    let rightAcc = 0;
    const withOffsets: { def: SummaryColMeta; rightOffset: number }[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      withOffsets.unshift({ def: list[i], rightOffset: rightAcc });
      rightAcc += list[i].width;
    }
    return withOffsets;
  }, [visibleSummaryColumns]);

  // Day calendar resolution across month
  const dayCalendarByDay = useMemo(() => {
    const map = new Map<
      number,
      {
        primaryType: CalendarDayType | null;
        isNonWorking: boolean;
        shortLabel: string;
        fullDescription: string;
      }
    >();
    for (let d = 1; d <= daysInMonth; d++) {
      const info = resolveDayCalendar(periodYear, periodMonth, d, settings, {
        departmentFilter: filters.contractor,
        legacyHolidays: holidays,
      });
      map.set(d, {
        primaryType: info.primaryType,
        isNonWorking: info.isNonWorkingDay,
        shortLabel: info.shortLabel,
        fullDescription: info.fullDescription,
      });
    }
    return map;
  }, [daysInMonth, filters.contractor, holidays, periodMonth, periodYear, settings]);

  const todayDayNum = useMemo(() => {
    const now = new Date();
    return now.getFullYear() === periodYear && now.getMonth() + 1 === periodMonth
      ? now.getDate()
      : null;
  }, [periodMonth, periodYear]);

  const visibleDays = useMemo(() => {
    const all = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    switch (filters.dayWindow) {
      case 'w1':
        return all.filter((d) => d >= 1 && d <= 7);
      case 'w2':
        return all.filter((d) => d >= 8 && d <= 14);
      case 'w3':
        return all.filter((d) => d >= 15 && d <= 21);
      case 'w4':
        return all.filter((d) => d >= 22);
      case 'offdays':
        return all.filter((d) => Boolean(dayCalendarByDay.get(d)?.isNonWorking));
      default:
        return all;
    }
  }, [dayCalendarByDay, daysInMonth, filters.dayWindow]);

  const [isFullScreen, setIsFullScreen] = useState(false);
  const [highlightedDay, setHighlightedDay] = useState<number | null>(null);
  const [columnFilters, setColumnFilters] = useState<ColumnFilterMap>({});
  const [activeColFilterPopover, setActiveColFilterPopover] = useState<{
    colId: string;
    colTitle: string;
    anchorRect: DOMRect;
  } | null>(null);
  const [cellPopover, setCellPopover] = useState<{
    empId: string;
    dayIdx: number;
    anchorRect: DOMRect;
  } | null>(null);
  const [otPopover, setOtPopover] = useState<{
    empId: string;
    dayIdx: number;
    anchorRect: DOMRect;
  } | null>(null);
  const [touchSheetCell, setTouchSheetCell] = useState<{ r: number; c: number } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const dayHeaderRefs = useRef<Record<number, HTMLTableCellElement | null>>({});
  const rafScrollRef = useRef<number | null>(null);
  const [scrollEdge, setScrollEdge] = useState({ top: false, left: false, right: false });

  const updateScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setScrollEdge((prev) =>
      prev.top === top && prev.left === left && prev.right === right
        ? prev
        : { top, left, right }
    );
  }, []);

  const handleGridScroll = useCallback(() => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      updateScrollEdges();
    });
  }, [updateScrollEdges]);

  useEffect(() => {
    updateScrollEdges();
    window.addEventListener('resize', updateScrollEdges);
    return () => {
      window.removeEventListener('resize', updateScrollEdges);
      if (rafScrollRef.current !== null) window.cancelAnimationFrame(rafScrollRef.current);
    };
  }, [
    updateScrollEdges,
    visibleDays.length,
    filters.showDeptCol,
    filters.showSupervisorCol,
    showRightTotals,
    activeSummaryCols.length,
    showDayInfoPanel,
    showBottomSummary,
    isFullScreen,
  ]);

  // Indexed OT & Leave lookups for active period
  const otByEmp = useMemo(() => {
    const map = new Map<string, OtRecord[]>();
    for (const r of otRecords) {
      if (r.periodKey !== periodKey) continue;
      const list = map.get(r.empId) ?? [];
      list.push(r);
      map.set(r.empId, list);
    }
    return map;
  }, [otRecords, periodKey]);

  const otByCellKey = useMemo(() => {
    const map = new Map<string, OtRecord[]>();
    for (const r of otRecords) {
      if (r.periodKey !== periodKey) continue;
      const k = `${r.empId}:${r.dayIdx}`;
      const list = map.get(k) ?? [];
      list.push(r);
      map.set(k, list);
    }
    return map;
  }, [otRecords, periodKey]);

  const leaveByCellKey = useMemo(() => {
    const map = new Map<string, EmployeeLeaveRecord>();
    for (const l of leaveRecords) {
      if (l.periodKey !== periodKey || l.status === 'rejected') continue;
      map.set(`${l.empId}:${l.dayIdx}`, l);
    }
    return map;
  }, [leaveRecords, periodKey]);

  const coffBalanceMap = useMemo(
    () =>
      getCoffBalanceMap(
        employees,
        settings,
        coffLedger,
        formatIsoDate(periodYear, periodMonth, daysInMonth)
      ),
    [coffLedger, daysInMonth, employees, periodMonth, periodYear, settings]
  );

  const metricsByEmpId = useMemo(() => {
    const map = new Map<string, RowMetrics>();
    for (const emp of employees) {
      const row = cells[emp.id] ?? [];
      const wh = calculateMonthlyWorkingHours(
        emp,
        row,
        periodYear,
        periodMonth,
        daysInMonth,
        settings,
        holidays
      );
      const empOts = otByEmp.get(emp.id) ?? [];
      const ot = evaluateMonthlyOt(
        emp,
        row,
        empOts,
        periodYear,
        periodMonth,
        daysInMonth,
        settings,
        holidays
      );
      const coff = coffBalanceMap.get(emp.id);

      map.set(emp.id, {
        presentDays: wh.presentDays,
        attendanceHours: wh.grossAttendanceHours,
        actualWorkingHours: wh.netActualWorkingHours,
        shortfallHours: wh.shortfallHours,
        approvedOtHours: ot.approvedOtHours,
        pendingOtHours: ot.pendingOtHours,
        coffBalance: coff?.balanceDays ?? 0,
      });
    }
    return map;
  }, [
    cells,
    coffBalanceMap,
    daysInMonth,
    employees,
    holidays,
    otByEmp,
    periodMonth,
    periodYear,
    settings,
  ]);

  const getColValue = useCallback(
    (emp: EmployeeRow, colId: string, rowCells: CellRecord[], m: RowMetrics): string => {
      if (colId === 'id') return emp.id;
      if (colId === 'name') return emp.name;
      if (colId === 'dept') return emp.departmentOrContractor ?? '';
      if (colId === 'supervisor') return emp.supervisor ?? '';
      if (colId.startsWith('sum:')) {
        const key = colId.slice(4) as SummaryColumnKey;
        return formatSummaryMetricValue(key, m);
      }
      if (colId.startsWith('day:')) {
        const dayNum = Number(colId.slice(4));
        return rowCells[dayNum - 1]?.code ?? '';
      }
      return '';
    },
    []
  );

  const activeColumnFilterEntries = useMemo(
    () => Object.entries(columnFilters),
    [columnFilters]
  );

  const gridEmployees = useMemo(() => {
    if (activeColumnFilterEntries.length === 0) return employees;
    return employees.filter((emp) => {
      const rowCells = cells[emp.id] ?? [];
      const m = metricsByEmpId.get(emp.id) ?? {
        presentDays: 0,
        attendanceHours: 0,
        actualWorkingHours: 0,
        shortfallHours: 0,
        approvedOtHours: 0,
        pendingOtHours: 0,
        coffBalance: 0,
      };
      for (const [colId, allowedSet] of activeColumnFilterEntries) {
        if (!allowedSet.has(getColValue(emp, colId, rowCells, m))) return false;
      }
      return true;
    });
  }, [activeColumnFilterEntries, cells, employees, getColValue, metricsByEmpId]);

  const popoverOptions: ColumnFilterOption[] = useMemo(() => {
    if (!activeColFilterPopover) return [];
    const { colId } = activeColFilterPopover;
    const otherFilters = activeColumnFilterEntries.filter(([k]) => k !== colId);
    const counts = new Map<string, number>();

    for (const emp of employees) {
      const rowCells = cells[emp.id] ?? [];
      const m = metricsByEmpId.get(emp.id) ?? {
        presentDays: 0,
        attendanceHours: 0,
        actualWorkingHours: 0,
        shortfallHours: 0,
        approvedOtHours: 0,
        pendingOtHours: 0,
        coffBalance: 0,
      };
      let passes = true;
      for (const [otherColId, allowedSet] of otherFilters) {
        if (!allowedSet.has(getColValue(emp, otherColId, rowCells, m))) {
          passes = false;
          break;
        }
      }
      if (!passes) continue;
      const val = getColValue(emp, colId, rowCells, m);
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }

    const existing = columnFilters[colId];
    if (existing) {
      for (const val of existing) {
        if (!counts.has(val)) counts.set(val, 0);
      }
    }

    const isNumericCol = colId.startsWith('sum:');
    const list: ColumnFilterOption[] = Array.from(counts.entries()).map(([value, count]) => ({
      value,
      label: value === '' ? '(Unmarked)' : value,
      count,
    }));

    list.sort((a, b) => {
      if (a.value === '' && b.value !== '') return 1;
      if (b.value === '' && a.value !== '') return -1;
      if (isNumericCol) return Number(a.value) - Number(b.value);
      return a.label.localeCompare(b.label, undefined, { numeric: true });
    });
    return list;
  }, [
    activeColFilterPopover,
    activeColumnFilterEntries,
    cells,
    columnFilters,
    employees,
    getColValue,
    metricsByEmpId,
  ]);

  const handleToggleColumnFilter = useCallback(
    (colId: string, colTitle: string, anchorRect: DOMRect) => {
      setActiveColFilterPopover((prev) =>
        prev?.colId === colId ? null : { colId, colTitle, anchorRect }
      );
    },
    []
  );

  const handleApplyColumnFilter = useCallback(
    (colId: string, next: Set<string> | null) => {
      setColumnFilters((prev) => {
        const copy = { ...prev };
        if (next === null) delete copy[colId];
        else copy[colId] = next;
        return copy;
      });
    },
    []
  );

  const handleClearColumnFilter = useCallback((colId: string) => {
    setColumnFilters((prev) => {
      if (!(colId in prev)) return prev;
      const copy = { ...prev };
      delete copy[colId];
      return copy;
    });
  }, []);

  const handleClearAllColumnFilters = useCallback(() => {
    setColumnFilters({});
    setActiveColFilterPopover(null);
  }, []);

  const [hasSelection, setHasSelection] = useState(false);
  const [anchor, setAnchor] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [focus, setFocus] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [editing, setEditing] = useState<{ r: number; c: number; draft: string } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoBatch[]>([]);
  const [redoStack, setRedoStack] = useState<UndoBatch[]>([]);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [quickFillCode, setQuickFillCode] = useState<string>('A');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [remarkModal, setRemarkModal] = useState<{
    empId: string;
    dayIdx: number;
    text: string;
  } | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const focusedCellRef = useRef<HTMLTableCellElement | null>(null);
  const dragMovedRef = useRef(false);

  const jumpToDayColumn = useCallback((dayNum: number) => {
    const el = dayHeaderRefs.current[dayNum];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    setHighlightedDay(dayNum);
    setTimeout(() => {
      setHighlightedDay((prev) => (prev === dayNum ? null : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    if (!isFullScreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (remarkModal) return setRemarkModal(null);
      if (otPopover) return setOtPopover(null);
      if (cellPopover) return setCellPopover(null);
      if (touchSheetCell) return setTouchSheetCell(null);
      if (activeColFilterPopover) return setActiveColFilterPopover(null);
      if (contextMenu) return setContextMenu(null);
      if (editing) return;
      e.preventDefault();
      setIsFullScreen(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onEscape);
    };
  }, [
    activeColFilterPopover,
    cellPopover,
    contextMenu,
    editing,
    isFullScreen,
    otPopover,
    remarkModal,
    touchSheetCell,
  ]);

  useEffect(() => {
    if (hasSelection) {
      focusedCellRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [focus.r, focus.c, hasSelection]);

  useEffect(() => {
    if (!focusedTarget) return;
    let rIdx = gridEmployees.findIndex((e) => e.id === focusedTarget.empId);
    if (rIdx < 0 && activeColumnFilterEntries.length > 0) {
      const baseIdx = employees.findIndex((e) => e.id === focusedTarget.empId);
      if (baseIdx >= 0) {
        setColumnFilters({});
        rIdx = baseIdx;
      }
    }
    const cIdx = visibleDays.findIndex((d) => d - 1 === focusedTarget.dayIdx);
    if (rIdx >= 0 && cIdx >= 0) {
      setAnchor({ r: rIdx, c: cIdx });
      setFocus({ r: rIdx, c: cIdx });
      setHasSelection(true);
      jumpToDayColumn(focusedTarget.dayIdx + 1);
      gridRef.current?.focus();
    }
    onClearFocusedTarget();
  }, [
    activeColumnFilterEntries.length,
    employees,
    focusedTarget,
    gridEmployees,
    jumpToDayColumn,
    onClearFocusedTarget,
    visibleDays,
  ]);

  useEffect(() => {
    const up = () => setIsDragging(false);
    window.addEventListener('mouseup', up);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('mouseup', up);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3800);
  }, []);

  const selectionRange = useMemo(() => {
    if (!hasSelection || gridEmployees.length === 0 || visibleDays.length === 0) {
      return { r0: -1, r1: -1, c0: -1, c1: -1 };
    }
    const maxR = Math.max(0, gridEmployees.length - 1);
    const maxC = Math.max(0, visibleDays.length - 1);
    return {
      r0: Math.min(maxR, Math.min(anchor.r, focus.r)),
      r1: Math.min(maxR, Math.max(anchor.r, focus.r)),
      c0: Math.min(maxC, Math.min(anchor.c, focus.c)),
      c1: Math.min(maxC, Math.max(anchor.c, focus.c)),
    };
  }, [anchor, focus, gridEmployees.length, hasSelection, visibleDays.length]);

  const applyWithUndo = useCallback(
    (rawEdits: { empId: string; dayIdx: number; code: string; remark?: string }[]) => {
      if (!canEdit) {
        showToast(
          periodLocked
            ? 'Month is locked. Only Admin can edit.'
            : 'Your role has read-only access for attendance cells.'
        );
        return;
      }
      const batchItems: UndoBatch['items'] = [];
      const finalEdits: {
        empId: string;
        dayIdx: number;
        code: string;
        remark?: string;
      }[] = [];

      for (const e of rawEdits) {
        const cur = cells[e.empId]?.[e.dayIdx];
        const prevCode = cur?.code ?? '';
        const prevRemark = cur?.remark;
        const nextRemark = e.remark !== undefined ? e.remark : prevRemark;
        if (prevCode !== e.code || prevRemark !== nextRemark) {
          batchItems.push({
            empId: e.empId,
            dayIdx: e.dayIdx,
            prevCode,
            prevRemark,
            nextCode: e.code,
            nextRemark,
          });
          finalEdits.push(e);
        }
      }

      if (finalEdits.length === 0) return;
      setUndoStack((prev) => [...prev.slice(-49), { items: batchItems }]);
      setRedoStack([]);
      onCommitEdits(finalEdits);
    },
    [canEdit, cells, onCommitEdits, periodLocked, showToast]
  );

  const handleUndo = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last || !canEdit) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, last]);
    onCommitEdits(
      last.items.map((i) => ({
        empId: i.empId,
        dayIdx: i.dayIdx,
        code: i.prevCode,
        remark: i.prevRemark ?? '',
      }))
    );
  }, [canEdit, onCommitEdits, undoStack]);

  const handleRedo = useCallback(() => {
    const last = redoStack[redoStack.length - 1];
    if (!last || !canEdit) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, last]);
    onCommitEdits(
      last.items.map((i) => ({
        empId: i.empId,
        dayIdx: i.dayIdx,
        code: i.nextCode,
        remark: i.nextRemark ?? '',
      }))
    );
  }, [canEdit, onCommitEdits, redoStack]);

  const commitCellValue = useCallback(
    (rIdx: number, cIdx: number, raw: string) => {
      const emp = gridEmployees[rIdx];
      const dayNum = visibleDays[cIdx];
      if (!emp || !dayNum) return false;
      const res = validateAndNormalizeAttendance(raw);
      if (!res.valid) {
        showToast(res.error || `"${raw.trim()}" is invalid. Only shifts A, B, C, G are allowed.`);
        return false;
      }
      applyWithUndo([{ empId: emp.id, dayIdx: dayNum - 1, code: res.canonicalCode }]);
      return true;
    },
    [applyWithUndo, gridEmployees, showToast, visibleDays]
  );

  const fillSelectionWith = useCallback(
    (rawCode: string) => {
      if (!hasSelection || selectionRange.r0 < 0) return;
      const res = validateAndNormalizeAttendance(rawCode);
      if (!res.valid) {
        showToast(res.error || 'Only shift codes A, B, C, G are allowed.');
        return;
      }
      const edits: { empId: string; dayIdx: number; code: string }[] = [];
      for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
        const emp = gridEmployees[r];
        if (!emp) continue;
        for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
          const dayNum = visibleDays[c];
          if (!dayNum) continue;
          edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: res.canonicalCode });
        }
      }
      applyWithUndo(edits);
    },
    [applyWithUndo, gridEmployees, hasSelection, selectionRange, showToast, visibleDays]
  );

  const copyPreviousDayIntoSelection = useCallback(() => {
    if (!hasSelection || selectionRange.r0 < 0) return;
    const edits: { empId: string; dayIdx: number; code: string }[] = [];
    for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
      const emp = gridEmployees[r];
      if (!emp) continue;
      for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
        const dayNum = visibleDays[c];
        if (!dayNum || dayNum <= 1) continue;
        const prevCode = cells[emp.id]?.[dayNum - 2]?.code ?? '';
        edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: prevCode });
      }
    }
    applyWithUndo(edits);
  }, [applyWithUndo, cells, gridEmployees, hasSelection, selectionRange, visibleDays]);

  const copyPreviousWeekIntoSelection = useCallback(() => {
    if (!hasSelection || selectionRange.r0 < 0) return;
    const edits: { empId: string; dayIdx: number; code: string }[] = [];
    for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
      const emp = gridEmployees[r];
      if (!emp) continue;
      for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
        const dayNum = visibleDays[c];
        if (!dayNum || dayNum <= 7) continue;
        const prevCode = cells[emp.id]?.[dayNum - 8]?.code ?? '';
        edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: prevCode });
      }
    }
    if (edits.length === 0) {
      showToast('Select day 8 or later to copy from the same day of the previous week.');
      return;
    }
    applyWithUndo(edits);
  }, [applyWithUndo, cells, gridEmployees, hasSelection, selectionRange, showToast, visibleDays]);

  const handleCopy = useCallback(
    (e: React.ClipboardEvent) => {
      if (editing || !hasSelection || selectionRange.r0 < 0) return;
      e.preventDefault();
      const rowsText: string[] = [];
      for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
        const emp = gridEmployees[r];
        if (!emp) continue;
        const cols: string[] = [];
        for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
          const dayNum = visibleDays[c];
          cols.push(dayNum ? cells[emp.id]?.[dayNum - 1]?.code ?? '' : '');
        }
        rowsText.push(cols.join('\t'));
      }
      e.clipboardData.setData('text/plain', rowsText.join('\n'));
    },
    [cells, editing, gridEmployees, hasSelection, selectionRange, visibleDays]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (editing || !hasSelection || selectionRange.r0 < 0) return;
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      const lines = text
        .replace(/\r/g, '')
        .replace(/\n$/, '')
        .split('\n')
        .map((l) => l.split('\t'));
      const edits: { empId: string; dayIdx: number; code: string }[] = [];
      let badCount = 0;

      lines.forEach((cols, rOffset) => {
        const emp = gridEmployees[selectionRange.r0 + rOffset];
        if (!emp) return;
        cols.forEach((rawVal, cOffset) => {
          const dayNum = visibleDays[selectionRange.c0 + cOffset];
          if (!dayNum) return;
          const res = validateAndNormalizeAttendance(rawVal);
          if (!res.valid) {
            badCount += 1;
            return;
          }
          edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: res.canonicalCode });
        });
      });

      applyWithUndo(edits);
      if (badCount > 0) {
        showToast(
          `${badCount} pasted cell(s) skipped. Only shift codes A, B, C, G (e.g. A, B,C, A:7,B:4) are accepted.`
        );
      }
    },
    [applyWithUndo, editing, gridEmployees, hasSelection, selectionRange, showToast, visibleDays]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      editing ||
      remarkModal ||
      activeColFilterPopover ||
      touchSheetCell ||
      cellPopover ||
      otPopover
    ) {
      return;
    }
    const maxR = gridEmployees.length - 1;
    const maxC = visibleDays.length - 1;
    if (maxR < 0 || maxC < 0) return;

    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (k === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (k === 'a') {
        e.preventDefault();
        setHasSelection(true);
        setAnchor({ r: 0, c: 0 });
        setFocus({ r: maxR, c: maxC });
      } else if (k === 'd' && hasSelection) {
        e.preventDefault();
        const edits: { empId: string; dayIdx: number; code: string }[] = [];
        for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
          const dayNum = visibleDays[c];
          const topEmp = gridEmployees[selectionRange.r0];
          if (!dayNum || !topEmp) continue;
          const topCode = cells[topEmp.id]?.[dayNum - 1]?.code ?? '';
          for (let r = selectionRange.r0 + 1; r <= selectionRange.r1; r++) {
            const emp = gridEmployees[r];
            if (emp) edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: topCode });
          }
        }
        applyWithUndo(edits);
      } else if (k === 'r' && hasSelection) {
        e.preventDefault();
        const edits: { empId: string; dayIdx: number; code: string }[] = [];
        for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
          const emp = gridEmployees[r];
          const leftDay = visibleDays[selectionRange.c0];
          if (!emp || !leftDay) continue;
          const leftCode = cells[emp.id]?.[leftDay - 1]?.code ?? '';
          for (let c = selectionRange.c0 + 1; c <= selectionRange.c1; c++) {
            const dayNum = visibleDays[c];
            if (dayNum) edits.push({ empId: emp.id, dayIdx: dayNum - 1, code: leftCode });
          }
        }
        applyWithUndo(edits);
      }
      return;
    }

    const move = (dr: number, dc: number, extend: boolean) => {
      if (!hasSelection) {
        const init = { r: 0, c: 0 };
        setHasSelection(true);
        setAnchor(init);
        setFocus(init);
        return;
      }
      const next = {
        r: Math.max(0, Math.min(maxR, focus.r + dr)),
        c: Math.max(0, Math.min(maxC, focus.c + dc)),
      };
      setFocus(next);
      if (!extend) setAnchor(next);
    };

    const ext = e.shiftKey;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1, 0, ext);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1, 0, ext);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      move(0, -1, ext);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      move(0, 1, ext);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      move(0, ext ? -1 : 1, false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hasSelection && canEdit) {
        const emp = gridEmployees[focus.r];
        const dayNum = visibleDays[focus.c];
        if (emp && dayNum) {
          const rec = cells[emp.id]?.[dayNum - 1];
          setEditing({ r: focus.r, c: focus.c, draft: rec?.code ?? '' });
          return;
        }
      }
      move(ext ? -1 : 1, 0, false);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHasSelection(true);
      const next = { r: focus.r, c: 0 };
      setFocus(next);
      if (!ext) setAnchor(next);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHasSelection(true);
      const next = { r: focus.r, c: maxC };
      setFocus(next);
      if (!ext) setAnchor(next);
    } else if (e.key === 'Escape' && hasSelection && !isFullScreen) {
      setHasSelection(false);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && hasSelection) {
      e.preventDefault();
      fillSelectionWith('');
    } else if (e.key === 'F2' && hasSelection) {
      e.preventDefault();
      const emp = gridEmployees[focus.r];
      const dayNum = visibleDays[focus.c];
      if (!emp || !dayNum) return;
      if (e.shiftKey) {
        setRemarkModal({
          empId: emp.id,
          dayIdx: dayNum - 1,
          text: cells[emp.id]?.[dayNum - 1]?.remark ?? '',
        });
      } else if (canEdit) {
        const rec = cells[emp.id]?.[dayNum - 1];
        setEditing({ r: focus.r, c: focus.c, draft: rec?.code ?? '' });
      }
    } else if (
      e.key.length === 1 &&
      /[a-zA-Z0-9:,\+\/]/.test(e.key) &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      e.preventDefault();
      if (canEdit) {
        const target = hasSelection ? focus : { r: 0, c: 0 };
        setHasSelection(true);
        setAnchor(target);
        setFocus(target);
        setEditing({ r: target.r, c: target.c, draft: e.key.toUpperCase() });
      }
    }
  };

  // Selection Stats
  const selectionStats = useMemo(() => {
    if (!hasSelection || selectionRange.r0 < 0 || gridEmployees.length === 0 || visibleDays.length === 0) {
      return { cellCount: 0, presentCount: 0, otSum: 0 };
    }
    let cellCount = 0;
    let presentCount = 0;
    let otSum = 0;
    for (let r = selectionRange.r0; r <= selectionRange.r1; r++) {
      const emp = gridEmployees[r];
      if (!emp) continue;
      for (let c = selectionRange.c0; c <= selectionRange.c1; c++) {
        const dayNum = visibleDays[c];
        if (!dayNum) continue;
        cellCount += 1;
        const rec = cells[emp.id]?.[dayNum - 1];
        if (getCellShiftDetails(rec).length > 0) presentCount += 1;
        const ots = otByCellKey.get(`${emp.id}:${dayNum - 1}`) ?? [];
        for (const o of ots) {
          if (o.status !== 'rejected') otSum += o.totalHours || 0;
        }
      }
    }
    return { cellCount, presentCount, otSum };
  }, [cells, gridEmployees, hasSelection, otByCellKey, selectionRange, visibleDays]);

  // Daily Present Counts (for sticky footer) + Daily Shift Summary (for collapsible Bottom Drawer)
  const { dailyPresentCounts, dailyBottomSummaries, filteredSummaryTotals } = useMemo(() => {
    const presentCounts = new Map<number, number>();
    const bottomMap = new Map<number, DailyBottomSummaryRow>();

    for (const d of visibleDays) {
      let present = 0;
      let shiftA = 0;
      let shiftB = 0;
      let shiftC = 0;
      let shiftG = 0;
      let additionalHours = 0;

      for (const emp of gridEmployees) {
        const rec = cells[emp.id]?.[d - 1];
        const details = getCellShiftDetails(rec);
        if (details.length > 0) {
          present += 1;
          for (const sd of details) {
            if (sd.shift === 'A') shiftA += 1;
            else if (sd.shift === 'B') shiftB += 1;
            else if (sd.shift === 'C') shiftC += 1;
            else if (sd.shift === 'G') shiftG += 1;
          }
          const dailyWh = calculateDailyWorkingHours(
            emp,
            rec,
            periodYear,
            periodMonth,
            d,
            settings,
            holidays
          );
          additionalHours += dailyWh.additionalWorkingHours;
        }
      }

      presentCounts.set(d, present);
      bottomMap.set(d, {
        day: d,
        shiftA,
        shiftB,
        shiftC,
        shiftG,
        totalWorkforce: present,
        additionalHours: Number(additionalHours.toFixed(1)),
      });
    }

    const totals: RowMetrics = {
      presentDays: 0,
      attendanceHours: 0,
      actualWorkingHours: 0,
      shortfallHours: 0,
      approvedOtHours: 0,
      pendingOtHours: 0,
      coffBalance: 0,
    };
    for (const emp of gridEmployees) {
      const m = metricsByEmpId.get(emp.id);
      if (m) {
        totals.presentDays += m.presentDays;
        totals.attendanceHours += m.attendanceHours;
        totals.actualWorkingHours += m.actualWorkingHours;
        totals.shortfallHours += m.shortfallHours;
        totals.approvedOtHours += m.approvedOtHours;
        totals.pendingOtHours += m.pendingOtHours;
        totals.coffBalance += m.coffBalance;
      }
    }

    return {
      dailyPresentCounts: presentCounts,
      dailyBottomSummaries: bottomMap,
      filteredSummaryTotals: totals,
    };
  }, [
    cells,
    gridEmployees,
    holidays,
    metricsByEmpId,
    periodMonth,
    periodYear,
    settings,
    visibleDays,
  ]);

  const handleSelectFullRow = useCallback(
    (rIdx: number) => {
      setHasSelection(true);
      setAnchor({ r: rIdx, c: 0 });
      setFocus({ r: rIdx, c: Math.max(0, visibleDays.length - 1) });
    },
    [visibleDays.length]
  );

  const handleCellPointerDown = useCallback(
    (
      rIdx: number,
      cIdx: number,
      shiftKey: boolean,
      button: number,
      pointerType: string
    ) => {
      if (button !== 0 && pointerType === 'mouse') return;
      setContextMenu(null);
      setEditing(null);
      setHasSelection(true);
      dragMovedRef.current = false;

      const isTouch = pointerType === 'touch' || pointerType === 'pen';
      if (isTouch) {
        setAnchor({ r: rIdx, c: cIdx });
        setFocus({ r: rIdx, c: cIdx });
        setTouchSheetCell({ r: rIdx, c: cIdx });
        return;
      }

      if (shiftKey) {
        setFocus({ r: rIdx, c: cIdx });
      } else {
        setAnchor({ r: rIdx, c: cIdx });
        setFocus({ r: rIdx, c: cIdx });
        setIsDragging(true);
      }
    },
    []
  );

  const isDraggingRef = useRef(isDragging);
  isDraggingRef.current = isDragging;

  const handleCellMouseEnter = useCallback((rIdx: number, cIdx: number) => {
    if (isDraggingRef.current) {
      dragMovedRef.current = true;
      setFocus({ r: rIdx, c: cIdx });
    }
  }, []);

  const handleCellClick = useCallback(
    (rIdx: number, cIdx: number, _cellEl: HTMLTableCellElement, shiftKey: boolean) => {
      if (shiftKey || dragMovedRef.current) return;
      setOtPopover(null);
      setCellPopover(null);
    },
    []
  );

  const handleCellDoubleClick = useCallback(
    (rIdx: number, cIdx: number) => {
      if (!canEdit) return;
      const emp = gridEmployees[rIdx];
      const dayNum = visibleDays[cIdx];
      if (!emp || !dayNum) return;
      setCellPopover(null);
      setOtPopover(null);
      setHasSelection(true);
      setAnchor({ r: rIdx, c: cIdx });
      setFocus({ r: rIdx, c: cIdx });
      const rec = cells[emp.id]?.[dayNum - 1];
      setEditing({ r: rIdx, c: cIdx, draft: rec?.code ?? '' });
    },
    [canEdit, cells, gridEmployees, visibleDays]
  );

  const handleOpenOtClick = useCallback(
    (empId: string, dayIdx: number, cellEl: HTMLTableCellElement) => {
      setCellPopover(null);
      setContextMenu(null);
      setEditing(null);
      setOtPopover({
        empId,
        dayIdx,
        anchorRect: cellEl.getBoundingClientRect(),
      });
    },
    []
  );

  const handleCellContextMenu = useCallback(
    (rIdx: number, cIdx: number, x: number, y: number, inRange: boolean) => {
      setHasSelection(true);
      setCellPopover(null);
      if (!inRange) {
        setAnchor({ r: rIdx, c: cIdx });
        setFocus({ r: rIdx, c: cIdx });
      }
      setContextMenu({ x, y });
    },
    []
  );

  const handleDraftChange = useCallback((rIdx: number, cIdx: number, draft: string) => {
    setEditing({ r: rIdx, c: cIdx, draft });
  }, []);

  const handleInputBlur = useCallback(
    (rIdx: number, cIdx: number, draft: string) => {
      commitCellValue(rIdx, cIdx, draft);
      setEditing(null);
    },
    [commitCellValue]
  );

  const handleInputKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement>,
      rIdx: number,
      cIdx: number,
      draft: string
    ) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        if (commitCellValue(rIdx, cIdx, draft)) {
          setEditing(null);
          const nextR = Math.min(gridEmployees.length - 1, rIdx + 1);
          setAnchor({ r: nextR, c: cIdx });
          setFocus({ r: nextR, c: cIdx });
          gridRef.current?.focus();
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (commitCellValue(rIdx, cIdx, draft)) {
          setEditing(null);
          const nextC = Math.max(
            0,
            Math.min(visibleDays.length - 1, cIdx + (e.shiftKey ? -1 : 1))
          );
          setAnchor({ r: rIdx, c: nextC });
          setFocus({ r: rIdx, c: nextC });
          gridRef.current?.focus();
        }
      } else if (e.key === 'Escape') {
        setEditing(null);
        gridRef.current?.focus();
      }
    },
    [commitCellValue, gridEmployees.length, visibleDays.length]
  );

  // Normalized Excel / CSV / JSON Exports
  const buildGridTable = (allMonthDays: boolean, includeRemarks: boolean) => {
    const targetDays = allMonthDays
      ? Array.from({ length: daysInMonth }, (_, i) => i + 1)
      : visibleDays;

    const headers = [
      'Period',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Standing',
      ...targetDays.map((d) => `${String(d).padStart(2, '0')} ${monthShort}`),
      'Present Days',
      'Attendance Hrs',
      'Actual Work Hrs',
      'Shortfall Hrs',
      'Approved OT Hrs',
      'Pending OT Hrs',
      'COFF Balance (Days)',
      ...(includeRemarks ? ['Remarks'] : []),
    ];

    const rows = gridEmployees.map((emp) => {
      const row = cells[emp.id] ?? [];
      const m = metricsByEmpId.get(emp.id) ?? {
        presentDays: 0,
        attendanceHours: 0,
        actualWorkingHours: 0,
        shortfallHours: 0,
        approvedOtHours: 0,
        pendingOtHours: 0,
        coffBalance: 0,
      };
      const remarkNotes: string[] = [];

      const dayCodes = targetDays.map((d) => {
        const rec = row[d - 1];
        if (includeRemarks && rec?.remark) {
          remarkNotes.push(`${monthShort} ${d}: ${rec.remark}`);
        }
        return rec?.code ?? '';
      });

      return [
        periodKey,
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        emp.supervisor ?? '',
        emp.status,
        ...dayCodes,
        m.presentDays,
        Number(m.attendanceHours.toFixed(1)),
        Number(m.actualWorkingHours.toFixed(1)),
        Number(m.shortfallHours.toFixed(1)),
        Number(m.approvedOtHours.toFixed(1)),
        Number(m.pendingOtHours.toFixed(1)),
        Number(m.coffBalance.toFixed(2)),
        ...(includeRemarks ? [remarkNotes.join(' | ')] : []),
      ];
    });

    return { headers, rows };
  };

  const exportGridExcel = async (allMonthDays: boolean, includeRemarks: boolean) => {
    const { headers, rows } = buildGridTable(allMonthDays, includeRemarks);
    const periodOts = otRecords.filter((o) => o.periodKey === periodKey);
    const suffix = allMonthDays ? 'full-month' : 'visible-view';
    await downloadExcelWorkbook(`attendance-grid-${periodKey}-${suffix}.xlsx`, [
      {
        title: `${period.label} Shifts`,
        headers,
        rows,
        stickyColumnsCount: 3,
      },
      {
        title: 'OT Records',
        headers: ['Date', 'Emp ID', 'Name', 'OT Shift', 'Hours', 'Minutes', 'Total Hrs', 'Reason', 'Status'],
        rows:
          periodOts.length > 0
            ? periodOts.map((o) => [
                `${String(o.dayIdx + 1).padStart(2, '0')} ${monthShort} ${periodYear}`,
                o.empId,
                employees.find((e) => e.id === o.empId)?.name ?? o.empId,
                o.otShift,
                o.hours,
                o.minutes,
                o.totalHours,
                o.reason,
                o.status,
              ])
            : [['—', 'No OT records for this period', '', '', '', '', '', '', '']],
      },
    ]);
  };

  const exportGridCsv = (allMonthDays: boolean, includeRemarks: boolean) => {
    const { headers, rows } = buildGridTable(allMonthDays, includeRemarks);
    const suffix = allMonthDays ? 'full-month' : 'visible-view';
    downloadCsv(`attendance-grid-${periodKey}-${suffix}.csv`, headers, rows);
  };

  const exportGridJson = () => {
    downloadJson(`attendance-grid-${periodKey}.json`, {
      periodKey,
      label: period.label,
      locked: periodLocked,
      employeesCount: gridEmployees.length,
      otRecords: otRecords.filter((o) => o.periodKey === periodKey),
      employees: gridEmployees.map((emp) => ({
        ...emp,
        metrics: metricsByEmpId.get(emp.id),
        days: (cells[emp.id] ?? []).slice(0, daysInMonth).map((rec, i) => ({
          day: i + 1,
          code: rec?.code ?? '',
          shifts: rec?.shifts,
          remark: rec?.remark ?? undefined,
        })),
      })),
    });
  };

  const exportOptions: ExportOption[] = [
    {
      id: 'grid-full-xlsx',
      label: 'Export Full Month + OT Sheet (.xlsx)',
      description: `${gridEmployees.length} rows × ${daysInMonth} days + dedicated OT sheet`,
      onSelect: () => exportGridExcel(true, true),
    },
    {
      id: 'grid-visible-xlsx',
      label: 'Export Current View (.xlsx)',
      description: `${gridEmployees.length} rows × ${visibleDays.length} visible days`,
      onSelect: () => exportGridExcel(false, false),
    },
    {
      id: 'grid-visible-csv',
      label: 'Export Current View (CSV)',
      description: `${gridEmployees.length} rows × ${visibleDays.length} visible days + working hrs`,
      onSelect: () => exportGridCsv(false, false),
    },
    {
      id: 'grid-full-csv',
      label: 'Export Full Month + Remarks (CSV)',
      description: `${gridEmployees.length} rows × all ${daysInMonth} days with cell notes`,
      onSelect: () => exportGridCsv(true, true),
    },
    {
      id: 'grid-json',
      label: 'Export Grid & OT Data (JSON)',
      description: 'Normalized shifts, working hrs & independent OT records',
      onSelect: exportGridJson,
    },
  ];

  const focusedEmp = hasSelection ? gridEmployees[focus.r] : undefined;
  const focusedDayNum = hasSelection ? visibleDays[focus.c] : undefined;
  const focusedRecord =
    focusedEmp && focusedDayNum ? cells[focusedEmp.id]?.[focusedDayNum - 1] : undefined;

  const touchEmp = touchSheetCell ? gridEmployees[touchSheetCell.r] : undefined;
  const touchDayNum = touchSheetCell ? visibleDays[touchSheetCell.c] : undefined;
  const touchRecord =
    touchEmp && touchDayNum ? cells[touchEmp.id]?.[touchDayNum - 1] : undefined;

  const popoverEmp = cellPopover
    ? gridEmployees.find((e) => e.id === cellPopover.empId) ??
      employees.find((e) => e.id === cellPopover.empId)
    : undefined;
  const otPopoverEmp = otPopover
    ? gridEmployees.find((e) => e.id === otPopover.empId) ??
      employees.find((e) => e.id === otPopover.empId)
    : undefined;

  const totalColSpan =
    3 +
    (filters.showDeptCol ? 1 : 0) +
    (filters.showSupervisorCol ? 1 : 0) +
    visibleDays.length +
    (showRightTotals ? activeSummaryCols.length : 0);

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 h-[100dvh] m-0 rounded-none bg-white/95 dark:bg-slate-950/95 backdrop-blur-2xl flex flex-col antialiased tracking-tight'
          : 'flex flex-col flex-1 min-h-0 antialiased tracking-tight'
      }
    >
      {/* Unified Excel-Style Action & Filter Ribbon */}
      <GridActionRibbon
        section={section}
        onChangeScope={onChangeScope}
        daysInMonth={daysInMonth}
        monthShort={monthShort}
        filters={filters}
        onChangeFilters={onChangeFilters}
        contractors={contractors}
        supervisors={supervisors}
        savedViews={savedViews}
        onApplyView={onApplyView}
        onSaveView={onSaveView}
        onDeleteView={onDeleteView}
        searchInputRef={searchInputRef}
        filteredCount={gridEmployees.length}
        totalCount={totalCount}
        canEdit={canEdit}
        periodLocked={periodLocked}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCopyPreviousDay={copyPreviousDayIntoSelection}
        onCopyPreviousWeek={copyPreviousWeekIntoSelection}
        selectedCount={selectionStats.cellCount}
        quickFillCode={quickFillCode}
        onChangeQuickFillCode={setQuickFillCode}
        onFillSelected={(code) => fillSelectionWith(code)}
        onClearSelectedCells={() => fillSelectionWith('')}
        onClearSelectionBox={() => setHasSelection(false)}
        activeColumnFilterCount={activeColumnFilterEntries.length}
        onClearAllColumnFilters={handleClearAllColumnFilters}
        exportOptions={exportOptions}
        isFullScreen={isFullScreen}
        onToggleFullScreen={() => setIsFullScreen((fs) => !fs)}
        showRightTotals={showRightTotals}
        onToggleRightTotals={() => setShowRightTotals((v) => !v)}
        visibleSummaryColumns={visibleSummaryColumns}
        onChangeSummaryColumns={setVisibleSummaryColumns}
        showBottomSummary={showBottomSummary}
        onToggleBottomSummary={() => setShowBottomSummary((v) => !v)}
        showDayInfoPanel={showDayInfoPanel}
        onToggleDayInfoPanel={() => setShowDayInfoPanel((v) => !v)}
        showOtIndicators={showOtIndicators}
        onToggleOtIndicators={() => setShowOtIndicators((v) => !v)}
      />

      {toastMsg && (
        <div
          role="alert"
          className="mx-2.5 sm:mx-4 mt-2 px-3 py-2 text-[12px] font-medium text-rose-800 dark:text-rose-200 bg-rose-500/10 backdrop-blur-md border border-rose-500/20 rounded-xl shrink-0"
        >
          {toastMsg}
        </div>
      )}

      {/* Grid Workspace Body: Left Table + Bottom Drawer | Right Permanently Pinned Day Information */}
      <div className="flex-1 flex flex-col min-h-0 p-2 sm:p-3">
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onCopy={handleCopy}
          onPaste={handlePaste}
          onClick={() => setContextMenu(null)}
          aria-label="Monthly attendance spreadsheet"
          className="flex flex-col flex-1 min-h-0 bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl backdrop-saturate-150 border border-white/40 dark:border-white/10 ring-1 ring-black/5 dark:ring-white/5 shadow-[0_8px_30px_rgb(0,0,0,0.06)] dark:shadow-[0_14px_38px_rgb(0,0,0,0.45)] rounded-xl overflow-hidden focus-visible:outline-2 focus-visible:outline-[#007AFF] relative"
        >
          {/* Main Horizontal Split: Scrollable Grid | Pinned Day Info Panel */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 min-w-0 flex flex-col min-h-0">
              <div
                ref={scrollRef}
                onScroll={handleGridScroll}
                className="flex-1 min-h-0 overflow-auto overscroll-contain relative"
              >
                <table className="w-max min-w-full border-separate border-spacing-0 text-[13px] tracking-tight tabular-nums select-none">
                  <thead
                    className={`sticky top-0 z-30 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md backdrop-saturate-150 transition-shadow duration-150 ${
                      scrollEdge.top
                        ? 'shadow-[0_6px_20px_-4px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_24px_-4px_rgba(0,0,0,0.55)]'
                        : ''
                    }`}
                  >
                    <tr>
                      {/* Mobile (< md) Frozen Left */}
                      <th
                        className={`md:hidden group/th w-36 min-w-[144px] max-w-[144px] sticky left-0 z-40 bg-white dark:bg-slate-900 border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-2.5 py-2 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-200 transition-shadow duration-150 ${
                          scrollEdge.left
                            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.12)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.55)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate">Employee</span>
                          <HeaderFilterTrigger
                            colId="name"
                            colTitle="Name"
                            isFiltered={'name' in columnFilters}
                            isOpen={activeColFilterPopover?.colId === 'name'}
                            onToggle={handleToggleColumnFilter}
                          />
                        </div>
                      </th>

                      {/* Desktop (md+) Frozen Left: ID */}
                      <th className="hidden md:table-cell group/th w-[84px] min-w-[84px] max-w-[84px] sticky left-0 z-40 bg-white dark:bg-slate-900 border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-2 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate">ID</span>
                          <HeaderFilterTrigger
                            colId="id"
                            colTitle="Employee ID"
                            isFiltered={'id' in columnFilters}
                            isOpen={activeColFilterPopover?.colId === 'id'}
                            onToggle={handleToggleColumnFilter}
                          />
                        </div>
                      </th>

                      {/* Desktop (md+) Frozen Left: Name */}
                      <th
                        className={`hidden md:table-cell group/th w-[212px] min-w-[212px] max-w-[212px] sticky left-[84px] z-40 bg-white dark:bg-slate-900 border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-2 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-200 transition-shadow duration-150 ${
                          scrollEdge.left
                            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.09)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.5)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate">Name (Profile)</span>
                          <HeaderFilterTrigger
                            colId="name"
                            colTitle="Name"
                            isFiltered={'name' in columnFilters}
                            isOpen={activeColFilterPopover?.colId === 'name'}
                            onToggle={handleToggleColumnFilter}
                          />
                        </div>
                      </th>

                      {filters.showDeptCol && (
                        <th className="group/th min-w-[148px] w-[148px] bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-2 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate">Dept / Contractor</span>
                            <HeaderFilterTrigger
                              colId="dept"
                              colTitle="Dept / Contractor"
                              isFiltered={'dept' in columnFilters}
                              isOpen={activeColFilterPopover?.colId === 'dept'}
                              onToggle={handleToggleColumnFilter}
                            />
                          </div>
                        </th>
                      )}

                      {filters.showSupervisorCol && (
                        <th className="group/th min-w-[130px] w-[130px] bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-2 text-left text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate">Supervisor</span>
                            <HeaderFilterTrigger
                              colId="supervisor"
                              colTitle="Supervisor"
                              isFiltered={'supervisor' in columnFilters}
                              isOpen={activeColFilterPopover?.colId === 'supervisor'}
                              onToggle={handleToggleColumnFilter}
                            />
                          </div>
                        </th>
                      )}

                      {/* Scrollable Day Headers */}
                      {visibleDays.map((d, cIdx) => {
                        const dt = new Date(periodYear, monthIdx, d);
                        const calMeta = dayCalendarByDay.get(d);
                        const colId = `day:${d}`;
                        const isFiltered = colId in columnFilters;
                        const dayLabel = `${String(d).padStart(2, '0')} ${DAY_NAMES[dt.getDay()]}`;
                        const isToday = todayDayNum === d;
                        const isHighlighted = highlightedDay === d;

                        return (
                          <th
                            key={d}
                            ref={(el) => {
                              dayHeaderRefs.current[d] = el;
                            }}
                            onClick={() => {
                              if (gridEmployees.length === 0) return;
                              setHasSelection(true);
                              setAnchor({ r: 0, c: cIdx });
                              setFocus({ r: gridEmployees.length - 1, c: cIdx });
                            }}
                            title={
                              calMeta?.fullDescription
                                ? `${DAY_NAMES[dt.getDay()]} · ${calMeta.fullDescription}`
                                : DAY_NAMES[dt.getDay()]
                            }
                            className={`group/th min-w-[54px] w-[54px] md:min-w-[64px] md:w-[64px] border-b border-black/10 dark:border-white/10 border-r border-r-black/[0.06] dark:border-r-white/[0.07] px-1 md:px-1.5 py-1.5 cursor-pointer transition-colors duration-150 ${
                              isHighlighted
                                ? 'bg-[#007AFF]/18 ring-2 ring-inset ring-[#007AFF]'
                                : isToday
                                ? 'bg-[#007AFF]/[0.09] dark:bg-[#007AFF]/20'
                                : calMeta?.primaryType
                                ? getCalendarColTint(calMeta.primaryType, true)
                                : 'bg-white/85 dark:bg-slate-900/90 hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-0.5">
                              <div className="flex flex-col items-start leading-tight">
                                <span
                                  className={`font-mono text-[11px] md:text-[12px] font-semibold ${
                                    isToday
                                      ? 'text-[#007AFF] dark:text-sky-300'
                                      : 'text-slate-800 dark:text-slate-100'
                                  }`}
                                >
                                  {d}
                                </span>
                                <div className="flex items-center gap-1">
                                  <span className="text-[9px] md:text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                    {DAY_NAMES[dt.getDay()].slice(0, 1)}
                                  </span>
                                  {calMeta?.shortLabel && (
                                    <span className="text-[8px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                                      {calMeta.shortLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <HeaderFilterTrigger
                                colId={colId}
                                colTitle={`${monthShort} ${dayLabel}`}
                                isFiltered={isFiltered}
                                isOpen={activeColFilterPopover?.colId === colId}
                                onToggle={handleToggleColumnFilter}
                              />
                            </div>
                          </th>
                        );
                      })}

                      {/* Collapsible Right-Side Summary Headers */}
                      {showRightTotals &&
                        activeSummaryCols.map(({ def, rightOffset }, idx) => {
                          const colId = `sum:${def.key}`;
                          return (
                            <th
                              key={def.key}
                              style={
                                {
                                  '--col-right': `${rightOffset}px`,
                                  width: def.width,
                                  minWidth: def.width,
                                  maxWidth: def.width,
                                } as React.CSSProperties
                              }
                              className={`group/th md:sticky md:[right:var(--col-right)] md:z-40 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-black/10 dark:border-white/10 ${
                                idx === 0 ? 'border-l border-l-black/[0.07] dark:border-l-white/[0.08]' : ''
                              } border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-1.5 py-2 text-right text-[11px] font-semibold text-slate-800 dark:text-slate-100 transition-shadow duration-150 ${
                                idx === 0 && scrollEdge.right
                                  ? 'md:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.09)] md:dark:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.5)]'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-end gap-0.5">
                                <HeaderFilterTrigger
                                  colId={colId}
                                  colTitle={def.filterTitle}
                                  isFiltered={colId in columnFilters}
                                  isOpen={activeColFilterPopover?.colId === colId}
                                  onToggle={handleToggleColumnFilter}
                                />
                                <span className="whitespace-nowrap">{def.shortTitle}</span>
                              </div>
                            </th>
                          );
                        })}
                    </tr>
                  </thead>

                  <tbody>
                    {gridEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={totalColSpan} className="py-16 px-6 text-center">
                          <div className="flex flex-col items-center gap-2">
                            <p className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                              {employees.length === 0
                                ? 'No employees match the active search or toolbar filters.'
                                : 'No rows match the active column filters.'}
                            </p>
                            <p className="text-[12px] text-slate-500 dark:text-slate-400">
                              Adjust search, scope tabs, or column filters above to display rows.
                            </p>
                            {activeColumnFilterEntries.length > 0 && (
                              <button
                                type="button"
                                onClick={handleClearAllColumnFilters}
                                className="mt-1 h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-semibold rounded-lg bg-[#007AFF] text-white hover:bg-[#0066D6] active:scale-95 cursor-pointer"
                              >
                                <FilterX className="w-3.5 h-3.5" />
                                <span>Clear Column Filters</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      gridEmployees.map((emp, rIdx) => {
                        const rowSelected =
                          hasSelection &&
                          rIdx >= selectionRange.r0 &&
                          rIdx <= selectionRange.r1;
                        const m = metricsByEmpId.get(emp.id) ?? {
                          presentDays: 0,
                          attendanceHours: 0,
                          actualWorkingHours: 0,
                          shortfallHours: 0,
                          approvedOtHours: 0,
                          pendingOtHours: 0,
                          coffBalance: 0,
                        };
                        return (
                          <AttendanceGridRow
                            key={emp.id}
                            rIdx={rIdx}
                            emp={emp}
                            rowCells={cells[emp.id] ?? []}
                            metrics={m}
                            visibleDays={visibleDays}
                            dayCalendarByDay={dayCalendarByDay}
                            todayDayNum={todayDayNum}
                            highlightedDay={highlightedDay}
                            otByCellKey={otByCellKey}
                            leaveByCellKey={leaveByCellKey}
                            periodKey={periodKey}
                            showDeptCol={filters.showDeptCol}
                            showSupervisorCol={filters.showSupervisorCol}
                            showRightTotals={showRightTotals}
                            activeSummaryCols={activeSummaryCols}
                            showOtIndicators={showOtIndicators}
                            compactRows={filters.compactRows}
                            canEdit={canEdit}
                            scrolledLeft={scrollEdge.left}
                            scrolledRight={scrollEdge.right}
                            selStartC={rowSelected ? selectionRange.c0 : -1}
                            selEndC={rowSelected ? selectionRange.c1 : -1}
                            focusedC={hasSelection && focus.r === rIdx ? focus.c : -1}
                            editingC={editing?.r === rIdx ? editing.c : -1}
                            editingDraft={editing?.r === rIdx ? editing.draft : ''}
                            flashKeys={flashKeys}
                            conflictKeys={conflictKeys}
                            focusedCellRef={focusedCellRef}
                            onSelectRow={handleSelectFullRow}
                            onOpenEmployee={onOpenEmployee}
                            onCellPointerDown={handleCellPointerDown}
                            onCellMouseEnter={handleCellMouseEnter}
                            onCellClick={handleCellClick}
                            onCellDoubleClick={handleCellDoubleClick}
                            onCellContextMenu={handleCellContextMenu}
                            onOpenOtClick={handleOpenOtClick}
                            onDraftChange={handleDraftChange}
                            onInputBlur={handleInputBlur}
                            onInputKeyDown={handleInputKeyDown}
                          />
                        );
                      })
                    )}
                  </tbody>

                  {/* Minimal Sticky Present-Per-Day Footer Row */}
                  <tfoot className="sticky bottom-0 z-30 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-md backdrop-saturate-150 font-semibold shadow-[0_-6px_20px_-4px_rgba(0,0,0,0.06)] dark:shadow-[0_-6px_20px_-4px_rgba(0,0,0,0.5)]">
                    <tr>
                      <td
                        className={`md:hidden w-36 min-w-[144px] max-w-[144px] sticky left-0 z-40 bg-slate-50 dark:bg-slate-900 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-2 py-1.5 text-left text-[11px] font-semibold text-slate-800 dark:text-slate-100 ${
                          scrollEdge.left
                            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.12)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.55)]'
                            : ''
                        }`}
                      >
                        Present ({gridEmployees.length})
                      </td>

                      <td className="hidden md:table-cell w-[84px] min-w-[84px] max-w-[84px] sticky left-0 z-40 bg-slate-50 dark:bg-slate-900 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-1.5 text-left text-[11px] font-mono text-slate-600 dark:text-slate-300">
                        {gridEmployees.length} rows
                      </td>

                      <td
                        className={`hidden md:table-cell w-[212px] min-w-[212px] max-w-[212px] sticky left-[84px] z-40 bg-slate-50 dark:bg-slate-900 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-1.5 text-left text-[12px] text-slate-800 dark:text-slate-100 ${
                          scrollEdge.left
                            ? 'shadow-[8px_0_16px_-6px_rgba(0,0,0,0.09)] dark:shadow-[8px_0_16px_-6px_rgba(0,0,0,0.5)]'
                            : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setShowBottomSummary((v) => !v)}
                          className="w-full flex items-center justify-between gap-1 text-left cursor-pointer hover:text-[#007AFF]"
                        >
                          <span>Present per day</span>
                          <span className="text-[10px] font-medium text-[#007AFF]">
                            {showBottomSummary ? 'Hide shifts' : 'Shifts ▾'}
                          </span>
                        </button>
                      </td>

                      {filters.showDeptCol && (
                        <td className="min-w-[148px] w-[148px] bg-slate-50/92 dark:bg-slate-900/95 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-1.5" />
                      )}
                      {filters.showSupervisorCol && (
                        <td className="min-w-[130px] w-[130px] bg-slate-50/92 dark:bg-slate-900/95 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-3 py-1.5" />
                      )}

                      {visibleDays.map((d) => (
                        <td
                          key={d}
                          className="min-w-[54px] w-[54px] md:min-w-[64px] md:w-[64px] bg-slate-50/92 dark:bg-slate-900/95 border-t border-black/10 dark:border-white/10 border-r border-r-black/[0.06] dark:border-r-white/[0.07] px-1 py-1.5 text-center font-mono text-[12px] tabular-nums text-slate-900 dark:text-slate-100"
                        >
                          {dailyPresentCounts.get(d) ?? 0}
                        </td>
                      ))}

                      {showRightTotals &&
                        activeSummaryCols.map(({ def, rightOffset }, idx) => (
                          <td
                            key={def.key}
                            style={
                              {
                                '--col-right': `${rightOffset}px`,
                                width: def.width,
                                minWidth: def.width,
                                maxWidth: def.width,
                              } as React.CSSProperties
                            }
                            className={`md:sticky md:[right:var(--col-right)] md:z-40 bg-slate-100/95 dark:bg-slate-800/95 backdrop-blur-md border-t border-black/10 dark:border-white/10 ${
                              idx === 0 ? 'border-l border-l-black/[0.07] dark:border-l-white/[0.08]' : ''
                            } border-r border-r-black/[0.07] dark:border-r-white/[0.08] px-2 py-1.5 text-right font-mono text-[12px] tabular-nums text-slate-900 dark:text-white ${
                              idx === 0 && scrollEdge.right
                                ? 'md:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.09)] md:dark:shadow-[-8px_0_16px_-6px_rgba(0,0,0,0.5)]'
                                : ''
                            }`}
                          >
                            {formatSummaryMetricValue(def.key, filteredSummaryTotals)}
                          </td>
                        ))}
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Collapsible Bottom Summary Drawer (outside vertical table scroll!) */}
              {showBottomSummary && (
                <GridBottomSummaryDrawer
                  visibleDays={visibleDays}
                  monthShort={monthShort}
                  dailySummaries={dailyBottomSummaries}
                  visibleMetrics={visibleBottomMetrics}
                  onChangeVisibleMetrics={setVisibleBottomMetrics}
                  onJumpToDay={jumpToDayColumn}
                  onClose={() => setShowBottomSummary(false)}
                />
              )}
            </div>

            {/* Permanently Pinned Vertical Day Information Panel (outside horizontal & vertical scroll!) */}
            {showDayInfoPanel && (
              <DayInformationPanel
                year={periodYear}
                month={periodMonth}
                daysInMonth={daysInMonth}
                settings={settings}
                filteredEmployees={gridEmployees}
                departmentFilter={filters.contractor}
                legacyHolidays={holidays}
                highlightedDay={highlightedDay}
                onJumpToDay={jumpToDayColumn}
                onOpenCalendarSettings={onOpenCalendarSettings}
                onClose={() => setShowDayInfoPanel(false)}
              />
            )}
          </div>

          {/* Slim Frosted Status Bar */}
          <div className="px-3 sm:px-4 py-1.5 border-t border-black/[0.07] dark:border-white/[0.08] bg-white/80 dark:bg-slate-900/85 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-[12px] text-slate-600 dark:text-slate-400 tabular-nums shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                {focusedEmp
                  ? `${focusedEmp.name} · ${monthShort} ${focusedDayNum ?? '—'}`
                  : `${monthShort} ${periodYear} · Click cell for Shifts (A/B/C/G) · Click clock icon for OT`}
              </span>
              {focusedRecord?.updatedBy && (
                <span className="hidden sm:inline truncate">
                  · {focusedRecord.updatedBy}
                  {focusedRecord.remark ? ` · "${focusedRecord.remark}"` : ''}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 font-mono shrink-0">
              <span>
                Rows: {gridEmployees.length}
                {gridEmployees.length !== totalCount ? `/${totalCount}` : ''}
              </span>
              {hasSelection && (
                <>
                  <span>Cells: {selectionStats.cellCount}</span>
                  <span className="hidden sm:inline">Present: {selectionStats.presentCount}</span>
                  <span>OT: {selectionStats.otSum.toFixed(1)}h</span>
                </>
              )}
            </div>
          </div>

          {/* Excel-style Column Filter Popover */}
          {activeColFilterPopover && (
            <ColumnFilterPopover
              key={activeColFilterPopover.colId}
              columnTitle={activeColFilterPopover.colTitle}
              anchorRect={activeColFilterPopover.anchorRect}
              options={popoverOptions}
              selectedValues={columnFilters[activeColFilterPopover.colId] ?? null}
              onApply={(next) => handleApplyColumnFilter(activeColFilterPopover.colId, next)}
              onClear={() => handleClearColumnFilter(activeColFilterPopover.colId)}
              onClose={() => setActiveColFilterPopover(null)}
            />
          )}

          {/* Dedicated Shift-Only Attendance Popover (Desktop) */}
          {cellPopover && popoverEmp && (
            <CellAttendancePopover
              anchorRect={cellPopover.anchorRect}
              employee={popoverEmp}
              dayNum={cellPopover.dayIdx + 1}
              dayName={
                DAY_NAMES[new Date(periodYear, monthIdx, cellPopover.dayIdx + 1).getDay()]
              }
              monthShort={monthShort}
              year={periodYear}
              cell={cells[popoverEmp.id]?.[cellPopover.dayIdx]}
              shiftsConfig={settings.shifts}
              canEdit={canEdit}
              onSave={(code) =>
                applyWithUndo([
                  { empId: popoverEmp.id, dayIdx: cellPopover.dayIdx, code },
                ])
              }
              onOpenRemark={() =>
                setRemarkModal({
                  empId: popoverEmp.id,
                  dayIdx: cellPopover.dayIdx,
                  text: cells[popoverEmp.id]?.[cellPopover.dayIdx]?.remark ?? '',
                })
              }
              onClose={() => setCellPopover(null)}
            />
          )}

          {/* Dedicated Independent OT Details Popover */}
          {otPopover && otPopoverEmp && (
            <OtDetailsPopover
              anchorRect={otPopover.anchorRect}
              employee={otPopoverEmp}
              dayNum={otPopover.dayIdx + 1}
              dayName={
                DAY_NAMES[new Date(periodYear, monthIdx, otPopover.dayIdx + 1).getDay()]
              }
              monthShort={monthShort}
              year={periodYear}
              recordedShifts={getCellShiftDetails(
                cells[otPopoverEmp.id]?.[otPopover.dayIdx]
              ).map((s) => s.shift)}
              records={otByCellKey.get(`${otPopoverEmp.id}:${otPopover.dayIdx}`) ?? []}
              otReasons={settings.otReasons}
              canEdit={canEdit}
              canApprove={canApproveOt}
              onAddOt={(payload) =>
                onAddOt({
                  empId: otPopoverEmp.id,
                  dayIdx: otPopover.dayIdx,
                  periodKey,
                  ...payload,
                })
              }
              onUpdateOt={onUpdateOt}
              onDeleteOt={onDeleteOt}
              onApproveOt={onApproveOt}
              onClose={() => setOtPopover(null)}
            />
          )}

          {/* Mobile/Tablet One-Handed Quick-Shift Bottom Sheet */}
          {touchSheetCell && touchEmp && touchDayNum && (
            <TouchShiftSheet
              employee={touchEmp}
              dayNum={touchDayNum}
              dayName={DAY_NAMES[new Date(periodYear, monthIdx, touchDayNum).getDay()]}
              monthShort={monthShort}
              year={periodYear}
              currentCode={touchRecord?.code ?? ''}
              currentShifts={touchRecord?.shifts}
              currentRemark={touchRecord?.remark}
              otRecords={otByCellKey.get(`${touchEmp.id}:${touchDayNum - 1}`) ?? []}
              shiftsConfig={settings.shifts}
              canEdit={canEdit}
              onSelectCode={(code) =>
                applyWithUndo([{ empId: touchEmp.id, dayIdx: touchDayNum - 1, code }])
              }
              onOpenOtPanel={() => {
                const td = focusedCellRef.current;
                const rect =
                  td?.getBoundingClientRect() ??
                  new DOMRect(window.innerWidth / 2 - 180, window.innerHeight / 3, 64, 36);
                setOtPopover({
                  empId: touchEmp.id,
                  dayIdx: touchDayNum - 1,
                  anchorRect: rect,
                });
              }}
              onOpenRemark={() =>
                setRemarkModal({
                  empId: touchEmp.id,
                  dayIdx: touchDayNum - 1,
                  text: touchRecord?.remark ?? '',
                })
              }
              onOpenProfile={() => onOpenEmployee(touchEmp)}
              onClose={() => setTouchSheetCell(null)}
            />
          )}

          {/* Desktop Right-Click Context Menu */}
          {contextMenu && (
            <div
              style={{
                top: Math.min(contextMenu.y, window.innerHeight - 310),
                left: Math.min(contextMenu.x, window.innerWidth - 210),
              }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[65] w-52 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-white/50 dark:border-white/15 ring-1 ring-black/10 dark:ring-white/10 rounded-xl shadow-xl py-1.5 text-[12px]"
            >
              <div className="px-3 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Set Shift Code (A / B / C / G)
              </div>
              <div className="grid grid-cols-4 gap-1 px-2 pb-1.5">
                {['A', 'B', 'C', 'G', 'A,B', 'B,C', 'A:7'].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      fillSelectionWith(code);
                      setContextMenu(null);
                    }}
                    className="py-1 font-mono font-semibold rounded-md bg-black/[0.04] dark:bg-white/[0.08] hover:bg-black/[0.08] dark:hover:bg-white/[0.14] active:scale-95 cursor-pointer transition-all duration-150"
                  >
                    {code}
                  </button>
                ))}
              </div>
              <div className="border-t border-black/[0.06] dark:border-white/[0.08] my-1" />
              <button
                type="button"
                onClick={() => {
                  if (focusedEmp && focusedDayNum && focusedCellRef.current) {
                    setOtPopover({
                      empId: focusedEmp.id,
                      dayIdx: focusedDayNum - 1,
                      anchorRect: focusedCellRef.current.getBoundingClientRect(),
                    });
                  }
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer transition-colors duration-150"
              >
                <ClockPlus className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Add / Edit Overtime (OT)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (focusedEmp && focusedDayNum) {
                    setRemarkModal({
                      empId: focusedEmp.id,
                      dayIdx: focusedDayNum - 1,
                      text: focusedRecord?.remark ?? '',
                    });
                  }
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer transition-colors duration-150"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>Add / Edit Remark</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  copyPreviousDayIntoSelection();
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer transition-colors duration-150"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Previous Day</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  copyPreviousWeekIntoSelection();
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer transition-colors duration-150"
              >
                <CopyCheck className="w-3.5 h-3.5" />
                <span>Copy Previous Week</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  fillSelectionWith('');
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-colors duration-150"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Selected</span>
              </button>
            </div>
          )}

          {/* Remark Dialog */}
          {remarkModal && (
            <div className="fixed inset-0 z-[75] bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const curCode =
                    cells[remarkModal.empId]?.[remarkModal.dayIdx]?.code ?? '';
                  applyWithUndo([
                    {
                      empId: remarkModal.empId,
                      dayIdx: remarkModal.dayIdx,
                      code: curCode,
                      remark: remarkModal.text.trim(),
                    },
                  ]);
                  setRemarkModal(null);
                }}
                className="w-full max-w-sm bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-white/50 dark:border-white/15 ring-1 ring-black/10 rounded-xl shadow-2xl p-4 flex flex-col gap-3"
              >
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Cell Note · {remarkModal.empId} ({monthShort} {remarkModal.dayIdx + 1})
                </h3>
                <textarea
                  autoFocus
                  rows={3}
                  value={remarkModal.text}
                  onChange={(e) =>
                    setRemarkModal({ ...remarkModal, text: e.target.value })
                  }
                  placeholder="Reason for shift swap, late arrival, or attendance note..."
                  className="w-full p-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRemarkModal(null)}
                    className="px-3 py-1.5 text-[12px] font-medium rounded-lg border border-black/10 dark:border-white/10 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95 cursor-pointer transition-all duration-150"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-[12px] font-semibold rounded-lg bg-[#007AFF] text-white hover:bg-[#0066D6] active:scale-95 cursor-pointer transition-all duration-150"
                  >
                    Save Note
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
