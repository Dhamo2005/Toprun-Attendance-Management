import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClockPlus, Edit3, Plus, Trash2, X, XCircle } from 'lucide-react';
import { computeOtMinutesFromTimes, computeOtRecordTotalHours } from '../../engines/otEngine';
import type {
  EmployeeRow,
  OtRecord,
  OtShiftOption,
  ShiftCode,
} from '../../types/attendance';

interface OtDetailsPopoverProps {
  anchorRect: DOMRect;
  employee: EmployeeRow;
  dayNum: number;
  dayName: string;
  monthShort: string;
  year: number;
  recordedShifts: ShiftCode[];
  records: OtRecord[];
  otReasons: string[];
  canEdit: boolean;
  canApprove: boolean;
  onAddOt: (payload: {
    otShift: OtShiftOption;
    hours: number;
    minutes: number;
    startTime?: string;
    endTime?: string;
    reason: string;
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
  onClose: () => void;
}

const OT_SHIFT_CHOICES: { value: OtShiftOption; label: string }[] = [
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'C', label: 'C' },
  { value: 'G', label: 'G' },
  { value: 'EXTRA', label: 'Extra Shift' },
];

export function OtDetailsPopover({
  anchorRect,
  employee,
  dayNum,
  dayName,
  monthShort,
  year,
  recordedShifts,
  records,
  otReasons,
  canEdit,
  canApprove,
  onAddOt,
  onUpdateOt,
  onDeleteOt,
  onApproveOt,
  onClose,
}: OtDetailsPopoverProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [otShift, setOtShift] = useState<OtShiftOption | ''>('');
  const [hours, setHours] = useState<number>(2);
  const [minutes, setMinutes] = useState<number>(0);
  const [startTime, setStartTime] = useState<string>('');
  const [endTime, setEndTime] = useState<string>('');
  const [reason, setReason] = useState<string>(otReasons[0] ?? 'Production requirement');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const panelRef = useRef<HTMLDivElement>(null);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [pos, setPos] = useState<{ top: number; left: number; width: number }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const w = Math.min(380, vw - 24);
    const idealLeft = anchorRect.left + anchorRect.width / 2 - w / 2;
    const left = Math.max(12, Math.min(idealLeft, vw - w - 12));
    const fitsBelow = anchorRect.bottom + 8 + 480 <= vh - 12;
    const top = fitsBelow
      ? anchorRect.bottom + 8
      : Math.max(12, anchorRect.top - 480 - 8);
    return { top, left, width: w };
  });

  React.useLayoutEffect(() => {
    if (isMobile) return;
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(380, vw - 24);

    const idealLeft = anchorRect.left + anchorRect.width / 2 - w / 2;
    const nextLeft = Math.max(12, Math.min(idealLeft, vw - w - 12));

    const popoverHeight = rect.height || 480;
    let nextTop: number;
    if (anchorRect.bottom + 8 + popoverHeight <= vh - 12) {
      nextTop = anchorRect.bottom + 8;
    } else if (anchorRect.top - 8 - popoverHeight >= 12) {
      nextTop = anchorRect.top - 8 - popoverHeight;
    } else {
      nextTop = Math.max(12, Math.min(anchorRect.bottom + 8, vh - popoverHeight - 12));
    }

    if (
      Math.abs(nextLeft - pos.left) > 1 ||
      Math.abs(nextTop - pos.top) > 1 ||
      Math.abs(w - pos.width) > 1
    ) {
      setPos({ top: nextTop, left: nextLeft, width: w });
    }
  }, [anchorRect, isMobile, pos.left, pos.top, pos.width]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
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

  const handleTimeChange = (nextStart: string, nextEnd: string) => {
    setStartTime(nextStart);
    setEndTime(nextEnd);
    const diffMins = computeOtMinutesFromTimes(nextStart, nextEnd);
    if (diffMins !== null && diffMins > 0) {
      setHours(Math.floor(diffMins / 60));
      setMinutes(diffMins % 60);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setOtShift('');
    setHours(2);
    setMinutes(0);
    setStartTime('');
    setEndTime('');
    setReason(otReasons[0] ?? 'Production requirement');
    setErrorMsg('');
  };

  const startEditing = (rec: OtRecord) => {
    setEditingId(rec.id);
    setOtShift(rec.otShift);
    setHours(rec.hours);
    setMinutes(rec.minutes);
    setStartTime(rec.startTime ?? '');
    setEndTime(rec.endTime ?? '');
    setReason(rec.reason);
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otShift) {
      setErrorMsg('Explicitly select which shift this OT belongs to (A, B, C, G, or Extra Shift).');
      return;
    }
    const total = computeOtRecordTotalHours(hours, minutes);
    if (total <= 0 || total > 24) {
      setErrorMsg('Enter OT hours/minutes greater than 0 and up to 24h.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    const res = editingId
      ? await onUpdateOt(editingId, { otShift, hours, minutes, startTime, endTime, reason })
      : await onAddOt({ otShift, hours, minutes, startTime, endTime, reason });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not save OT record.');
      return;
    }
    resetForm();
  };

  const totalRecorded = records.reduce((s, r) => s + (r.totalHours || 0), 0);

  return (
    <>
      {/* Semi-transparent backdrop on both mobile and tablet to prevent misclicks */}
      {isMobile && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 bg-black/40 backdrop-blur-[2px] z-[49] animate-fade-in"
        />
      )}
      <div
        ref={panelRef}
        style={
          isMobile
            ? { maxHeight: '88dvh' }
            : { top: pos.top, left: pos.left, width: pos.width, maxHeight: 'calc(100vh - 24px)' }
        }
        role="dialog"
        aria-label={`OT Details for ${employee.name}`}
        className={
          isMobile
            ? 'fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border-t border-black/10 dark:border-white/15 shadow-[0_-12px_40px_rgba(0,0,0,0.22)] p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col gap-3 overflow-y-auto antialiased'
            : 'fixed z-50 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-black/10 dark:border-white/15 shadow-[0_18px_46px_rgba(0,0,0,0.18)] p-4 flex flex-col gap-3 overflow-y-auto antialiased'
        }
      >
      {/* Mobile Drawer Handle */}
      {isMobile && (
        <div className="-mt-1 mb-0.5 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/20" />
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 dark:text-white">
            <ClockPlus className="w-4 h-4 text-[#007AFF] shrink-0" />
            <span className="truncate">OT Details · {employee.name}</span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {employee.id} · {String(dayNum).padStart(2, '0')} {monthShort} {year} ({dayName}) ·{' '}
            {recordedShifts.length > 0 ? `Shifts: ${recordedShifts.join(',')}` : 'No shift marked'}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close OT panel"
          className="h-8 w-8 sm:h-7 sm:w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0 touch-manipulation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Existing OT Entries */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Recorded OT Entries ({records.length})</span>
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
            Total {totalRecorded.toFixed(1)}h
          </span>
        </div>

        {records.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/15 dark:border-white/15 py-2.5 px-3 text-[12px] text-slate-500 dark:text-slate-400 text-center">
            No overtime logged for this date yet.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-black/10 dark:border-white/12 bg-black/[0.025] dark:bg-white/[0.04] px-2.5 py-2 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-900 dark:text-white">
                    <span className="font-mono tabular-nums">{rec.totalHours}h</span>
                    <span className="text-slate-400">·</span>
                    <span>{rec.otShift === 'EXTRA' ? 'Extra Shift' : `Shift ${rec.otShift}`}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`text-[11px] font-medium ${
                        rec.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : rec.status === 'rejected'
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {rec.status === 'approved'
                        ? 'Approved'
                        : rec.status === 'rejected'
                        ? 'Rejected'
                        : 'Pending'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {rec.reason}
                    {rec.startTime && rec.endTime ? ` (${rec.startTime}–${rec.endTime})` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {canApprove && rec.status !== 'approved' && (
                    <button
                      type="button"
                      onClick={() => void onApproveOt(rec.id, 'approved')}
                      title="Approve OT"
                      aria-label="Approve OT"
                      className="h-6 w-6 rounded-md inline-flex items-center justify-center text-emerald-600 hover:bg-emerald-500/15 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canApprove && rec.status !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => void onApproveOt(rec.id, 'rejected')}
                      title="Reject OT"
                      aria-label="Reject OT"
                      className="h-6 w-6 rounded-md inline-flex items-center justify-center text-rose-600 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditing(rec)}
                        title="Edit OT"
                        aria-label="Edit OT"
                        className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteOt(rec.id)}
                        title="Delete OT"
                        aria-label="Delete OT"
                        className="h-6 w-6 rounded-md inline-flex items-center justify-center text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit OT Form */}
      {canEdit && (
        <form
          onSubmit={handleSubmit}
          className="pt-2.5 border-t border-black/[0.08] dark:border-white/10 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {editingId ? 'Edit OT Record' : 'Add Independent OT Entry'}
            </span>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] text-[#007AFF] hover:underline cursor-pointer"
              >
                Cancel edit
              </button>
            )}
          </div>

          {/* Explicit OT Shift Attribution */}
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              OT Shift Attribution (required)
            </div>
            <div className="grid grid-cols-5 gap-1">
              {OT_SHIFT_CHOICES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setOtShift(opt.value);
                    setErrorMsg('');
                  }}
                  className={`h-8 px-0.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer truncate touch-manipulation ${
                    otShift === opt.value
                      ? 'bg-[#007AFF] border-[#007AFF] text-white shadow-sm'
                      : 'bg-black/[0.03] dark:bg-white/[0.06] border-black/10 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-black/[0.07]'
                  }`}
                >
                  {opt.value === 'EXTRA' ? (
                    <>
                      <span className="hidden sm:inline">Extra Shift</span>
                      <span className="sm:hidden">Extra</span>
                    </>
                  ) : (
                    opt.label
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Hours + Minutes + Quick Presets */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">OT Hours</span>
              <input
                type="number"
                min={0}
                max={24}
                value={hours}
                onChange={(e) => setHours(Math.max(0, Math.min(24, Number(e.target.value) || 0)))}
                className="mt-0.5 w-full h-8 px-2.5 text-[12px] font-mono tabular-nums rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">OT Minutes</span>
              <input
                type="number"
                min={0}
                max={59}
                step={5}
                value={minutes}
                onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                className="mt-0.5 w-full h-8 px-2.5 text-[12px] font-mono tabular-nums rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </label>
          </div>

          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 8].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHours(h);
                  setMinutes(0);
                }}
                className="flex-1 h-7 rounded-md border border-black/10 dark:border-white/15 text-[11px] font-mono font-medium text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                {h}h
              </button>
            ))}
          </div>

          {/* Optional Start / End Time */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Start (optional)</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => handleTimeChange(e.target.value, endTime)}
                className="mt-0.5 w-full h-8 px-2 text-[12px] font-mono rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">End (optional)</span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => handleTimeChange(startTime, e.target.value)}
                className="mt-0.5 w-full h-8 px-2 text-[12px] font-mono rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </label>
          </div>

          {/* Configurable OT Reason */}
          <label className="block">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">OT Reason</span>
            <select
              value={otReasons.includes(reason) ? reason : '__custom'}
              onChange={(e) => {
                if (e.target.value !== '__custom') setReason(e.target.value);
              }}
              className="mt-0.5 w-full h-8 px-2 text-[12px] rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              {otReasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              {!otReasons.includes(reason) && <option value="__custom">{reason}</option>}
            </select>
          </label>

          {errorMsg && (
            <div className="text-[11px] text-rose-600 dark:text-rose-400 leading-snug">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-9 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{busy ? 'Saving...' : editingId ? 'Update OT Entry' : 'Save OT Entry'}</span>
          </button>
        </form>
      )}
    </div>
    </>
  );
}
