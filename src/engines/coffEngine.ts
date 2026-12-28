import type {
  CoffLedgerEntry,
  CoffPolicy,
  EmployeeRow,
  SystemSettings,
} from '../types/attendance.ts';

export interface EmployeeCoffSummary {
  earnedDays: number;
  utilisedDays: number;
  expiredDays: number;
  adjustmentDays: number;
  balanceDays: number;
  earnedHours: number;
  utilisedHours: number;
  entries: CoffLedgerEntry[];
}

export function evaluateCoffConversion(
  additionalHours: number,
  emp: Pick<EmployeeRow, 'category'>,
  context: {
    isWeeklyOff: boolean;
    isHoliday: boolean;
    isExtraShift: boolean;
  },
  policy: CoffPolicy
): { eligible: boolean; credits: number; reason?: string } {
  if (!policy.enabled) {
    return { eligible: false, credits: 0, reason: 'COFF is disabled in Settings.' };
  }
  if (!policy.eligibleWorkCategories.includes(emp.category)) {
    return { eligible: false, credits: 0, reason: `${emp.category} is not eligible for COFF.` };
  }
  const conditionMet =
    (context.isWeeklyOff && policy.eligibilityConditions.onWeeklyOff) ||
    (context.isHoliday && policy.eligibilityConditions.onHoliday) ||
    (context.isExtraShift && policy.eligibilityConditions.onExtraShift) ||
    policy.eligibilityConditions.onAdditionalHours;

  if (!conditionMet) {
    return { eligible: false, credits: 0, reason: 'Day/shift condition is not COFF-eligible.' };
  }
  if (additionalHours < policy.minAdditionalWorkingHours) {
    return {
      eligible: false,
      credits: 0,
      reason: `Minimum ${policy.minAdditionalWorkingHours}h required for COFF.`,
    };
  }

  const ratio = Math.max(1, policy.conversionRatioHoursPerDay || 8);
  let credits = 0;
  if (policy.conversionMode === 'full_shift') {
    if (additionalHours >= ratio) credits = Math.floor(additionalHours / ratio);
    else if (additionalHours >= ratio / 2) credits = 0.5;
  } else {
    credits = Number((additionalHours / ratio).toFixed(2));
  }

  return { eligible: credits > 0, credits };
}

export function summarizeEmployeeCoffLedger(
  empId: string,
  ledger: CoffLedgerEntry[],
  policy: CoffPolicy,
  asOfDateStr?: string
): EmployeeCoffSummary {
  const empEntries = ledger
    .filter((e) => e.empId === empId)
    .sort((a, b) => b.date.localeCompare(a.date));

  let earnedDays = 0;
  let utilisedDays = 0;
  let expiredDays = 0;
  let adjustmentDays = 0;
  let earnedHours = 0;
  let utilisedHours = 0;

  for (const entry of empEntries) {
    const isAutoExpired =
      entry.type === 'earned' &&
      !policy.carryForwardEnabled &&
      entry.expiresAt &&
      asOfDateStr &&
      entry.expiresAt < asOfDateStr;

    if (entry.type === 'earned') {
      earnedDays += entry.credits;
      earnedHours += entry.hours;
      if (isAutoExpired) {
        expiredDays += entry.credits;
      }
    } else if (entry.type === 'utilised') {
      utilisedDays += Math.abs(entry.credits);
      utilisedHours += Math.abs(entry.hours);
    } else if (entry.type === 'expired') {
      expiredDays += Math.abs(entry.credits);
    } else if (entry.type === 'adjustment') {
      adjustmentDays += entry.credits;
    }
  }

  const rawBalance = earnedDays - utilisedDays - expiredDays + adjustmentDays;
  const cappedBalance =
    policy.maxAccumulatedDays > 0 ? Math.min(rawBalance, policy.maxAccumulatedDays) : rawBalance;

  return {
    earnedDays: Number(earnedDays.toFixed(2)),
    utilisedDays: Number(utilisedDays.toFixed(2)),
    expiredDays: Number(expiredDays.toFixed(2)),
    adjustmentDays: Number(adjustmentDays.toFixed(2)),
    balanceDays: Number(Math.max(0, cappedBalance).toFixed(2)),
    earnedHours: Number(earnedHours.toFixed(2)),
    utilisedHours: Number(utilisedHours.toFixed(2)),
    entries: empEntries,
  };
}

export function getCoffBalanceMap(
  employees: EmployeeRow[],
  settings: SystemSettings,
  ledger: CoffLedgerEntry[],
  asOfDateStr?: string
): Map<string, EmployeeCoffSummary> {
  const map = new Map<string, EmployeeCoffSummary>();
  for (const emp of employees) {
    map.set(emp.id, summarizeEmployeeCoffLedger(emp.id, ledger, settings.coffPolicy, asOfDateStr));
  }
  return map;
}
