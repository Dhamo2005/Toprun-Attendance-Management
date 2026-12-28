import React, { useEffect, useRef, useState } from 'react';
import { Check, MessageSquarePlus, Trash2, X } from 'lucide-react';
import {
  SHIFT_ORDER,
  formatShiftDetails,
  getCellShiftDetails,
  validateAndNormalizeAttendance,
} from '../../engines/attendanceParser';
import type {
  CellRecord,
  DailyShiftDetail,
  EmployeeRow,
  ShiftCode,
  ShiftConfig,
} from '../../types/attendance';

interface CellAttendancePopoverProps {
  anchorRect: DOMRect;
  employee: EmployeeRow;
  dayNum: number;
  monthShort: string;
  year: number;
  dayName: string;
  cell?: CellRecord;
  shiftsConfig: Record<ShiftCode, ShiftConfig>;
  canEdit: boolean;
  onSave: (code: string) => void;
  onOpenRemark: () => void;
  onClose: () => void;
}

export function CellAttendancePopover({
  anchorRect,
  employee,
  dayNum,
  monthShort,
  year,
  dayName,
  cell,
  shiftsConfig,
  canEdit,
  onSave,
  onOpenRemark,
  onClose,
}: CellAttendancePopoverProps) {
  const initialDetails = getCellShiftDetails(cell);
  const [selectedDetails, setSelectedDetails] = useState<DailyShiftDetail[]>(initialDetails);
  const [manualText, setManualText] = useState<string>(cell?.code ?? '');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const details = getCellShiftDetails(cell);
    setSelectedDetails(details);
    setManualText(cell?.code ?? '');
    setErrorMsg('');
  }, [cell, employee.id, dayNum]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [pos, setPos] = useState<{ top: number; left: number; width: number }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const width = Math.min(328, vw - 24);
    const idealLeft = anchorRect.left + anchorRect.width / 2 - width / 2;
    const left = Math.max(12, Math.min(idealLeft, vw - width - 12));
    const fitsBelow = anchorRect.bottom + 6 + 360 <= vh - 12;
    const top = fitsBelow
      ? anchorRect.bottom + 6
      : Math.max(12, anchorRect.top - 360 - 6);
    return { top, left, width };
  });

  React.useLayoutEffect(() => {
    if (isMobile) return;
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(328, vw - 24);
    const idealLeft = anchorRect.left + anchorRect.width / 2 - width / 2;
    const nextLeft = Math.max(12, Math.min(idealLeft, vw - width - 12));

    const popoverHeight = rect.height || 360;
    let nextTop: number;
    if (anchorRect.bottom + 6 + popoverHeight <= vh - 12) {
      nextTop = anchorRect.bottom + 6;
    } else if (anchorRect.top - 6 - popoverHeight >= 12) {
      nextTop = anchorRect.top - 6 - popoverHeight;
    } else {
      nextTop = Math.max(12, Math.min(anchorRect.bottom + 6, vh - popoverHeight - 12));
    }

    if (
      Math.abs(nextLeft - pos.left) > 1 ||
      Math.abs(nextTop - pos.top) > 1 ||
      Math.abs(width - pos.width) > 1
    ) {
      setPos({ top: nextTop, left: nextLeft, width });
    }
  }, [anchorRect, isMobile, pos.left, pos.top, pos.width]);

  const toggleShift = (shift: ShiftCode) => {
    if (!canEdit) return;
    setErrorMsg('');
    setSelectedDetails((prev) => {
      const exists = prev.some((d) => d.shift === shift);
      const next = exists
        ? prev.filter((d) => d.shift !== shift)
        : [...prev, { shift }].sort(
            (a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift)
          );
      setManualText(formatShiftDetails(next));
      return next;
    });
  };

  const updateShiftHours = (shift: ShiftCode, valStr: string) => {
    if (!canEdit) return;
    setErrorMsg('');
    const num = valStr.trim() === '' ? undefined : Number(valStr);
    if (num !== undefined && (!Number.isFinite(num) || num <= 0 || num > 24)) {
      setErrorMsg(`Shift ${shift} hours must be between 0.1 and 24.`);
    }
    setSelectedDetails((prev) => {
      const next = prev.map((d) =>
        d.shift === shift
          ? num !== undefined && Number.isFinite(num) && num > 0 && num <= 24
            ? { shift, actualHours: Number(num.toFixed(2)) }
            : { shift }
          : d
      );
      setManualText(formatShiftDetails(next));
      return next;
    });
  };

  const handleManualChange = (raw: string) => {
    const upper = raw.toUpperCase();
    setManualText(upper);
    const res = validateAndNormalizeAttendance(upper);
    if (res.valid) {
      setErrorMsg('');
      setSelectedDetails(res.shifts);
    } else {
      setErrorMsg(res.error || 'Invalid entry');
    }
  };

  const previewCode = formatShiftDetails(selectedDetails);

  const handleApply = () => {
    if (!canEdit) return;
    const res = validateAndNormalizeAttendance(manualText.trim() || previewCode);
    if (!res.valid) {
      setErrorMsg(res.error || 'Invalid attendance entry.');
      return;
    }
    onSave(res.canonicalCode);
    onClose();
  };

  const handleClear = () => {
    if (!canEdit) return;
    onSave('');
    onClose();
  };

  return (
    <>
      {isMobile && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 bg-black/40 backdrop-blur-[2px] z-[49]"
        />
      )}
      <div
        ref={boxRef}
        style={
          isMobile
            ? { maxHeight: '85dvh' }
            : { top: pos.top, left: pos.left, width: pos.width, maxHeight: 'calc(100vh - 24px)' }
        }
        role="dialog"
        aria-label={`Edit shift attendance for ${employee.name}`}
        className={
          isMobile
            ? 'fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border-t border-black/10 dark:border-white/15 shadow-[0_-12px_40px_rgba(0,0,0,0.22)] p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col gap-3 overflow-y-auto antialiased'
            : 'fixed z-50 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-black/10 dark:border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.16)] p-3.5 flex flex-col gap-3 overflow-y-auto antialiased'
        }
      >
        {isMobile && (
          <div className="-mt-1 mb-0.5 flex justify-center shrink-0">
            <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
          </div>
        )}
        {/* Header */}
        <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
            {employee.name}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {employee.id} · {String(dayNum).padStart(2, '0')} {monthShort} {year} ({dayName})
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenRemark();
            }}
            title="Add or edit note"
            aria-label="Add or edit note"
            className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 border cursor-pointer ${
              cell?.remark
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'border-black/10 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Note</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4 Shift Selectors (A, B, C, G ONLY) */}
      <div>
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5 flex items-center justify-between">
          <span>Shifts Worked (multi-select)</span>
          <span className="font-mono text-[11px] font-semibold text-[#007AFF]">
            {previewCode || 'Unmarked'}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {SHIFT_ORDER.map((code) => {
            const cfg = shiftsConfig[code];
            const active = selectedDetails.some((d) => d.shift === code);
            if (!cfg?.isActive && !active) return null;
            return (
              <button
                key={code}
                type="button"
                disabled={!canEdit}
                onClick={() => toggleShift(code)}
                className={`py-2 px-1 rounded-xl border text-center transition-all duration-150 cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[#007AFF] border-[#007AFF] text-white shadow-sm'
                    : 'bg-black/[0.03] dark:bg-white/[0.06] border-black/10 dark:border-white/15 text-slate-800 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.12]'
                }`}
              >
                <div className="font-mono text-[13px] font-bold leading-none">{code}</div>
                <div
                  className={`text-[10px] mt-1 tabular-nums leading-none ${
                    active ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {cfg?.standardHours ?? 8}h
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-Shift Actual Working Hours */}
      {selectedDetails.length > 0 && (
        <div className="space-y-1.5 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] p-2 border border-black/[0.06] dark:border-white/10">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Actual working hours (leave blank for standard)
          </div>
          {selectedDetails.map((d) => {
            const std = shiftsConfig[d.shift]?.standardHours ?? 8;
            return (
              <div key={d.shift} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Shift <span className="font-mono font-bold">{d.shift}</span>{' '}
                  <span className="text-[11px] text-slate-400">({shiftsConfig[d.shift]?.startTime}–{shiftsConfig[d.shift]?.endTime})</span>
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min="0.5"
                    max="24"
                    step="0.5"
                    disabled={!canEdit}
                    placeholder={`${std}`}
                    value={d.actualHours ?? ''}
                    onChange={(e) => updateShiftHours(d.shift, e.target.value)}
                    aria-label={`Shift ${d.shift} actual hours`}
                    className="w-16 h-7 px-2 text-right font-mono text-[12px] tabular-nums rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  <span className="text-[11px] text-slate-500">h</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Direct Syntax Entry (supports keyboard workflows like A:7,B:4) */}
      <div>
        <input
          type="text"
          disabled={!canEdit}
          value={manualText}
          onChange={(e) => handleManualChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApply();
            }
          }}
          placeholder="Type A, B, C, G, A:7, or A:7,B:4"
          aria-label="Direct shift entry"
          className="w-full h-8 px-2.5 text-[12px] font-mono rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
        />
        {errorMsg ? (
          <div className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400 leading-snug">
            {errorMsg}
          </div>
        ) : (
          <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
            Blank = unrecorded. Use the cell clock icon for Overtime.
          </div>
        )}
      </div>

      {/* Footer Actions */}
      {canEdit ? (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/[0.06] dark:border-white/10">
          <button
            type="button"
            onClick={handleClear}
            className="h-8 px-2.5 rounded-lg text-[12px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            disabled={Boolean(errorMsg)}
            onClick={handleApply}
            className="h-8 px-3.5 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply</span>
          </button>
        </div>
      ) : (
        <div className="text-[11px] text-center text-slate-500 dark:text-slate-400 py-1">
          Read-only view
        </div>
      )}
    </div>
    </>
  );
}
