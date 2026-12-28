import React, { useEffect, useState } from 'react';
import { Check, ClockPlus, MessageSquarePlus, Trash2, X } from 'lucide-react';
import {
  SHIFT_ORDER,
  formatShiftDetails,
  getCellShiftDetails,
  validateAndNormalizeAttendance,
} from '../engines/attendanceParser';
import type {
  DailyShiftDetail,
  EmployeeRow,
  OtRecord,
  ShiftCode,
  ShiftConfig,
} from '../types/attendance';

interface TouchShiftSheetProps {
  employee: EmployeeRow;
  dayNum: number;
  dayName: string;
  monthShort: string;
  year: number;
  currentCode: string;
  currentShifts?: DailyShiftDetail[];
  currentRemark?: string;
  otRecords?: OtRecord[];
  shiftsConfig?: Record<ShiftCode, ShiftConfig>;
  canEdit: boolean;
  onSelectCode: (code: string) => void;
  onOpenOtPanel?: () => void;
  onOpenRemark: () => void;
  onOpenProfile: () => void;
  onClose: () => void;
}

const SHIFT_META: Record<ShiftCode, { sub: string; idleClass: string }> = {
  A: {
    sub: 'Shift A',
    idleClass:
      'bg-[#007AFF]/[0.08] text-[#0055B8] border-[#007AFF]/25 dark:bg-[#007AFF]/20 dark:text-sky-200 dark:border-[#007AFF]/35',
  },
  B: {
    sub: 'Shift B',
    idleClass:
      'bg-amber-500/[0.11] text-amber-900 border-amber-500/25 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/35',
  },
  C: {
    sub: 'Shift C',
    idleClass:
      'bg-violet-500/[0.11] text-violet-900 border-violet-500/25 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-500/35',
  },
  G: {
    sub: 'General',
    idleClass:
      'bg-emerald-500/[0.11] text-emerald-900 border-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/35',
  },
};

export function TouchShiftSheet({
  employee,
  dayNum,
  dayName,
  monthShort,
  year,
  currentCode,
  currentShifts,
  currentRemark,
  otRecords = [],
  shiftsConfig,
  canEdit,
  onSelectCode,
  onOpenOtPanel,
  onOpenRemark,
  onOpenProfile,
  onClose,
}: TouchShiftSheetProps) {
  const [selectedDetails, setSelectedDetails] = useState<DailyShiftDetail[]>(() =>
    getCellShiftDetails({ code: currentCode, shifts: currentShifts })
  );
  const [customDraft, setCustomDraft] = useState(currentCode);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setSelectedDetails(getCellShiftDetails({ code: currentCode, shifts: currentShifts }));
    setCustomDraft(currentCode);
    setErrorMsg('');
  }, [currentCode, currentShifts, employee.id, dayNum]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const toggleShift = (shift: ShiftCode) => {
    setErrorMsg('');
    setSelectedDetails((prev) => {
      const exists = prev.some((d) => d.shift === shift);
      const next = exists
        ? prev.filter((d) => d.shift !== shift)
        : [...prev, { shift }].sort(
            (a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift)
          );
      setCustomDraft(formatShiftDetails(next));
      return next;
    });
  };

  const updateShiftHours = (shift: ShiftCode, valStr: string) => {
    setErrorMsg('');
    const num = valStr.trim() === '' ? undefined : Number(valStr);
    setSelectedDetails((prev) => {
      const next = prev.map((d) =>
        d.shift === shift
          ? num !== undefined && Number.isFinite(num) && num > 0 && num <= 24
            ? { shift, actualHours: Number(num.toFixed(2)) }
            : { shift }
          : d
      );
      setCustomDraft(formatShiftDetails(next));
      return next;
    });
  };

  const handleSave = (e?: React.FormEvent) => {
    e?.preventDefault();
    const res = validateAndNormalizeAttendance(customDraft.trim() || formatShiftDetails(selectedDetails));
    if (!res.valid) {
      setErrorMsg(res.error || 'Invalid attendance entry.');
      return;
    }
    onSelectCode(res.canonicalCode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[68] flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Mark attendance for ${employee.name} on ${monthShort} ${dayNum}`}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/30 backdrop-blur-[2px]"
      />
      <div className="relative z-10 w-full md:max-w-sm rounded-t-2xl md:rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border-t md:border border-black/10 dark:border-white/15 shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] flex flex-col gap-3 antialiased">
        <div className="md:hidden -mt-1.5 mb-0.5 flex justify-center">
          <span className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        {/* Sheet Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenProfile();
              }}
              className="text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded"
            >
              <div className="text-[14px] font-semibold text-slate-900 dark:text-white group-hover:text-[#007AFF] truncate">
                {employee.name}
              </div>
              <div className="text-[12px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {employee.id} · {String(dayNum).padStart(2, '0')} {monthShort} {year} ({dayName})
              </div>
            </button>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenOtPanel && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOtPanel();
                }}
                aria-label="Open OT Details"
                className="h-9 px-2.5 inline-flex items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.03] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 text-[12px] font-medium cursor-pointer"
              >
                <ClockPlus className="w-4 h-4 text-[#007AFF]" />
                <span>OT{otRecords.length > 0 ? ` (${otRecords.length})` : ''}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRemark();
              }}
              aria-label="Add or edit remark"
              className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[12px] font-medium cursor-pointer ${
                currentRemark
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'border-black/10 dark:border-white/15 bg-black/[0.03] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200'
              }`}
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shift picker"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Strictly A, B, C, G Shift Multi-Select */}
        {canEdit ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              {SHIFT_ORDER.map((code) => {
                const isSelected = selectedDetails.some((d) => d.shift === code);
                const stdH = shiftsConfig?.[code]?.standardHours ?? 8;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleShift(code)}
                    className={`min-h-[52px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center transition-all duration-150 active:scale-95 touch-manipulation cursor-pointer ${
                      isSelected
                        ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-sm'
                        : SHIFT_META[code].idleClass
                    }`}
                  >
                    <span className="font-mono text-[14px] font-bold leading-tight">{code}</span>
                    <span
                      className={`text-[10px] leading-tight mt-0.5 tabular-nums ${
                        isSelected ? 'text-white/90' : 'opacity-80'
                      }`}
                    >
                      {stdH}h
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedDetails.length > 0 && (
              <div className="space-y-1.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.05] p-2.5 border border-black/[0.06] dark:border-white/10">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Actual working hours per shift
                </div>
                {selectedDetails.map((d) => (
                  <div key={d.shift} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Shift <span className="font-mono">{d.shift}</span>
                    </span>
                    <input
                      type="number"
                      min="0.5"
                      max="24"
                      step="0.5"
                      placeholder={`${shiftsConfig?.[d.shift]?.standardHours ?? 8}`}
                      value={d.actualHours ?? ''}
                      onChange={(e) => updateShiftHours(d.shift, e.target.value)}
                      className="w-20 h-9 px-2.5 text-right font-mono text-[13px] rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customDraft}
                  onChange={(e) => {
                    const upper = e.target.value.toUpperCase();
                    setCustomDraft(upper);
                    const res = validateAndNormalizeAttendance(upper);
                    if (res.valid) {
                      setErrorMsg('');
                      setSelectedDetails(res.shifts);
                    } else {
                      setErrorMsg(res.error || 'Invalid entry');
                    }
                  }}
                  placeholder="e.g. A, A:7, B,C, A:7,B:4"
                  aria-label="Shift code entry"
                  className="flex-1 h-10 px-3 text-[13px] font-mono font-semibold rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-slate-950/70 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSelectCode('');
                    onClose();
                  }}
                  aria-label="Clear shift code"
                  className="h-10 px-3 rounded-xl border border-rose-500/25 bg-rose-500/[0.08] text-rose-700 dark:text-rose-200 text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="submit"
                  disabled={Boolean(errorMsg)}
                  className="h-10 px-4 rounded-xl bg-[#007AFF] text-white text-[13px] font-semibold hover:bg-[#0066D6] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save</span>
                </button>
              </div>
              {errorMsg && (
                <div className="text-[11px] text-rose-600 dark:text-rose-400 leading-snug">
                  {errorMsg}
                </div>
              )}
            </form>
          </>
        ) : (
          <div className="py-3 text-center text-[13px] text-slate-600 dark:text-slate-300 bg-black/[0.03] dark:bg-white/[0.05] rounded-xl">
            Read-only mode ({currentCode || 'Unmarked'})
          </div>
        )}
      </div>
    </div>
  );
}
