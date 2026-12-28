import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import {
  calculateMonthlyClosingMetrics,
  MONTHLY_CLOSING_STEPS,
} from '../../engines/closingEngine';
import { getCoffBalanceMap } from '../../engines/coffEngine';
import { formatIsoDate } from '../../engines/calendarEngine';
import { evaluateMonthlyOt } from '../../engines/otEngine';
import { calculateMonthlyWorkingHours } from '../../engines/workingHoursEngine';
import type {
  Category,
  CoffLedgerEntry,
  EmployeeLeaveRecord,
  EmployeeRow,
  MonthlyClosingRecord,
  OtRecord,
  PeriodData,
  SystemSettings,
  UserRole,
} from '../../types/attendance';
import { downloadExcelWorkbook } from '../../utils/exportUtils';

interface MonthlyClosingViewProps {
  period: PeriodData;
  employees: EmployeeRow[];
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  settings: SystemSettings;
  closing?: MonthlyClosingRecord;
  operatorRole: UserRole;
  onUpdateClosingWorkflow: (payload: {
    action: 'toggle_step' | 'approve_supervisor' | 'approve_hr' | 'lock' | 'reopen';
    step?: number;
    note?: string;
    reason?: string;
    snapshotMetrics?: ReturnType<typeof calculateMonthlyClosingMetrics>;
    periodKey?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onApproveOt: (
    id: string,
    status: 'approved' | 'rejected' | 'pending'
  ) => Promise<{ ok: boolean; error?: string }>;
  onJumpToGridCell: (category: Category, empId: string, dayIdx: number) => void;
}

export function MonthlyClosingView({
  period,
  employees,
  otRecords,
  leaveRecords,
  coffLedger,
  settings,
  closing,
  operatorRole,
  onUpdateClosingWorkflow,
  onApproveOt,
  onJumpToGridCell,
}: MonthlyClosingViewProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const metrics = useMemo(
    () =>
      calculateMonthlyClosingMetrics({
        period,
        employees,
        otRecords,
        leaveRecords,
        coffLedger,
        settings,
      }),
    [coffLedger, employees, leaveRecords, otRecords, period, settings]
  );

  const pendingOts = useMemo(
    () => otRecords.filter((o) => o.periodKey === period.periodKey && o.status === 'pending'),
    [otRecords, period.periodKey]
  );

  const completedSteps = closing?.completedSteps ?? [];
  const canSignSupervisor = settings.approvalSettings.monthlyApprovalRoles.includes(operatorRole) || operatorRole === 'supervisor';
  const canSignHr = operatorRole === 'admin' || operatorRole === 'hr';
  const canLock = settings.approvalSettings.monthLockRoles.includes(operatorRole);
  const canReopen = settings.approvalSettings.monthReopenRoles.includes(operatorRole);

  const runAction = async (payload: Parameters<typeof onUpdateClosingWorkflow>[0]) => {
    setBusy(true);
    setFeedback(null);
    const res = await onUpdateClosingWorkflow({
      ...payload,
      snapshotMetrics: metrics,
      periodKey: period.periodKey,
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error || 'Closing action failed.' });
    } else {
      setFeedback({ kind: 'ok', text: `Closing workflow updated (${payload.action}).` });
    }
  };

  const exportPayrollWorkbook = async () => {
    const endDateStr = formatIsoDate(period.year, period.month, period.daysInMonth);
    const coffMap = getCoffBalanceMap(employees, settings, coffLedger, endDateStr);
    const periodOts = otRecords.filter((o) => o.periodKey === period.periodKey);
    const periodLeaves = leaveRecords.filter(
      (l) => l.periodKey === period.periodKey && l.status !== 'rejected'
    );

    const payrollRows = employees.map((emp) => {
      const row = period.cells[emp.id] ?? [];
      const wh = calculateMonthlyWorkingHours(
        emp,
        row,
        period.year,
        period.month,
        period.daysInMonth,
        settings,
        period.holidays
      );
      const empOts = periodOts.filter((o) => o.empId === emp.id);
      const ot = evaluateMonthlyOt(
        emp,
        row,
        empOts,
        period.year,
        period.month,
        period.daysInMonth,
        settings,
        period.holidays
      );
      const lvDays = periodLeaves
        .filter((l) => l.empId === emp.id)
        .reduce((s, l) => s + (l.duration === 'half' ? 0.5 : 1), 0);
      const coffBal = coffMap.get(emp.id)?.balanceDays ?? 0;

      return [
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        wh.presentDays,
        wh.scheduledHours,
        wh.grossAttendanceHours,
        wh.netActualWorkingHours,
        wh.shortfallHours,
        wh.additionalWorkingHours,
        ot.approvedOtHours,
        ot.pendingOtHours,
        ot.otPaymentHours,
        ot.coffEligibleHours,
        lvDays,
        coffBal,
      ];
    });

    await downloadExcelWorkbook(`payroll-closing-${period.periodKey}.xlsx`, [
      {
        title: 'Payroll Summary',
        headers: [
          'ID',
          'Name',
          'Category',
          'Department',
          'Present Days',
          'Scheduled Hrs',
          'Attendance Hrs',
          'Net Working Hrs',
          'Shortfall Hrs',
          'Additional Hrs',
          'Approved OT Hrs',
          'Pending OT Hrs',
          'OT Payment Hrs',
          'COFF Eligible Hrs',
          'Leave Days',
          'COFF Balance (d)',
        ],
        rows: payrollRows,
        stickyColumnsCount: 2,
      },
      {
        title: 'OT Records',
        headers: ['Emp ID', 'Day', 'OT Shift', 'Duration (h)', 'Reason', 'Status', 'Approved By'],
        rows: periodOts.map((o) => [
          o.empId,
          o.dayIdx + 1,
          o.otShift,
          o.totalHours,
          o.reason,
          o.status,
          o.approvedBy ?? '',
        ]),
      },
      {
        title: 'Leaves',
        headers: ['Emp ID', 'Day', 'Type', 'Duration', 'Reason', 'Status'],
        rows: periodLeaves.map((l) => [
          l.empId,
          l.dayIdx + 1,
          l.leaveType,
          l.duration,
          l.reason ?? '',
          l.status,
        ]),
      },
      {
        title: 'COFF Ledger',
        headers: ['Emp ID', 'Date', 'Type', 'Hours', 'Credits', 'Reason'],
        rows: coffLedger
          .filter((c) => c.periodKey === period.periodKey)
          .map((c) => [c.empId, c.date, c.type, c.hours, c.credits, c.reason]),
      },
    ]);
  };

  const kpiCards = [
    { label: 'Actual Working Hrs', val: `${metrics.totalActualWorkingHours}h`, sub: `vs ${metrics.scheduledWorkingHours}h scheduled` },
    { label: 'Shift A / B / C / G Hrs', val: `${metrics.shiftWorkingHours.A}/${metrics.shiftWorkingHours.B}/${metrics.shiftWorkingHours.C}/${metrics.shiftWorkingHours.G}`, sub: 'Net hours per shift' },
    { label: 'Shortfall / Additional', val: `-${metrics.workingHourShortfall}h / +${metrics.additionalWorkingHours}h`, sub: 'Net balance variance' },
    { label: 'OT Potential / Approved', val: `${metrics.potentialOtHours}h / ${metrics.approvedOtHours}h`, sub: `Pay: ${metrics.otPaymentHours}h · COFF: ${metrics.coffEligibleHours}h` },
    { label: 'COFF Earned / Utilised', val: `+${metrics.coffCreditsEarned}d / -${metrics.coffUtilisedDays}d`, sub: `Remaining pool: ${metrics.remainingCoffBalance}d` },
    { label: 'Leaves & Unmarked', val: `${metrics.individualLeaveDays}d / ${metrics.absenceRecordsCount}`, sub: `WO work ${metrics.weeklyOffWorkHours}h · Hol ${metrics.holidayWorkHours}h` },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-4 pb-6 text-xs">
      {/* Header Banner */}
      <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Monthly Closing & Payroll Sign-Off · {period.label}
            </h2>
            <span
              className={`font-mono font-semibold uppercase text-[11px] ${
                period.locked
                  ? 'text-amber-600 dark:text-amber-400'
                  : closing?.hrApproval
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[#007AFF]'
              }`}
            >
              {period.locked ? 'Locked' : closing?.status?.replace('_', ' ') ?? 'Open'}
            </span>
          </div>
          <p className="text-slate-500 dark:text-slate-400">
            Verify attendance, resolve pending OT approvals, apply COFF conversions, obtain dual sign-off, and export payroll sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void exportPayrollWorkbook()}
            className="h-8 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-800 hover:bg-black/5 inline-flex items-center gap-1.5 font-medium cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Payroll Export (.xlsx)</span>
          </button>
          {period.locked ? (
            canReopen && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowReopenModal(true)}
                className="h-8 px-3.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Reopen Month</span>
              </button>
            )
          ) : (
            canLock && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction({ action: 'lock', note: approvalNote })}
                className="h-8 px-3.5 rounded-lg bg-[#007AFF] text-white font-semibold hover:bg-[#0066D6] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Finalize & Lock Month</span>
              </button>
            )
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-2 rounded-xl border font-medium ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 16 Metrics KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 tabular-nums">
        {kpiCards.map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{c.label}</div>
            <div className="text-lg font-bold font-mono mt-1 text-slate-900 dark:text-white">{c.val}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* 12-Step Checklist */}
        <section className="xl:col-span-2 rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">12-Step Closing Checklist ({completedSteps.length}/12)</h3>
            <div className="w-32 h-2 rounded-full bg-black/[0.06] dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#007AFF] transition-all"
                style={{ width: `${Math.round((completedSteps.length / 12) * 100)}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {MONTHLY_CLOSING_STEPS.map((item) => {
              const done = completedSteps.includes(item.step);
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={period.locked || busy}
                  onClick={() => void runAction({ action: 'toggle_step', step: item.step })}
                  className={`p-2.5 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer disabled:opacity-60 ${
                    done
                      ? 'border-emerald-300/70 dark:border-emerald-800 bg-emerald-500/[0.06]'
                      : 'border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {item.step}. {item.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Sign-offs & Pending OT Queue */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#007AFF]" />
              <span>Supervisor & HR Approvals</span>
            </h3>
            <input
              type="text"
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Sign-off note (optional)..."
              className="w-full h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-slate-950"
            />
            <div className="space-y-2">
              <div className="p-2.5 rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">Supervisor Sign-Off</div>
                  <div className="text-[11px] text-slate-500">
                    {closing?.supervisorApproval
                      ? `Approved by ${closing.supervisorApproval.by}`
                      : 'Pending signature'}
                  </div>
                </div>
                {canSignSupervisor && !period.locked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction({ action: 'approve_supervisor', note: approvalNote })}
                    className="h-7 px-2.5 rounded-lg bg-[#007AFF] text-white font-medium cursor-pointer"
                  >
                    Approve
                  </button>
                )}
              </div>

              <div className="p-2.5 rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">HR / Admin Sign-Off</div>
                  <div className="text-[11px] text-slate-500">
                    {closing?.hrApproval ? `Approved by ${closing.hrApproval.by}` : 'Pending signature'}
                  </div>
                </div>
                {canSignHr && !period.locked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction({ action: 'approve_hr', note: approvalNote })}
                    className="h-7 px-2.5 rounded-lg bg-emerald-600 text-white font-medium cursor-pointer"
                  >
                    Approve
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-4 space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-amber-500" />
              <span>Pending OT Approvals ({pendingOts.length})</span>
            </h3>
            {pendingOts.length === 0 ? (
              <p className="text-slate-500">All overtime entries for {period.label} are resolved.</p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/10">
                {pendingOts.map((ot) => {
                  const emp = employees.find((e) => e.id === ot.empId);
                  return (
                    <div key={ot.id} className="py-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          emp && onJumpToGridCell(emp.category, emp.id, ot.dayIdx)
                        }
                        className="text-left min-w-0 cursor-pointer hover:underline"
                      >
                        <div className="font-semibold truncate">
                          {ot.empId} · Day {ot.dayIdx + 1} · {ot.totalHours}h ({ot.otShift})
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{ot.reason}</div>
                      </button>
                      {canSignHr && !period.locked && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void onApproveOt(ot.id, 'approved')}
                            className="h-6 px-2 rounded bg-emerald-600 text-white font-medium cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void onApproveOt(ot.id, 'rejected')}
                            className="h-6 px-2 rounded bg-rose-600 text-white font-medium cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Reopen Modal */}
      {showReopenModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Reopen Locked Period ({period.label})</h4>
              <button type="button" onClick={() => setShowReopenModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-500">
              Reopening allows attendance, leave, and OT modifications again. Provide an audit reason:
            </p>
            <textarea
              rows={3}
              required
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="e.g. Late OT correction approved by Plant Head"
              className="w-full p-2.5 rounded-xl border border-black/10 dark:border-white/15 bg-slate-50 dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="h-8 px-3 rounded-lg border border-black/10 dark:border-white/15 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busy || (settings.approvalSettings.requireReasonOnReopen && !reopenReason.trim())
                }
                onClick={async () => {
                  await runAction({ action: 'reopen', reason: reopenReason.trim() });
                  setShowReopenModal(false);
                  setReopenReason('');
                }}
                className="h-8 px-3.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Confirm Reopen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
