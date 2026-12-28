import React, { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { BottomMetricKey } from '../../types/attendance';

export interface DailyBottomSummaryRow {
  day: number;
  shiftA: number;
  shiftB: number;
  shiftC: number;
  shiftG: number;
  totalWorkforce: number;
  additionalHours: number;
}

interface GridBottomSummaryDrawerProps {
  visibleDays: number[];
  monthShort: string;
  dailySummaries: Map<number, DailyBottomSummaryRow>;
  visibleMetrics: BottomMetricKey[];
  onChangeVisibleMetrics: (next: BottomMetricKey[]) => void;
  onJumpToDay?: (day: number) => void;
  onClose: () => void;
}

const METRIC_META: {
  key: BottomMetricKey;
  label: string;
  colorClass: string;
  isHours?: boolean;
}[] = [
  { key: 'shiftA', label: 'Shift A Manpower', colorClass: 'text-[#0055B8] dark:text-sky-300' },
  { key: 'shiftB', label: 'Shift B Manpower', colorClass: 'text-amber-700 dark:text-amber-300' },
  { key: 'shiftC', label: 'Shift C Manpower', colorClass: 'text-violet-700 dark:text-violet-300' },
  { key: 'shiftG', label: 'Shift G Manpower', colorClass: 'text-emerald-700 dark:text-emerald-300' },
  { key: 'totalWorkforce', label: 'Total Workforce', colorClass: 'text-slate-900 dark:text-white' },
  {
    key: 'additionalHours',
    label: 'Additional Working Hrs',
    colorClass: 'text-teal-700 dark:text-teal-300',
    isHours: true,
  },
];

export function GridBottomSummaryDrawer({
  visibleDays,
  monthShort,
  dailySummaries,
  visibleMetrics,
  onChangeVisibleMetrics,
  onJumpToDay,
  onClose,
}: GridBottomSummaryDrawerProps) {
  const [showPicker, setShowPicker] = useState(false);

  const toggleMetric = (key: BottomMetricKey) => {
    const exists = visibleMetrics.includes(key);
    const next = exists
      ? visibleMetrics.filter((m) => m !== key)
      : [...visibleMetrics, key];
    if (next.length > 0) onChangeVisibleMetrics(next);
  };

  const activeRows = METRIC_META.filter((m) => visibleMetrics.includes(m.key));

  return (
    <div className="shrink-0 border-t border-black/10 dark:border-white/10 bg-white/85 dark:bg-slate-900/90 backdrop-blur-xl transition-all duration-200 select-none">
      {/* Header Bar */}
      <div className="h-8 px-3 sm:px-4 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-2 relative">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          <span>Shift-Wise & Workforce Daily Summary</span>
          <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
            ({visibleDays.length} days)
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPicker((v) => !v)}
            className="h-6 px-2 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Metrics</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse bottom summary"
            title="Collapse bottom summary"
            className="h-6 px-2 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Hide</span>
          </button>
        </div>

        {showPicker && (
          <div className="absolute right-3 bottom-9 z-40 w-56 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-black/10 dark:border-white/15 shadow-xl p-2 space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Displayed Metrics
            </div>
            {METRIC_META.map((m) => (
              <label
                key={m.key}
                className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[12px] text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={visibleMetrics.includes(m.key)}
                  onChange={() => toggleMetric(m.key)}
                  className="accent-[#007AFF]"
                />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Horizontal Matrix */}
      <div className="overflow-x-auto max-h-48">
        <table className="w-full border-collapse text-[11px] tabular-nums">
          <thead>
            <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-black/[0.06] dark:border-white/10">
              <th className="sticky left-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 px-3 py-1 text-left font-semibold text-slate-600 dark:text-slate-300 min-w-[165px]">
                Metric
              </th>
              {visibleDays.map((d) => (
                <th
                  key={d}
                  onClick={() => onJumpToDay?.(d)}
                  className="px-1.5 py-1 text-center font-mono font-medium text-slate-500 dark:text-slate-400 min-w-[40px] cursor-pointer hover:text-[#007AFF]"
                  title={`Scroll to ${d} ${monthShort}`}
                >
                  {d}
                </th>
              ))}
              <th className="sticky right-0 z-10 bg-slate-100/95 dark:bg-slate-900/95 px-3 py-1 text-right font-semibold text-slate-700 dark:text-slate-200 min-w-[68px]">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
            {activeRows.map((metric) => {
              let rowTotal = 0;
              for (const d of visibleDays) {
                rowTotal += dailySummaries.get(d)?.[metric.key] ?? 0;
              }
              return (
                <tr key={metric.key} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                  <td
                    className={`sticky left-0 z-10 bg-white/95 dark:bg-slate-900/95 px-3 py-1 font-medium ${metric.colorClass}`}
                  >
                    {metric.label}
                  </td>
                  {visibleDays.map((d) => {
                    const val = dailySummaries.get(d)?.[metric.key] ?? 0;
                    return (
                      <td
                        key={d}
                        className="px-1.5 py-1 text-center font-mono text-slate-700 dark:text-slate-200"
                      >
                        {metric.isHours ? (val > 0 ? val.toFixed(1) : '–') : val}
                      </td>
                    );
                  })}
                  <td className="sticky right-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 px-3 py-1 text-right font-mono font-semibold text-slate-900 dark:text-white">
                    {metric.isHours ? `${rowTotal.toFixed(1)}h` : rowTotal}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
