import React, { useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Columns3,
  Filter,
  Plus,
  Search,
  Trash2,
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
} from '../types/attendance';

interface FilterToolbarProps {
  section: NavSection;
  onChangeScope: (next: 'staff' | 'cl' | 'all') => void;
  daysInMonth: number;
  monthShort: string;
  filters: FilterState;
  onChange: (next: FilterState) => void;
  contractors: string[];
  supervisors: string[];
  savedViews: SavedView[];
  onApplyView: (view: SavedView) => void;
  onSaveView: (name: string) => void;
  onDeleteView: (id: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  filteredCount: number;
  totalCount: number;
}

export function FilterToolbar({
  section,
  onChangeScope,
  daysInMonth,
  monthShort,
  filters,
  onChange,
  contractors,
  supervisors,
  savedViews,
  onApplyView,
  onSaveView,
  onDeleteView,
  searchInputRef,
  filteredCount,
  totalCount,
}: FilterToolbarProps) {
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(true);
  const [savingView, setSavingView] = useState(false);
  const [viewName, setViewName] = useState('');

  const activeFilterCount = [
    filters.search !== '',
    filters.contractor !== 'ALL',
    filters.supervisor !== 'ALL',
    filters.statusFilter !== 'all',
    filters.dayWindow !== 'full',
    filters.sortBy !== 'default',
    filters.rosterStanding !== 'active_in_period',
  ].filter(Boolean).length;

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    onSaveView(viewName.trim());
    setViewName('');
    setSavingView(false);
  };

  return (
    <section
      aria-label="Grid scope, filters, and saved views"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 flex flex-col gap-2 shrink-0"
    >
      {/* Primary Row: Scope Switcher + Search + Quick Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Unified Attendance Scope Switcher */}
          <div
            role="tablist"
            aria-label="Attendance group scope"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700"
          >
            {(
              [
                { id: 'staff', label: 'Staff' },
                { id: 'cl', label: 'Contract Labour' },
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
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative w-56 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={filters.search}
              onChange={(e) => onChange({ ...filters, search: e.target.value })}
              placeholder="Search ID, name, department (Ctrl+F)"
              aria-label="Search employees"
              className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => onChange({ ...filters, search: '' })}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400 tabular-nums hidden sm:inline">
            {filteredCount}/{totalCount} shown
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColumnsMenu((v) => !v)}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Columns</span>
            </button>
            {showColumnsMenu && (
              <div className="absolute right-0 mt-1 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg p-2.5 z-40 flex flex-col gap-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filters.showDeptCol}
                    onChange={(e) => onChange({ ...filters, showDeptCol: e.target.checked })}
                  />
                  <span>Show Dept / Contractor</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filters.showSupervisorCol}
                    onChange={(e) => onChange({ ...filters, showSupervisorCol: e.target.checked })}
                  />
                  <span>Show Supervisor</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filters.compactRows}
                    onChange={(e) => onChange({ ...filters, compactRows: e.target.checked })}
                  />
                  <span>Compact Row Height</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowColumnsMenu(false)}
                  className="mt-1 py-1 text-center rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Collapsible Facets & Saved Views */}
      {showAdvanced && (
        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.contractor}
              onChange={(e) => onChange({ ...filters, contractor: e.target.value })}
              aria-label="Filter by department or contractor"
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                onChange={(e) => onChange({ ...filters, supervisor: e.target.value })}
                aria-label="Filter by supervisor"
                className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
              onChange={(e) => onChange({ ...filters, statusFilter: e.target.value as StatusFilter })}
              aria-label="Filter by attendance status"
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="all">Any Status</option>
              <option value="present">Present on Day</option>
              <option value="leave">On Leave on Day</option>
              <option value="off">Comp Off on Day</option>
              <option value="ot">OT / Multi-Shift (Month)</option>
              <option value="missing_ot">Missing OT Hours</option>
              <option value="unmarked">Unmarked on Day</option>
            </select>

            <select
              value={filters.rosterStanding}
              onChange={(e) =>
                onChange({ ...filters, rosterStanding: e.target.value as FilterState['rosterStanding'] })
              }
              aria-label="Filter by employment standing"
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="active_in_period">Employed in Period</option>
              <option value="all">All History Roster</option>
              <option value="hold">On Hold Only</option>
              <option value="exited">Resigned / Terminated</option>
            </select>

            {(filters.statusFilter === 'present' ||
              filters.statusFilter === 'leave' ||
              filters.statusFilter === 'off' ||
              filters.statusFilter === 'unmarked') && (
              <select
                value={Math.min(filters.statusDay, daysInMonth)}
                onChange={(e) => onChange({ ...filters, statusDay: Number(e.target.value) })}
                aria-label="Day for status filter"
                className="h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
              onChange={(e) => onChange({ ...filters, dayWindow: e.target.value as DayWindow })}
              aria-label="Filter visible day range"
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="full">Full Month (1–{daysInMonth})</option>
              <option value="w1">Week 1 (1–7)</option>
              <option value="w2">Week 2 (8–14)</option>
              <option value="w3">Week 3 (15–21)</option>
              <option value="w4">Week 4–5 (22–{daysInMonth})</option>
              <option value="offdays">Sundays & Holidays</option>
            </select>

            <select
              value={filters.sortBy}
              onChange={(e) => onChange({ ...filters, sortBy: e.target.value as SortKey })}
              aria-label="Sort employees"
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="default">Sort: Default Order</option>
              <option value="id">Sort: Employee ID</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="present_desc">Sort: Present Days</option>
              <option value="ot_desc">Sort: OT Hours</option>
              <option value="leave_desc">Sort: Leave Days</option>
            </select>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...DEFAULT_FILTER_STATE,
                    showDeptCol: filters.showDeptCol,
                    showSupervisorCol: filters.showSupervisorCol,
                    compactRows: filters.compactRows,
                  })
                }
                className="h-8 px-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 mr-1">
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved Views:</span>
            </span>
            {savedViews.map((view) => (
              <div
                key={view.id}
                className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-950"
              >
                <button
                  type="button"
                  onClick={() => onApplyView(view)}
                  className="px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  {view.name}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteView(view.id)}
                  aria-label={`Delete view ${view.name}`}
                  className="px-1.5 py-1 text-slate-400 hover:text-rose-600 border-l border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}

            {savingView ? (
              <form onSubmit={handleSaveSubmit} className="inline-flex items-center gap-1">
                <input
                  autoFocus
                  type="text"
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder="View name..."
                  className="h-7 px-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded bg-blue-600 text-white font-medium cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setSavingView(false)}
                  className="h-7 px-2 text-slate-500 cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setSavingView(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Save Current View</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
