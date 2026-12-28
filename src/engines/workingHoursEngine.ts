import type {
  CellRecord,
  DailyShiftDetail,
  EmployeeRow,
  OtPolicy,
  PolicyProfile,
  RoundingMethod,
  SystemSettings,
  WorkingHoursPolicy,
} from '../types/attendance.ts';
import { getCellShiftDetails } from './attendanceParser.ts';
import { formatIsoDate, resolveDayCalendar } from './calendarEngine.ts';

export interface ResolvedEmployeePolicies {
  profile: PolicyProfile;
  workingHoursPolicy: WorkingHoursPolicy;
  otPolicy: OtPolicy;
}

export interface DailyWorkingHoursResult {
  day: number;
  shifts: DailyShiftDetail[];
  scheduledHours: number;
  grossHours: number;
  breakDeductionHours: number;
  netActualHours: number;
  shortfallHours: number;
  additionalWorkingHours: number;
  isNonWorkingCalendarDay: boolean;
  isWeeklyOff: boolean;
  isHoliday: boolean;
}

export interface MonthlyWorkingHoursSummary {
  presentDays: number;
  unmarkedDays: number;
  scheduledHours: number;
  grossAttendanceHours: number;
  netActualWorkingHours: number;
  shortfallHours: number;
  additionalWorkingHours: number;
  weeklyOffWorkHours: number;
  holidayWorkHours: number;
  shiftHours: Record<'A' | 'B' | 'C' | 'G', number>;
}

export function roundHours(value: number, precision: number, method: RoundingMethod): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const step = precision > 0 ? precision : 0.25;
  const ratio = value / step;
  let rounded: number;
  if (method === 'down') {
    rounded = Math.floor(ratio + 1e-9) * step;
  } else if (method === 'up') {
    rounded = Math.ceil(ratio - 1e-9) * step;
  } else {
    rounded = Math.round(ratio) * step;
  }
  return Number(rounded.toFixed(2));
}

/**
 * Resolves the active PolicyProfile, WorkingHoursPolicy, and OtPolicy for an employee on a target date.
 * Precedence: employee > department > category > factory (respecting effectiveFrom / effectiveTo).
 */
export function resolveEmployeePolicies(
  emp: Pick<EmployeeRow, 'id' | 'category' | 'departmentOrContractor'>,
  settings: SystemSettings,
  targetDateStr: string = '2026-12-01'
): ResolvedEmployeePolicies {
  const assignments = (settings.policyAssignments ?? []).filter((a) => {
    if (a.effectiveFrom && targetDateStr < a.effectiveFrom) return false;
    if (a.effectiveTo && targetDateStr > a.effectiveTo) return false;
    return true;
  });

  const levelRank: Record<'employee' | 'department' | 'category' | 'factory', number> = {
    employee: 4,
    department: 3,
    category: 2,
    factory: 1,
  };

  const deptUpper = emp.departmentOrContractor.trim().toUpperCase();
  const matched = assignments
    .filter((a) => {
      if (a.level === 'factory') return true;
      if (a.level === 'category') return a.targetId === emp.category;
      if (a.level === 'department') return (a.targetId ?? '').trim().toUpperCase() === deptUpper;
      if (a.level === 'employee') return a.targetId === emp.id;
      return false;
    })
    .sort((a, b) => {
      const rankDiff = levelRank[b.level] - levelRank[a.level];
      if (rankDiff !== 0) return rankDiff;
      return b.effectiveFrom.localeCompare(a.effectiveFrom);
    });

  const defaultProfile = settings.policyProfiles[0];
  const chosenProfile =
    (matched[0] && settings.policyProfiles.find((p) => p.id === matched[0].profileId)) ||
    defaultProfile;

  const workingHoursPolicy =
    settings.workingHoursPolicies.find((w) => w.id === chosenProfile?.workingHoursPolicyId) ||
    settings.workingHoursPolicies[0];

  const otPolicy =
    settings.otPolicies.find((o) => o.id === chosenProfile?.otPolicyId) || settings.otPolicies[0];

  return {
    profile: chosenProfile,
    workingHoursPolicy,
    otPolicy,
  };
}

export function calculateDailyWorkingHours(
  emp: Pick<EmployeeRow, 'id' | 'category' | 'departmentOrContractor' | 'doj' | 'dor'>,
  cell: CellRecord | undefined,
  year: number,
  month: number,
  day: number,
  settings: SystemSettings,
  legacyHolidays?: Record<number, string>
): DailyWorkingHoursResult {
  const dateStr = formatIsoDate(year, month, day);
  const { workingHoursPolicy } = resolveEmployeePolicies(emp, settings, dateStr);
  const cal = resolveDayCalendar(year, month, day, settings, {
    employee: emp,
    legacyHolidays,
  });

  const details = getCellShiftDetails(cell);
  const inTenure = (!emp.doj || dateStr >= emp.doj) && (!emp.dor || dateStr <= emp.dor);
  const scheduledHours =
    !inTenure || cal.isNonWorkingDay ? 0 : workingHoursPolicy.standardDailyHours;

  if (details.length === 0) {
    return {
      day,
      shifts: [],
      scheduledHours,
      grossHours: 0,
      breakDeductionHours: 0,
      netActualHours: 0,
      shortfallHours: 0,
      additionalWorkingHours: 0,
      isNonWorkingCalendarDay: cal.isNonWorkingDay,
      isWeeklyOff: cal.isWeeklyOff,
      isHoliday: cal.isHoliday,
    };
  }

  let gross = 0;
  let breakMins = 0;

  for (const d of details) {
    const cfg = settings.shifts[d.shift];
    const policyStd = workingHoursPolicy.shiftHoursOverride?.[d.shift] ?? cfg?.standardHours ?? 8;
    const hrs = typeof d.actualHours === 'number' && Number.isFinite(d.actualHours) ? d.actualHours : policyStd;
    gross += hrs;

    if (
      workingHoursPolicy.hoursMode === 'net' &&
      workingHoursPolicy.breakDeductionMethod !== 'none' &&
      cfg &&
      !cfg.breakPaid &&
      cfg.breakDurationMinutes > 0
    ) {
      if (workingHoursPolicy.breakDeductionMethod === 'proportional') {
        const proportion = Math.min(1, hrs / Math.max(1, policyStd));
        breakMins += cfg.breakDurationMinutes * proportion;
      } else {
        breakMins += hrs >= policyStd * 0.5 ? cfg.breakDurationMinutes : 0;
      }
    }
  }

  if (workingHoursPolicy.multiShiftCalculation === 'cap_daily') {
    gross = Math.min(gross, workingHoursPolicy.standardDailyHours * 2);
  }

  const breakDeductionHours = Number((breakMins / 60).toFixed(2));
  const rawNet = Math.max(0, gross - breakDeductionHours);
  const netActualHours = roundHours(
    rawNet,
    workingHoursPolicy.precision,
    workingHoursPolicy.roundingMethod
  );

  const shortfallHours =
    workingHoursPolicy.shortfallEnabled && scheduledHours > 0 && netActualHours < scheduledHours
      ? Number((scheduledHours - netActualHours).toFixed(2))
      : 0;

  const additionalWorkingHours =
    netActualHours > scheduledHours
      ? Number((netActualHours - scheduledHours).toFixed(2))
      : 0;

  return {
    day,
    shifts: details,
    scheduledHours,
    grossHours: Number(gross.toFixed(2)),
    breakDeductionHours,
    netActualHours,
    shortfallHours,
    additionalWorkingHours,
    isNonWorkingCalendarDay: cal.isNonWorkingDay,
    isWeeklyOff: cal.isWeeklyOff,
    isHoliday: cal.isHoliday,
  };
}

export function calculateMonthlyWorkingHours(
  emp: Pick<EmployeeRow, 'id' | 'category' | 'departmentOrContractor' | 'doj' | 'dor'>,
  row: CellRecord[] | undefined,
  year: number,
  month: number,
  daysInMonth: number,
  settings: SystemSettings,
  legacyHolidays?: Record<number, string>
): MonthlyWorkingHoursSummary {
  let presentDays = 0;
  let unmarkedDays = 0;
  let scheduledHours = 0;
  let grossAttendanceHours = 0;
  let netActualWorkingHours = 0;
  let shortfallHours = 0;
  let additionalWorkingHours = 0;
  let weeklyOffWorkHours = 0;
  let holidayWorkHours = 0;
  const shiftHours: Record<'A' | 'B' | 'C' | 'G', number> = { A: 0, B: 0, C: 0, G: 0 };

  for (let d = 1; d <= daysInMonth; d++) {
    const cell = row?.[d - 1];
    const daily = calculateDailyWorkingHours(
      emp,
      cell,
      year,
      month,
      d,
      settings,
      legacyHolidays
    );
    scheduledHours += daily.scheduledHours;

    if (daily.shifts.length > 0) {
      presentDays += 1;
      grossAttendanceHours += daily.grossHours;
      netActualWorkingHours += daily.netActualHours;
      shortfallHours += daily.shortfallHours;
      additionalWorkingHours += daily.additionalWorkingHours;
      if (daily.isWeeklyOff) weeklyOffWorkHours += daily.netActualHours;
      if (daily.isHoliday) holidayWorkHours += daily.netActualHours;

      for (const sd of daily.shifts) {
        const cfg = settings.shifts[sd.shift];
        const hrs =
          typeof sd.actualHours === 'number' ? sd.actualHours : cfg?.standardHours ?? 8;
        shiftHours[sd.shift] = Number((shiftHours[sd.shift] + hrs).toFixed(2));
      }
    } else if (daily.scheduledHours > 0) {
      unmarkedDays += 1;
    }
  }

  return {
    presentDays,
    unmarkedDays,
    scheduledHours: Number(scheduledHours.toFixed(2)),
    grossAttendanceHours: Number(grossAttendanceHours.toFixed(2)),
    netActualWorkingHours: Number(netActualWorkingHours.toFixed(2)),
    shortfallHours: Number(shortfallHours.toFixed(2)),
    additionalWorkingHours: Number(additionalWorkingHours.toFixed(2)),
    weeklyOffWorkHours: Number(weeklyOffWorkHours.toFixed(2)),
    holidayWorkHours: Number(holidayWorkHours.toFixed(2)),
    shiftHours,
  };
}
