import type {
  CellRecord,
  EmployeeRow,
  OtPolicy,
  OtRecord,
  SystemSettings,
} from '../types/attendance.ts';
import { formatIsoDate, resolveDayCalendar } from './calendarEngine.ts';
import {
  calculateDailyWorkingHours,
  resolveEmployeePolicies,
  roundHours,
} from './workingHoursEngine.ts';

export interface MonthlyOtCalculationSummary {
  potentialOtHours: number;
  eligibleOtHours: number;
  cappedOtHours: number;
  explicitRecordedTotalHours: number;
  approvedOtHours: number;
  pendingOtHours: number;
  rejectedOtHours: number;
  otPaymentHours: number;
  coffEligibleHours: number;
  exceedsMonthlyWarning: boolean;
  warningReasons: string[];
}

export function computeOtRecordTotalHours(hours: number, minutes: number): number {
  const safeH = Math.max(0, Number(hours) || 0);
  const safeM = Math.max(0, Math.min(59, Number(minutes) || 0));
  return Number((safeH + safeM / 60).toFixed(2));
}

export function computeOtMinutesFromTimes(startTime?: string, endTime?: string): number | null {
  if (!startTime || !endTime) return null;
  const parseHm = (hm: string): number | null => {
    const m = /^(\d{2}):(\d{2})$/.exec(hm.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  };
  const s = parseHm(startTime);
  let e = parseHm(endTime);
  if (s === null || e === null) return null;
  if (e <= s) e += 24 * 60; // overnight OT span
  return e - s;
}

/**
 * Evaluates policy-based potential & eligible OT hours from attendance & explicit OT records
 * without double-counting overlapping daily & weekly OT rules.
 */
export function evaluateMonthlyOt(
  emp: Pick<EmployeeRow, 'id' | 'category' | 'departmentOrContractor' | 'doj' | 'dor'>,
  row: CellRecord[] | undefined,
  empOtRecords: OtRecord[],
  year: number,
  month: number,
  daysInMonth: number,
  settings: SystemSettings,
  legacyHolidays?: Record<number, string>
): MonthlyOtCalculationSummary {
  const { otPolicy } = resolveEmployeePolicies(emp, settings, formatIsoDate(year, month, 1));
  const warningReasons: string[] = [];

  // 1. Explicit independent OT records aggregation
  let approvedOtHours = 0;
  let pendingOtHours = 0;
  let rejectedOtHours = 0;
  let explicitRecordedTotalHours = 0;

  for (const rec of empOtRecords) {
    const hrs =
      typeof rec.totalHours === 'number'
        ? rec.totalHours
        : computeOtRecordTotalHours(rec.hours, rec.minutes);
    explicitRecordedTotalHours += hrs;
    if (rec.status === 'approved') approvedOtHours += hrs;
    else if (rec.status === 'pending') pendingOtHours += hrs;
    else if (rec.status === 'rejected') rejectedOtHours += hrs;
  }

  // 2. Policy-derived potential OT from additional working hours / weekly offs / holidays
  let dailyDerivedOt = 0;
  const weekBuckets = new Map<number, { regularHours: number; alreadyCountedDailyOt: number }>();

  for (let d = 1; d <= daysInMonth; d++) {
    const cell = row?.[d - 1];
    const daily = calculateDailyWorkingHours(emp, cell, year, month, d, settings, legacyHolidays);
    if (daily.shifts.length === 0) continue;

    const cal = resolveDayCalendar(year, month, d, settings, { employee: emp, legacyHolidays });
    const dt = new Date(year, month - 1, d);
    const weekNum = Math.floor((d + new Date(year, month - 1, 1).getDay() - 1) / 7);
    const bucket = weekBuckets.get(weekNum) ?? { regularHours: 0, alreadyCountedDailyOt: 0 };

    let dayPotential = 0;
    const isMultiShift = daily.shifts.length > 1;

    if (cal.isHoliday && otPolicy.eligibility.publicHolidays) {
      dayPotential = daily.netActualHours;
    } else if (cal.isWeeklyOff && otPolicy.eligibility.weeklyOffs) {
      dayPotential = daily.netActualHours;
    } else if (
      (isMultiShift && otPolicy.eligibility.additionalShifts) ||
      otPolicy.eligibility.regularDays
    ) {
      if (daily.netActualHours > otPolicy.dailyOtThreshold) {
        dayPotential = daily.netActualHours - otPolicy.dailyOtThreshold;
      }
    }

    // Apply min duration & daily cap
    if (dayPotential * 60 < otPolicy.minEligibleOtMinutes) {
      dayPotential = 0;
    } else {
      dayPotential = roundHours(
        Math.min(dayPotential, otPolicy.maxOtPerDay),
        otPolicy.otRoundingPrecision,
        otPolicy.otRoundingMethod
      );
    }

    dailyDerivedOt += dayPotential;
    // Track regular non-OT-counted hours for weekly rule to avoid double-counting
    if (!cal.isHoliday && !cal.isWeeklyOff) {
      bucket.regularHours += Math.max(0, daily.netActualHours - dayPotential);
      bucket.alreadyCountedDailyOt += dayPotential;
    }
    void dt;
    weekBuckets.set(weekNum, bucket);
  }

  let weeklyExtraOt = 0;
  if (otPolicy.calculationMethod === 'weekly' || otPolicy.calculationMethod === 'combined') {
    for (const bucket of weekBuckets.values()) {
      const remainingOverWeekly =
        otPolicy.calculationMethod === 'weekly'
          ? Math.max(0, bucket.regularHours + bucket.alreadyCountedDailyOt - otPolicy.weeklyOtThreshold)
          : Math.max(0, bucket.regularHours - otPolicy.weeklyOtThreshold);
      const cappedWeek = Math.min(
        remainingOverWeekly,
        Math.max(0, otPolicy.maxOtPerWeek - bucket.alreadyCountedDailyOt)
      );
      if (cappedWeek * 60 >= otPolicy.minEligibleOtMinutes) {
        weeklyExtraOt += roundHours(
          cappedWeek,
          otPolicy.otRoundingPrecision,
          otPolicy.otRoundingMethod
        );
      }
    }
  }

  const attendanceBasedOt =
    otPolicy.calculationMethod === 'weekly' ? weeklyExtraOt : dailyDerivedOt + weeklyExtraOt;

  const potentialOtHours = Number(Math.max(attendanceBasedOt, explicitRecordedTotalHours).toFixed(2));
  const cappedOtHours = Number(Math.min(potentialOtHours, otPolicy.maxOtPerMonth).toFixed(2));

  const effectiveApproved = otPolicy.requireApprovalBeforeCredit
    ? Number(approvedOtHours.toFixed(2))
    : Number(Math.min(potentialOtHours, otPolicy.maxOtPerMonth).toFixed(2));

  let otPaymentHours = 0;
  let coffEligibleHours = 0;

  if (otPolicy.compensationMethod === 'paid') {
    otPaymentHours = effectiveApproved;
  } else if (otPolicy.compensationMethod === 'coff') {
    coffEligibleHours = effectiveApproved;
  } else if (otPolicy.compensationMethod === 'split') {
    const paidPct = Math.max(0, Math.min(100, otPolicy.splitPaidPercent)) / 100;
    otPaymentHours = Number((effectiveApproved * paidPct).toFixed(2));
    coffEligibleHours = Number((effectiveApproved * (1 - paidPct)).toFixed(2));
  }

  const exceedsMonthlyWarning =
    approvedOtHours + pendingOtHours >= otPolicy.warningThresholdHoursPerMonth ||
    potentialOtHours >= otPolicy.warningThresholdHoursPerMonth;

  if (potentialOtHours > otPolicy.maxOtPerMonth) {
    warningReasons.push(`Exceeds monthly OT cap (${otPolicy.maxOtPerMonth}h)`);
  } else if (exceedsMonthlyWarning) {
    warningReasons.push(`Above OT warning threshold (${otPolicy.warningThresholdHoursPerMonth}h)`);
  }
  if (pendingOtHours > 0) {
    warningReasons.push(`${pendingOtHours.toFixed(1)}h OT pending approval`);
  }

  return {
    potentialOtHours,
    eligibleOtHours: Number(potentialOtHours.toFixed(2)),
    cappedOtHours,
    explicitRecordedTotalHours: Number(explicitRecordedTotalHours.toFixed(2)),
    approvedOtHours: Number(approvedOtHours.toFixed(2)),
    pendingOtHours: Number(pendingOtHours.toFixed(2)),
    rejectedOtHours: Number(rejectedOtHours.toFixed(2)),
    otPaymentHours,
    coffEligibleHours,
    exceedsMonthlyWarning,
    warningReasons,
  };
}

export function getOtStatusBadgeSummary(
  records: OtRecord[]
): {
  count: number;
  totalHours: number;
  state: 'none' | 'pending' | 'approved' | 'rejected';
  tooltip: string;
} {
  if (!records || records.length === 0) {
    return { count: 0, totalHours: 0, state: 'none', tooltip: 'Add overtime record' };
  }
  const total = records.reduce(
    (sum, r) => sum + (typeof r.totalHours === 'number' ? r.totalHours : computeOtRecordTotalHours(r.hours, r.minutes)),
    0
  );
  const hasPending = records.some((r) => r.status === 'pending');
  const hasApproved = records.some((r) => r.status === 'approved');
  const state: 'pending' | 'approved' | 'rejected' = hasPending
    ? 'pending'
    : hasApproved
    ? 'approved'
    : 'rejected';

  const hrsFormatted = Number.isInteger(total) ? `${total}h` : `${total.toFixed(1)}h`;
  const tooltip =
    records.length === 1
      ? `OT ${hrsFormatted} · ${records[0].otShift === 'EXTRA' ? 'Extra Shift' : records[0].otShift}`
      : `OT ${hrsFormatted} · ${records.length} records`;

  return {
    count: records.length,
    totalHours: Number(total.toFixed(2)),
    state,
    tooltip,
  };
}

export type { OtPolicy };
