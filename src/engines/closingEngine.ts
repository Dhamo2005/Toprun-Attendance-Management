import type {
  CoffLedgerEntry,
  EmployeeLeaveRecord,
  EmployeeRow,
  MonthlyClosingMetrics,
  OtRecord,
  PeriodData,
  ShiftCode,
  SystemSettings,
} from '../types/attendance.ts';
import { formatIsoDate } from './calendarEngine.ts';
import { summarizeEmployeeCoffLedger } from './coffEngine.ts';
import { evaluateMonthlyOt } from './otEngine.ts';
import { calculateMonthlyWorkingHours } from './workingHoursEngine.ts';

export const MONTHLY_CLOSING_STEPS = [
  { step: 1, title: 'Check missing attendance', description: 'Verify working days have A/B/C/G or approved Leave.' },
  { step: 2, title: 'Validate attendance entries', description: 'Confirm zero syntax, rest, or hour anomalies.' },
  { step: 3, title: 'Review calendar & weekly-off assignments', description: 'Ensure holidays & weekly offs match factory roster.' },
  { step: 4, title: 'Review working-hour shortfalls', description: 'Inspect employees below scheduled net hours.' },
  { step: 5, title: 'Calculate additional working hours', description: 'Compute hours worked above scheduled shifts.' },
  { step: 6, title: 'Apply OT rules', description: 'Run daily, weekly, and cap policies cleanly.' },
  { step: 7, title: 'Review OT approvals', description: 'Resolve pending overtime records before payroll.' },
  { step: 8, title: 'Apply COFF eligibility rules', description: 'Evaluate compensatory off credits & expiries.' },
  { step: 9, title: 'Review leave & holiday work', description: 'Cross-check employee leaves and holiday duty.' },
  { step: 10, title: 'Generate monthly attendance summary', description: 'Freeze metrics for supervisor & HR audit.' },
  { step: 11, title: 'Obtain Supervisor & HR approval', description: 'Collect dual sign-off from authorized leads.' },
  { step: 12, title: 'Lock finalized month', description: 'Seal period against further edits unless reopened by Admin.' },
] as const;

export function calculateMonthlyClosingMetrics(params: {
  period: PeriodData;
  employees: EmployeeRow[];
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  settings: SystemSettings;
}): MonthlyClosingMetrics {
  const { period, employees, otRecords, leaveRecords, coffLedger, settings } = params;
  const periodOts = otRecords.filter((o) => o.periodKey === period.periodKey);
  const periodLeaves = leaveRecords.filter(
    (l) => l.periodKey === period.periodKey && l.status !== 'rejected'
  );
  const endDateStr = formatIsoDate(period.year, period.month, period.daysInMonth);

  let totalActualWorkingHours = 0;
  const shiftWorkingHours: Record<ShiftCode, number> = { A: 0, B: 0, C: 0, G: 0 };
  let scheduledWorkingHours = 0;
  let workingHourShortfall = 0;
  let additionalWorkingHours = 0;
  let potentialOtHours = 0;
  let approvedOtHours = 0;
  let otPaymentHours = 0;
  let coffEligibleHours = 0;
  let weeklyOffWorkHours = 0;
  let holidayWorkHours = 0;
  let absenceRecordsCount = 0;

  for (const emp of employees) {
    if (emp.doj && emp.doj > endDateStr) continue;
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

    totalActualWorkingHours += wh.netActualWorkingHours;
    shiftWorkingHours.A += wh.shiftHours.A;
    shiftWorkingHours.B += wh.shiftHours.B;
    shiftWorkingHours.C += wh.shiftHours.C;
    shiftWorkingHours.G += wh.shiftHours.G;
    scheduledWorkingHours += wh.scheduledHours;
    workingHourShortfall += wh.shortfallHours;
    additionalWorkingHours += wh.additionalWorkingHours;
    weeklyOffWorkHours += wh.weeklyOffWorkHours;
    holidayWorkHours += wh.holidayWorkHours;
    absenceRecordsCount += wh.unmarkedDays;

    potentialOtHours += ot.potentialOtHours;
    approvedOtHours += ot.approvedOtHours;
    otPaymentHours += ot.otPaymentHours;
    coffEligibleHours += ot.coffEligibleHours;
  }

  let coffCreditsEarned = 0;
  let coffUtilisedDays = 0;
  let remainingCoffBalance = 0;

  for (const emp of employees) {
    const summary = summarizeEmployeeCoffLedger(emp.id, coffLedger, settings.coffPolicy, endDateStr);
    remainingCoffBalance += summary.balanceDays;
  }
  for (const entry of coffLedger) {
    if (entry.periodKey === period.periodKey) {
      if (entry.type === 'earned') coffCreditsEarned += entry.credits;
      if (entry.type === 'utilised') coffUtilisedDays += Math.abs(entry.credits);
    }
  }

  const individualLeaveDays = periodLeaves.reduce(
    (sum, l) => sum + (l.duration === 'half' ? 0.5 : 1),
    0
  );

  return {
    totalActualWorkingHours: Number(totalActualWorkingHours.toFixed(1)),
    shiftWorkingHours: {
      A: Number(shiftWorkingHours.A.toFixed(1)),
      B: Number(shiftWorkingHours.B.toFixed(1)),
      C: Number(shiftWorkingHours.C.toFixed(1)),
      G: Number(shiftWorkingHours.G.toFixed(1)),
    },
    scheduledWorkingHours: Number(scheduledWorkingHours.toFixed(1)),
    workingHourShortfall: Number(workingHourShortfall.toFixed(1)),
    additionalWorkingHours: Number(additionalWorkingHours.toFixed(1)),
    potentialOtHours: Number(potentialOtHours.toFixed(1)),
    approvedOtHours: Number(approvedOtHours.toFixed(1)),
    otPaymentHours: Number(otPaymentHours.toFixed(1)),
    coffEligibleHours: Number(coffEligibleHours.toFixed(1)),
    coffCreditsEarned: Number(coffCreditsEarned.toFixed(2)),
    coffUtilisedDays: Number(coffUtilisedDays.toFixed(2)),
    remainingCoffBalance: Number(remainingCoffBalance.toFixed(2)),
    individualLeaveDays: Number(individualLeaveDays.toFixed(1)),
    absenceRecordsCount,
    weeklyOffWorkHours: Number(weeklyOffWorkHours.toFixed(1)),
    holidayWorkHours: Number(holidayWorkHours.toFixed(1)),
  };
}
