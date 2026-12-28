import React, { useMemo, useState } from 'react';
import { CalendarDays, Layers, Settings2, X } from 'lucide-react';
import { buildDayInformationList, getDayTypeLabel } from '../../engines/calendarEngine';
import type { CalendarDayType, EmployeeRow, SystemSettings } from '../../types/attendance';

interface DayInformationPanelProps {
  year: number;
  month: number;
  daysInMonth: number;
  settings: SystemSettings;
  filteredEmployees: EmployeeRow[];
  departmentFilter: string;
  legacyHolidays?: Record<number, string>;
  highlightedDay: number | null;
  onJumpToDay: (dayNum: number) => void;
  onOpenCalendarSettings?: () => void;
  onClose: () => void;
}

function getTypeAccentDot(dayType: CalendarDayType): string {
  switch (dayType) {
    case 'weekly_off':
      return 'bg-slate-400 dark:bg-slate-500';
    case 'public_holiday':
    case 'festival_holiday':
      return 'bg-amber-500';
    case 'maintenance':
    case 'shutdown':
      return 'bg-rose-500';
    case 'factory_leave':
    case 'special_holiday':
      return 'bg-[#007AFF]';
    default:
      return 'bg-teal-500';
  }
}

export function DayInformationPanel({
  year,
  month,
  daysInMonth,
  settings,
  filteredEmployees,
  departmentFilter,
  legacyHolidays,
  highlightedDay,
  onJumpToDay,
  onOpenCalendarSettings,
  onClose,
}: DayInformationPanelProps) {
  const [groupWeeklyOffs, setGroupWeeklyOffs] = useState(true);
  const [selectedDetailText, setSelectedDetailText] = useState<string>('');

  const { groupedItems, perDayEntries } = useMemo(
    () =>
      buildDayInformationList(year, month, daysInMonth, settings, {
        filteredEmployees,
        departmentFilter,
        legacyHolidays,
        groupRepeatingWeeklyOffs: groupWeeklyOffs,
      }),
    [year, month, daysInMonth, settings, filteredEmployees, departmentFilter, legacyHolidays, groupWeeklyOffs]
  );

  const monthShort = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'short' });

  return (
    <aside
      aria-label="Day Information calendar panel"
      className="w-60 xl:w-64 shrink-0 border-l border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl flex flex-col min-h-0 select-none"
    >
      {/* Fixed Panel Header */}
      <div className="h-10 px-3 border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <CalendarDays className="w-4 h-4 text-[#007AFF] shrink-0" />
          <span className="text-[12px] font-semibold text-slate-900 dark:text-white truncate">
            Day Information
          </span>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            ({perDayEntries.length})
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setGroupWeeklyOffs((v) => !v)}
            title={groupWeeklyOffs ? 'Show individual weekly-off dates' : 'Group repeating weekly offs'}
            aria-label="Toggle grouping of repeating weekly offs"
            className={`h-7 w-7 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
              groupWeeklyOffs
                ? 'bg-[#007AFF]/12 text-[#007AFF]'
                : 'text-slate-500 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
          </button>
          {onOpenCalendarSettings && (
            <button
              type="button"
              onClick={onOpenCalendarSettings}
              title="Configure calendar in Settings"
              aria-label="Configure calendar in Settings"
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Hide Day Information panel"
            aria-label="Hide Day Information panel"
            className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Independent Vertical Scroll Area */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {groupedItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/15 dark:border-white/15 p-3 text-center text-[12px] text-slate-500 dark:text-slate-400">
            No weekly offs or holidays configured for this view.
          </div>
        ) : (
          groupedItems.map((item) => {
            const isActiveDay =
              highlightedDay !== null && item.dates.includes(highlightedDay);
            return (
              <div
                key={item.id}
                className={`rounded-xl border p-2.5 transition-all duration-150 ${
                  isActiveDay
                    ? 'border-[#007AFF] bg-[#007AFF]/[0.07] dark:bg-[#007AFF]/15'
                    : 'border-black/[0.08] dark:border-white/10 bg-black/[0.015] dark:bg-white/[0.03] hover:bg-black/[0.035] dark:hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = item.dates[0];
                      if (target) {
                        onJumpToDay(target);
                        setSelectedDetailText(
                          `${item.title} (${getDayTypeLabel(item.dayType)})${
                            item.description ? ` — ${item.description}` : ''
                          }`
                        );
                      }
                    }}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${getTypeAccentDot(item.dayType)}`}
                      />
                      <span className="text-[12px] font-semibold text-slate-900 dark:text-white truncate">
                        {item.grouped
                          ? item.title
                          : `${item.dateLabel} – ${item.title}`}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{getDayTypeLabel(item.dayType)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.targetSummary || 'Factory-wide'}</span>
                    </div>
                    {item.description && (
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                        {item.description}
                      </div>
                    )}
                  </button>
                </div>

                {/* Date jump buttons when repeating weekly off entries are grouped */}
                {item.grouped && item.dates.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {item.dates.map((d) => {
                      const active = highlightedDay === d;
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            onJumpToDay(d);
                            setSelectedDetailText(
                              `${String(d).padStart(2, '0')} ${monthShort} – ${item.title}${
                                item.description ? ` (${item.description})` : ''
                              }`
                            );
                          }}
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#007AFF] border-[#007AFF] text-white'
                              : 'bg-white dark:bg-slate-900 border-black/10 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:border-[#007AFF]'
                          }`}
                        >
                          {String(d).padStart(2, '0')} {monthShort}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Selected Entry Footer Callout */}
      {selectedDetailText && (
        <div className="px-3 py-2 border-t border-black/[0.08] dark:border-white/10 bg-[#007AFF]/[0.05] text-[11px] text-slate-700 dark:text-slate-200 leading-snug shrink-0">
          {selectedDetailText}
        </div>
      )}
    </aside>
  );
}
