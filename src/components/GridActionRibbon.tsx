import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  CalendarDays,
  Clock,
  Columns3,
  Copy,
  CopyCheck,
  FileSpreadsheet,
  Filter,
  FilterX,
  Lock,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelRight,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { DEFAULT_FILTER_STATE } from '../data/seedDecember2026';
import type {
  DayWindow,
  FilterState,
  NavSection,
  SavedView,
  SortKey,
  StatusFilter,
  SummaryColumnKey,
} from '../types/attendance';
import type { ExportOption } from './ExportMenu';

const QUICK_CODES = ['A', 'B', 'C', 'G', 'A,B', 'B,C', 'A:7', 'A:7,B:4'] as const;

const SUMMARY_COL_OPTIONS: { key: SummaryColumnKey; label: string }[] = [
  { key: 'presentDays', label: 'Present Days (P)' },
  { key: 'attendanceHours', label: 'Attendance Hrs' },
  { key: 'actualWorkingHours', label: 'Actual Working Hrs' },
  { key: 'shortfallHours', label: 'Shortfall Hrs' },
  { key: 'approvedOtHours', label: 'Approved OT Hrs' },
  { key: 'pendingOtHours', label: 'Pending OT Hrs' },
  { key: 'coffBalance', label: 'COFF Balance' },
];

type OpenMenuId = 'views' | 'columns' | 'export' | null;

interface AnchoredPopoverState {
  id: Exclude<OpenMenuId, null>;
  rect: DOMRect;
}

interface GridActionRibbonProps {
  section: NavSection;
  onChangeScope: (next: 'staff' | 'cl' | 'all') => void;
  daysInMonth: number;
  monthShort: string;
  filters: FilterState;
  onChangeFilters: (next: FilterState) => void;
  contractors: string[];
  supervisors: string[];
  savedViews: SavedView[];
  onApplyView: (view: SavedView) => void;
  onSaveView: (name: string) => void;
  onDeleteView: (id: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  filteredCount: number;
  totalCount: number;
  canEdit: boolean;
  periodLocked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCopyPreviousDay: () => void;
  onCopyPreviousWeek: () => void;
  selectedCount: number;
  quickFillCode: string;
  onChangeQuickFillCode: (code: string) => void;
  onFillSelected: (code: string) => void;
  onClearSelectedCells: () => void;
  onClearSelectionBox: () => void;
  activeColumnFilterCount: number;
  onClearAllColumnFilters: () => void;
  exportOptions: ExportOption[];
  isFullScreen: boolean;
  onToggleFullScreen: () => void;
  showRightTotals: boolean;
  onToggleRightTotals: () => void;
  visibleSummaryColumns: SummaryColumnKey[];
  onChangeSummaryColumns: (next: SummaryColumnKey[]) => void;
  showBottomSummary: boolean;
  onToggleBottomSummary: () => void;
  showDayInfoPanel: boolean;
  onToggleDayInfoPanel: () => void;
  showOtIndicators: boolean;
  onToggleOtIndicators: () => void;
}

export function GridActionRibbon({
  section,
  onChangeScope,
  daysInMonth,
  monthShort,
  filters,
  onChangeFilters,
  contractors,
  supervisors,
  savedViews,
  onApplyView,
  onSaveView,
  onDeleteView,
  searchInputRef,
  filteredCount,
  totalCount,
  canEdit,
  periodLocked,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCopyPreviousDay,
  onCopyPreviousWeek,
  selectedCount,
  quickFillCode,
  onChangeQuickFillCode,
  onFillSelected,
  onClearSelectedCells,
  onClearSelectionBox,
  activeColumnFilterCount,
  onClearAllColumnFilters,
  exportOptions,
  isFullScreen,
  onToggleFullScreen,
  showRightTotals,
  onToggleRightTotals,
  visibleSummaryColumns,
  onChangeSummaryColumns,
  showBottomSummary,
  onToggleBottomSummary,
  showDayInfoPanel,
  onToggleDayInfoPanel,
  showOtIndicators,
  onToggleOtIndicators,
}: GridActionRibbonProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [anchoredPopover, setAnchoredPopover] = useState<AnchoredPopoverState | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [savingView, setSavingView] = useState(false);
  const [viewName, setViewName] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  const popoverRef = useRef<HTMLDivElement>(null);

  const toolbarFilterCount = [
    filters.search !== '',
    filters.contractor !== 'ALL',
    filters.supervisor !== 'ALL',
    filters.statusFilter !== 'all',
    filters.dayWindow !== 'full',
    filters.sortBy !== 'default',
    filters.rosterStanding !== 'active_in_period',
  ].filter(Boolean).length;

  const totalFilterBadgeCount = toolbarFilterCount + activeColumnFilterCount;

  useEffect(() => {
    if (!anchoredPopover) return;
    const onMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAnchoredPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAnchoredPopover(null);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchoredPopover]);

  const togglePopover = (
    id: Exclude<OpenMenuId, null>,
    btnEl: HTMLButtonElement
  ) => {
    const rect = btnEl.getBoundingClientRect();
    setAnchoredPopover((prev) => (prev?.id === id ? null : { id, rect }));
  };

  const handleSaveViewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    onSaveView(viewName.trim());
    setViewName('');
    setSavingView(false);
  };

  const runExport = async (opt: ExportOption) => {
    setAnchoredPopover(null);
    setExportBusy(true);
    try {
      await opt.onSelect();
    } finally {
      setExportBusy(false);
    }
  };

  const iconBtnClass =
    'relative h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-all duration-150 shrink-0 cursor-pointer touch-manipulation';

  const getPopoverStyle = (width: number): React.CSSProperties => {
    if (!anchoredPopover) return {};
    if (isMobile) {
      return { maxHeight: '82dvh' };
    }
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left = Math.max(8, Math.min(anchoredPopover.rect.right - width, vw - width - 8));
    const top = Math.min(anchoredPopover.rect.bottom + 6, vh - 200);
    const maxHeight = Math.max(200, vh - top - 16);
    return { top, left, width, maxHeight };
  };

  return (
    <div className="shrink-0 bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl backdrop-saturate-150 border-b border-black/10 dark:border-white/10">
      {/* Tier 2 — Unified Excel-Style Action & Filter Ribbon (h-10) */}
      <div className="h-10 px-2.5 sm:px-4 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Segmented Control: Staff | Contract | All */}
          <div
            role="tablist"
            aria-label="Attendance group scope"
            className="inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/10 shrink-0"
          >
            {(
              [
                { id: 'staff', label: 'Staff' },
                { id: 'cl', label: 'Contract' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((tab) => {
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeScope(tab.id)}
                  className={`h-7 px-2.5 text-[12px] font-medium rounded-md transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] touch-manipulation ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-[#007AFF] dark:text-sky-300 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Expandable Search: full w-56 on md+, collapses to icon button on mobile */}
          <div className="hidden md:block relative w-56 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={filters.search}
              onChange={(e) => onChangeFilters({ ...filters, search: e.target.value })}
              placeholder="Search ID, name, dept (Ctrl+F)"
              aria-label="Search employees"
              className="w-full h-8 pl-8 pr-7 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/75 dark:bg-slate-950/65 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF] transition-all duration-150"
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => onChangeFilters({ ...filters, search: '' })}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Mobile Search Expandable Pill (< md) */}
          <div className="md:hidden flex items-center shrink-0">
            {mobileSearchOpen || filters.search ? (
              <div className="relative w-44 sm:w-52 transition-all duration-150">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  autoFocus
                  type="text"
                  value={filters.search}
                  onChange={(e) => onChangeFilters({ ...filters, search: e.target.value })}
                  placeholder="Search ID or name..."
                  aria-label="Search employees"
                  className="w-full h-8 pl-8 pr-7 text-[12px] rounded-lg border border-[#007AFF]/40 bg-white/90 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                <button
                  type="button"
                  onClick={() => {
                    onChangeFilters({ ...filters, search: '' });
                    setMobileSearchOpen(false);
                  }}
                  aria-label="Close mobile search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                aria-label="Search employees"
                title="Search employees"
                className={iconBtnClass}
              >
                <Search className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Contextual Bulk-Edit Pill (when 1+ cells selected) */}
          {selectedCount > 0 && (
            <div
              role="region"
              aria-label="Bulk edit selected cells"
              className="inline-flex items-center gap-1 pl-2 pr-1 h-8 rounded-lg bg-[#007AFF]/[0.09] dark:bg-[#007AFF]/20 border border-[#007AFF]/25 shrink-0 transition-all duration-150"
            >
              <span className="text-[11px] font-mono font-semibold text-[#0055B8] dark:text-sky-200 tabular-nums hidden sm:inline">
                {selectedCount}
              </span>
              <select
                value={quickFillCode}
                onChange={(e) => onChangeQuickFillCode(e.target.value)}
                aria-label="Shift code to fill selected cells"
                className="h-6 pl-1.5 pr-1 text-[11px] font-mono font-semibold rounded-md border border-black/10 dark:border-white/15 bg-white/85 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#007AFF] cursor-pointer"
              >
                {QUICK_CODES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => onFillSelected(quickFillCode)}
                className="h-6 px-2.5 text-[11px] font-semibold rounded-md bg-[#007AFF] text-white hover:bg-[#0066D6] active:scale-95 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer whitespace-nowrap touch-manipulation"
              >
                Fill
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={onClearSelectedCells}
                aria-label="Clear selected cells"
                title="Clear selected cells (Delete)"
                className="h-6 w-6 inline-flex items-center justify-center rounded-md text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 active:scale-95 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer touch-manipulation"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearSelectionBox}
                aria-label="Deselect grid cells"
                title="Deselect"
                className="h-5 w-5 inline-flex items-center justify-center rounded text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* Excel-Style Compact Icon Actions */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {periodLocked && (
            <span
              title="Month is locked"
              className="inline-flex items-center gap-1 px-2 h-7 rounded-md text-[11px] font-medium text-amber-800 dark:text-amber-200 bg-amber-500/15 mr-1 shrink-0"
            >
              <Lock className="w-3 h-3" />
              <span className="hidden lg:inline">Locked</span>
            </span>
          )}

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo || !canEdit}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className={iconBtnClass}
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo || !canEdit}
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            className={iconBtnClass}
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCopyPreviousDay}
            disabled={!canEdit || selectedCount === 0}
            aria-label="Copy previous day into selection"
            title="Copy Previous Day"
            className={iconBtnClass}
          >
            <Copy className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCopyPreviousWeek}
            disabled={!canEdit || selectedCount === 0}
            aria-label="Copy previous week into selection"
            title="Copy Previous Week"
            className={iconBtnClass}
          >
            <CopyCheck className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-black/10 dark:bg-white/10 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={onToggleOtIndicators}
            aria-label={showOtIndicators ? 'Hide OT indicators in grid' : 'Show OT indicators in grid'}
            aria-pressed={showOtIndicators}
            title={showOtIndicators ? 'OT Indicators Shown (click to hide)' : 'OT Indicators Hidden (click to show)'}
            className={`${iconBtnClass} ${
              showOtIndicators ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300' : ''
            }`}
          >
            <Clock className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleRightTotals}
            aria-label={showRightTotals ? 'Hide right-side summary totals' : 'Show right-side summary totals'}
            aria-pressed={showRightTotals}
            title={showRightTotals ? 'Hide Right Summary Totals' : 'Show Right Summary Totals'}
            className={`${iconBtnClass} ${
              showRightTotals ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300' : ''
            }`}
          >
            <PanelRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleBottomSummary}
            aria-label={showBottomSummary ? 'Hide bottom shift summary' : 'Show bottom shift summary'}
            aria-pressed={showBottomSummary}
            title={showBottomSummary ? 'Hide Bottom Shift Summary' : 'Show Bottom Shift Summary'}
            className={`${iconBtnClass} ${
              showBottomSummary ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300' : ''
            }`}
          >
            <PanelBottom className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDayInfoPanel}
            aria-label={showDayInfoPanel ? 'Hide Day Information panel' : 'Show Day Information panel'}
            aria-pressed={showDayInfoPanel}
            title={showDayInfoPanel ? 'Hide Day Information Panel' : 'Show Day Information Panel'}
            className={`${iconBtnClass} ${
              showDayInfoPanel ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300' : ''
            }`}
          >
            <CalendarDays className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-black/10 dark:bg-white/10 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={(e) => togglePopover('views', e.currentTarget)}
            aria-label="Saved views"
            aria-expanded={anchoredPopover?.id === 'views'}
            title="Saved Views"
            className={`${iconBtnClass} ${
              anchoredPopover?.id === 'views'
                ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300'
                : ''
            }`}
          >
            <Bookmark className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => togglePopover('columns', e.currentTarget)}
            aria-label="Visible columns and density"
            aria-expanded={anchoredPopover?.id === 'columns'}
            title="Columns, Totals & Density"
            className={`${iconBtnClass} ${
              anchoredPopover?.id === 'columns'
                ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300'
                : ''
            }`}
          >
            <Columns3 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowFilterDrawer((v) => !v)}
            aria-label="Toggle filters"
            aria-expanded={showFilterDrawer}
            title="Filters & Sorting"
            className={`${iconBtnClass} ${
              showFilterDrawer || totalFilterBadgeCount > 0
                ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300'
                : ''
            }`}
          >
            <Filter className="w-4 h-4" />
            {totalFilterBadgeCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#007AFF] text-white text-[9px] font-mono font-bold inline-flex items-center justify-center tabular-nums leading-none">
                {totalFilterBadgeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={exportBusy}
            onClick={(e) => togglePopover('export', e.currentTarget)}
            aria-label="Export Excel, CSV, or JSON"
            aria-expanded={anchoredPopover?.id === 'export'}
            title="Export Excel"
            className={`${iconBtnClass} ${
              anchoredPopover?.id === 'export'
                ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-sky-300'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleFullScreen}
            aria-label={isFullScreen ? 'Exit full screen' : 'Expand grid to full screen'}
            aria-pressed={isFullScreen}
            title={isFullScreen ? 'Exit Full Screen (Esc)' : 'Full Screen Grid'}
            className={`${iconBtnClass} ${
              isFullScreen
                ? 'bg-[#007AFF] text-white hover:bg-[#0066D6] hover:text-white'
                : ''
            }`}
          >
            {isFullScreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Filter Drawer */}
      {showFilterDrawer && (
        <div
          aria-label="Filter drawer"
          className="px-3 sm:px-4 py-2 border-t border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.02] flex flex-wrap items-center gap-2 text-[12px]"
        >
          <select
            value={filters.contractor}
            onChange={(e) => onChangeFilters({ ...filters, contractor: e.target.value })}
            aria-label="Filter by department or contractor"
            className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
          >
            <option value="ALL">All Dept / Contractors</option>
            {contractors.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {supervisors.length > 0 && (
            <select
              value={filters.supervisor}
              onChange={(e) => onChangeFilters({ ...filters, supervisor: e.target.value })}
              aria-label="Filter by supervisor"
              className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            >
              <option value="ALL">All Supervisors</option>
              {supervisors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}

          <select
            value={filters.statusFilter}
            onChange={(e) =>
              onChangeFilters({ ...filters, statusFilter: e.target.value as StatusFilter })
            }
            aria-label="Filter by attendance status"
            className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
          >
            <option value="all">Any Status</option>
            <option value="present">Shift Recorded on Day</option>
            <option value="leave">Employee Leave on Day</option>
            <option value="ot">OT / Multi-Shift (Month)</option>
            <option value="missing_ot">Pending OT Approval</option>
            <option value="unmarked">Unmarked on Day</option>
          </select>

          <select
            value={filters.rosterStanding}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                rosterStanding: e.target.value as FilterState['rosterStanding'],
              })
            }
            aria-label="Filter by employment standing"
            className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
          >
            <option value="active_in_period">Employed in Period</option>
            <option value="all">All History Roster</option>
            <option value="hold">On Hold Only</option>
            <option value="exited">Resigned / Terminated</option>
          </select>

          {(filters.statusFilter === 'present' ||
            filters.statusFilter === 'leave' ||
            filters.statusFilter === 'unmarked') && (
            <select
              value={Math.min(filters.statusDay, daysInMonth)}
              onChange={(e) =>
                onChangeFilters({ ...filters, statusDay: Number(e.target.value) })
              }
              aria-label="Day for status filter"
              className="h-8 px-2 text-[12px] font-mono rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            >
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {monthShort} {d}
                </option>
              ))}
            </select>
          )}

          <select
            value={filters.dayWindow}
            onChange={(e) =>
              onChangeFilters({ ...filters, dayWindow: e.target.value as DayWindow })
            }
            aria-label="Filter visible day range"
            className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
          >
            <option value="full">Full Month (1–{daysInMonth})</option>
            <option value="w1">Week 1 (1–7)</option>
            <option value="w2">Week 2 (8–14)</option>
            <option value="w3">Week 3 (15–21)</option>
            <option value="w4">Week 4–5 (22–{daysInMonth})</option>
            <option value="offdays">Configured Offs & Holidays</option>
          </select>

          <select
            value={filters.sortBy}
            onChange={(e) => onChangeFilters({ ...filters, sortBy: e.target.value as SortKey })}
            aria-label="Sort employees"
            className="h-8 px-2.5 text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
          >
            <option value="default">Sort: Default</option>
            <option value="id">Sort: ID</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="present_desc">Sort: Present Days</option>
            <option value="hours_desc">Sort: Actual Hours</option>
            <option value="ot_desc">Sort: Approved OT</option>
            <option value="leave_desc">Sort: Leave Days</option>
          </select>

          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums ml-auto">
            {filteredCount}/{totalCount} rows
          </span>

          {toolbarFilterCount > 0 && (
            <button
              type="button"
              onClick={() =>
                onChangeFilters({
                  ...DEFAULT_FILTER_STATE,
                  showDeptCol: filters.showDeptCol,
                  showSupervisorCol: filters.showSupervisorCol,
                  compactRows: filters.compactRows,
                })
              }
              className="h-8 px-2.5 text-[12px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 rounded-lg cursor-pointer"
            >
              Reset Filters
            </button>
          )}

          {activeColumnFilterCount > 0 && (
            <button
              type="button"
              onClick={onClearAllColumnFilters}
              className="h-8 px-2.5 inline-flex items-center gap-1 text-[12px] font-medium text-[#007AFF] dark:text-sky-300 hover:bg-[#007AFF]/10 rounded-lg cursor-pointer"
            >
              <FilterX className="w-3.5 h-3.5" />
              <span>Clear Col ({activeColumnFilterCount})</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile Backdrop for ribbon popovers */}
      {anchoredPopover && isMobile && (
        <div
          aria-hidden="true"
          onClick={() => setAnchoredPopover(null)}
          className="fixed inset-0 z-[74] bg-black/40 backdrop-blur-[2px]"
        />
      )}

      {/* Anchored Fixed Popovers (zero overflow clipping) */}
      {anchoredPopover?.id === 'columns' && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Columns and row density"
          style={getPopoverStyle(256)}
          className={
            isMobile
              ? 'fixed inset-x-0 bottom-0 z-[75] rounded-t-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t border-black/10 dark:border-white/15 shadow-2xl p-4 flex flex-col gap-1.5 text-[13px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] overflow-y-auto antialiased'
              : 'fixed z-[75] rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl backdrop-saturate-150 border border-white/50 dark:border-white/15 ring-1 ring-black/10 dark:ring-white/10 shadow-xl p-2.5 flex flex-col gap-1 text-[12px] overflow-y-auto antialiased'
          }
        >
          {isMobile && (
            <div className="-mt-1 mb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
            </div>
          )}
          <div className="px-1 pb-1.5 border-b border-black/[0.06] dark:border-white/10 font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-between">
            <span>Grid Columns & Density</span>
            {isMobile && (
              <button
                type="button"
                onClick={() => setAnchoredPopover(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer min-h-[36px] sm:min-h-0 touch-manipulation">
            <input
              type="checkbox"
              checked={filters.showDeptCol}
              onChange={(e) =>
                onChangeFilters({ ...filters, showDeptCol: e.target.checked })
              }
              className="accent-[#007AFF] w-4 h-4 rounded"
            />
            <span>Show Dept / Contractor</span>
          </label>
          <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer min-h-[36px] sm:min-h-0 touch-manipulation">
            <input
              type="checkbox"
              checked={filters.showSupervisorCol}
              onChange={(e) =>
                onChangeFilters({ ...filters, showSupervisorCol: e.target.checked })
              }
              className="accent-[#007AFF] w-4 h-4 rounded"
            />
            <span>Show Supervisor</span>
          </label>
          <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer min-h-[36px] sm:min-h-0 touch-manipulation">
            <input
              type="checkbox"
              checked={filters.compactRows}
              onChange={(e) =>
                onChangeFilters({ ...filters, compactRows: e.target.checked })
              }
              className="accent-[#007AFF] w-4 h-4 rounded"
            />
            <span>Compact Row Height</span>
          </label>
          <div className="mt-1 pt-1.5 border-t border-black/[0.06] dark:border-white/10 px-1 font-semibold text-[11px] text-slate-500 dark:text-slate-400">
            Right Summary Totals
          </div>
          {SUMMARY_COL_OPTIONS.map((opt) => (
            <label
              key={opt.key}
              className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer min-h-[36px] sm:min-h-0 touch-manipulation"
            >
              <input
                type="checkbox"
                checked={visibleSummaryColumns.includes(opt.key)}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...visibleSummaryColumns, opt.key]
                    : visibleSummaryColumns.filter((k) => k !== opt.key);
                  if (next.length > 0) onChangeSummaryColumns(next);
                }}
                className="accent-[#007AFF] w-4 h-4 rounded"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      )}

      {anchoredPopover?.id === 'views' && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Saved views"
          style={getPopoverStyle(272)}
          className={
            isMobile
              ? 'fixed inset-x-0 bottom-0 z-[75] rounded-t-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t border-black/10 dark:border-white/15 shadow-2xl p-4 flex flex-col gap-2 text-[13px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] overflow-y-auto antialiased'
              : 'fixed z-[75] rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl backdrop-saturate-150 border border-white/50 dark:border-white/15 ring-1 ring-black/10 dark:ring-white/10 shadow-xl p-2.5 flex flex-col gap-2 text-[12px] overflow-y-auto antialiased'
          }
        >
          {isMobile && (
            <div className="-mt-1 mb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
            </div>
          )}
          <div className="px-1 pb-1.5 border-b border-black/[0.06] dark:border-white/10 font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-between">
            <span>Saved Views</span>
            {isMobile && (
              <button
                type="button"
                onClick={() => setAnchoredPopover(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {savedViews.length === 0 ? (
            <div className="px-2 py-2 text-slate-500 dark:text-slate-400">
              No saved views yet.
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto flex flex-col gap-1">
              {savedViews.map((view) => (
                <div
                  key={view.id}
                  className="flex items-center justify-between gap-1 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] pr-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onApplyView(view);
                      setAnchoredPopover(null);
                    }}
                    className="flex-1 px-2.5 py-2 sm:py-1.5 text-left font-medium text-slate-800 dark:text-slate-100 truncate cursor-pointer touch-manipulation"
                  >
                    {view.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteView(view.id)}
                    aria-label={`Delete view ${view.name}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer touch-manipulation"
                  >
                    <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {savingView ? (
            <form onSubmit={handleSaveViewSubmit} className="flex items-center gap-1.5 pt-1">
              <input
                autoFocus
                type="text"
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                placeholder="View name..."
                className="flex-1 min-w-0 h-9 sm:h-7 px-2.5 text-[13px] sm:text-[12px] rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <button
                type="submit"
                className="h-9 sm:h-7 px-3 rounded-lg bg-[#007AFF] text-white font-medium cursor-pointer touch-manipulation text-[13px] sm:text-[12px]"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSavingView(true)}
              className="h-9 sm:h-8 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-black/15 dark:border-white/20 text-slate-700 dark:text-slate-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer font-medium touch-manipulation"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span>Save Current View</span>
            </button>
          )}
        </div>
      )}

      {anchoredPopover?.id === 'export' && (
        <div
          ref={popoverRef}
          role="menu"
          aria-label="Export options"
          style={getPopoverStyle(288)}
          className={
            isMobile
              ? 'fixed inset-x-0 bottom-0 z-[75] rounded-t-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t border-black/10 dark:border-white/15 shadow-2xl p-4 flex flex-col gap-1.5 text-[13px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] overflow-y-auto antialiased'
              : 'fixed z-[75] rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl backdrop-saturate-150 border border-white/50 dark:border-white/15 ring-1 ring-black/10 dark:ring-white/10 shadow-xl py-1.5 text-[12px] overflow-y-auto antialiased'
          }
        >
          {isMobile && (
            <div className="-mt-1 mb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
            </div>
          )}
          {isMobile && (
            <div className="px-2 pb-1.5 border-b border-black/[0.06] dark:border-white/10 font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-between">
              <span>Export Attendance</span>
              <button
                type="button"
                onClick={() => setAnchoredPopover(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {exportOptions.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => void runExport(opt)}
              className="w-full px-3 py-2.5 sm:py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer flex flex-col gap-0.5 touch-manipulation"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold sm:font-medium text-slate-900 dark:text-slate-100">
                  {opt.label}
                </span>
                {idx === 0 && (
                  <span className="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                    Default
                  </span>
                )}
              </div>
              {opt.description && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {opt.description}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
