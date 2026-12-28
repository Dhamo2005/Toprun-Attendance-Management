import type {
  EmployeeLeaveRecord,
  EmployeeRow,
  OtRecord,
  PeriodData,
  ShiftRosterEntry,
  SystemSettings,
} from '../types/attendance.ts';
import { getCellShiftDetails, validateAndNormalizeAttendance } from './attendanceParser.ts';
import { formatIsoDate, resolveDayCalendar } from './calendarEngine.ts';
import { calculateDailyWorkingHours, resolveEmployeePolicies } from './workingHoursEngine.ts';

export type ValidationAlertType =
  | 'missing_attendance'
  | 'invalid_entry'
  | 'unexpected_hours'
  | 'missing_ot_approval'
  | 'excessive_ot'
  | 'insufficient_rest'
  | 'unexpected_shift_change'
  | 'incomplete_monthly_attendance';

export type ValidationSeverity = 'info' | 'warning' | 'error';

export interface ValidationAlert {
  id: string;
  type: ValidationAlertType;
  severity: ValidationSeverity;
  empId: string;
  empName: string;
  category: EmployeeRow['category'];
  dayIdx?: number; // 0-indexed
  dateLabel?: string;
  title: string;
  detail: string;
}

export function runPeriodValidations(params: {
  period: PeriodData;
  employees: EmployeeRow[];
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  rosters: ShiftRosterEntry[];
  settings: SystemSettings;
  referenceDay?: number;
}): ValidationAlert[] {
  const { period, employees, otRecords, leaveRecords, rosters, settings } = params;
  const alerts: ValidationAlert[] = [];
  const monthShort = new Date(period.year, period.month - 1, 1).toLocaleString('en-US', {
    month: 'short',
  });

  // Determine active cut-off day in month
  const now = new Date();
  const isCurrentMonth =
    now.getFullYear() === period.year && now.getMonth() + 1 === period.month;
  const maxDayToCheck =
    params.referenceDay ??
    (isCurrentMonth ? Math.min(period.daysInMonth, now.getDate()) : period.daysInMonth);

  const otByEmpDay = new Map<string, OtRecord[]>();
  const otHoursByEmp = new Map<string, number>();

  for (const ot of otRecords) {
    if (ot.periodKey !== period.periodKey) continue;
    const key = `${ot.empId}:${ot.dayIdx}`;
    const list = otByEmpDay.get(key) ?? [];
    list.push(ot);
    otByEmpDay.set(key, list);

    if (ot.status !== 'rejected') {
      otHoursByEmp.set(ot.empId, (otHoursByEmp.get(ot.empId) ?? 0) + (ot.totalHours || 0));
    }

    if (ot.status === 'pending') {
      const emp = employees.find((e) => e.id === ot.empId);
      if (emp) {
        alerts.push({
          id: `ot-pending-${ot.id}`,
          type: 'missing_ot_approval',
          severity: 'warning',
          empId: emp.id,
          empName: emp.name,
          category: emp.category,
          dayIdx: ot.dayIdx,
          dateLabel: `${String(ot.dayIdx + 1).padStart(2, '0')} ${monthShort}`,
          title: 'Pending OT Approval',
          detail: `${ot.totalHours}h on Shift ${ot.otShift === 'EXTRA' ? 'Extra' : ot.otShift} (${ot.reason}) awaiting sign-off.`,
        });
      }
    }
  }

  const leaveSet = new Set(
    leaveRecords
      .filter((l) => l.periodKey === period.periodKey && l.status !== 'rejected')
      .map((l) => `${l.empId}:${l.dayIdx}`)
  );

  const rosterMap = new Map<string, ShiftRosterEntry>();
  for (const r of rosters) {
    if (r.periodKey === period.periodKey) {
      rosterMap.set(`${r.empId}:${r.dayIdx}`, r);
    }
  }

  for (const emp of employees) {
    if (emp.status !== 'active') continue;
    const row = period.cells[emp.id] ?? [];
    const { otPolicy, workingHoursPolicy } = resolveEmployeePolicies(
      emp,
      settings,
      formatIsoDate(period.year, period.month, 1)
    );

    const monthOtTotal = otHoursByEmp.get(emp.id) ?? 0;
    if (monthOtTotal > otPolicy.maxOtPerMonth) {
      alerts.push({
        id: `ot-excess-${emp.id}`,
        type: 'excessive_ot',
        severity: 'error',
        empId: emp.id,
        empName: emp.name,
        category: emp.category,
        title: 'Monthly OT Cap Exceeded',
        detail: `${monthOtTotal.toFixed(1)}h recorded vs ${otPolicy.maxOtPerMonth}h policy limit.`,
      });
    } else if (monthOtTotal >= otPolicy.warningThresholdHoursPerMonth) {
      alerts.push({
        id: `ot-warn-${emp.id}`,
        type: 'excessive_ot',
        severity: 'warning',
        empId: emp.id,
        empName: emp.name,
        category: emp.category,
        title: 'OT Warning Threshold',
        detail: `${monthOtTotal.toFixed(1)}h recorded (threshold ${otPolicy.warningThresholdHoursPerMonth}h).`,
      });
    }

    let missingCount = 0;
    let firstMissingDay: number | undefined;
    let prevHadNightShiftC = false;

    for (let d = 1; d <= maxDayToCheck; d++) {
      const dayIdx = d - 1;
      const dateStr = formatIsoDate(period.year, period.month, d);
      if (emp.doj && dateStr < emp.doj) continue;
      if (emp.dor && dateStr > emp.dor) continue;

      const cell = row[dayIdx];
      const cal = resolveDayCalendar(period.year, period.month, d, settings, {
        employee: emp,
        legacyHolidays: period.holidays,
      });

      if (cell?.code?.trim()) {
        const val = validateAndNormalizeAttendance(cell.code);
        if (!val.valid) {
          alerts.push({
            id: `invalid-${emp.id}-${dayIdx}`,
            type: 'invalid_entry',
            severity: 'error',
            empId: emp.id,
            empName: emp.name,
            category: emp.category,
            dayIdx,
            dateLabel: `${String(d).padStart(2, '0')} ${monthShort}`,
            title: 'Invalid Attendance Entry',
            detail: val.error || `Invalid code "${cell.code}"`,
          });
        }

        const details = getCellShiftDetails(cell);
        const daily = calculateDailyWorkingHours(
          emp,
          cell,
          period.year,
          period.month,
          d,
          settings,
          period.holidays
        );

        // Unexpected hours check (e.g. > 16h or < 2h)
        if (daily.grossHours > 16) {
          alerts.push({
            id: `hours-high-${emp.id}-${dayIdx}`,
            type: 'unexpected_hours',
            severity: 'warning',
            empId: emp.id,
            empName: emp.name,
            category: emp.category,
            dayIdx,
            dateLabel: `${String(d).padStart(2, '0')} ${monthShort}`,
            title: 'High Daily Hours',
            detail: `${daily.grossHours}h recorded across ${details.map((s) => s.shift).join(',')}.`,
          });
        } else if (daily.grossHours > 0 && daily.grossHours < workingHoursPolicy.minimumWorkingHoursForFullDay) {
          alerts.push({
            id: `hours-short-${emp.id}-${dayIdx}`,
            type: 'unexpected_hours',
            severity: 'info',
            empId: emp.id,
            empName: emp.name,
            category: emp.category,
            dayIdx,
            dateLabel: `${String(d).padStart(2, '0')} ${monthShort}`,
            title: 'Short Working Hours',
            detail: `Only ${daily.grossHours}h recorded (min full day ${workingHoursPolicy.minimumWorkingHoursForFullDay}h).`,
          });
        }

        // Insufficient rest: Shift C ending 06:00 followed immediately by Shift A starting 06:00 same morning
        const hasShiftA = details.some((s) => s.shift === 'A');
        if (prevHadNightShiftC && hasShiftA) {
          alerts.push({
            id: `rest-${emp.id}-${dayIdx}`,
            type: 'insufficient_rest',
            severity: 'warning',
            empId: emp.id,
            empName: emp.name,
            category: emp.category,
            dayIdx,
            dateLabel: `${String(d).padStart(2, '0')} ${monthShort}`,
            title: 'Insufficient Rest Between Shifts',
            detail: 'Shift C (previous night) followed directly by Shift A (06:00).',
          });
        }
        prevHadNightShiftC = details.some((s) => s.shift === 'C');

        // Unexpected shift change vs planned roster
        const planned = rosterMap.get(`${emp.id}:${dayIdx}`);
        if (planned && details.length > 0 && !details.some((s) => s.shift === planned.plannedShift)) {
          alerts.push({
            id: `roster-diff-${emp.id}-${dayIdx}`,
            type: 'unexpected_shift_change',
            severity: 'info',
            empId: emp.id,
            empName: emp.name,
            category: emp.category,
            dayIdx,
            dateLabel: `${String(d).padStart(2, '0')} ${monthShort}`,
            title: 'Shift Differs From Roster',
            detail: `Planned Shift ${planned.plannedShift}, actual recorded ${cell.code}.`,
          });
        }
      } else {
        prevHadNightShiftC = false;
        const onLeave = leaveSet.has(`${emp.id}:${dayIdx}`);
        if (!cal.isNonWorkingDay && !onLeave) {
          missingCount += 1;
          if (firstMissingDay === undefined) firstMissingDay = dayIdx;
        }
      }
    }

    if (missingCount > 0 && firstMissingDay !== undefined) {
      if (missingCount >= 3) {
        alerts.push({
          id: `incomplete-${emp.id}`,
          type: 'incomplete_monthly_attendance',
          severity: 'warning',
          empId: emp.id,
          empName: emp.name,
          category: emp.category,
          dayIdx: firstMissingDay,
          dateLabel: `${String(firstMissingDay + 1).padStart(2, '0')} ${monthShort}`,
          title: 'Incomplete Attendance',
          detail: `${missingCount} working days unmarked through ${String(maxDayToCheck).padStart(2, '0')} ${monthShort}.`,
        });
      } else {
        alerts.push({
          id: `missing-${emp.id}-${firstMissingDay}`,
          type: 'missing_attendance',
          severity: 'info',
          empId: emp.id,
          empName: emp.name,
          category: emp.category,
          dayIdx: firstMissingDay,
          dateLabel: `${String(firstMissingDay + 1).padStart(2, '0')} ${monthShort}`,
          title: 'Unmarked Working Day',
          detail: `${missingCount} unmarked working day(s) without leave record.`,
        });
      }
    }
  }

  const sevRank: Record<ValidationSeverity, number> = { error: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
}
