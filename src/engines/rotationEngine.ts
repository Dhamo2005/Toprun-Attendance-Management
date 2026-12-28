import type {
  EmployeeRow,
  RotationGroup,
  ShiftCode,
  ShiftRosterEntry,
} from '../types/attendance.ts';
import { formatIsoDate } from './calendarEngine.ts';

export function computePlannedShiftForDate(
  group: RotationGroup,
  dateStr: string
): ShiftCode | null {
  if (!group.isActive || group.pattern.length === 0) return null;
  const start = new Date(`${group.startDate}T00:00:00Z`).getTime();
  const target = new Date(`${dateStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(target)) return group.pattern[0];
  const diffDays = Math.floor((target - start) / (24 * 60 * 60 * 1000));
  const cadence = Math.max(1, group.cadenceDays || 7);
  const cycleIdx = Math.floor(diffDays / cadence);
  const len = group.pattern.length;
  const modIdx = ((cycleIdx % len) + len) % len;
  return group.pattern[modIdx] ?? group.pattern[0];
}

export function generateMonthlyRosterFromGroups(params: {
  periodKey: string;
  year: number;
  month: number;
  daysInMonth: number;
  groups: RotationGroup[];
  existingRosters?: ShiftRosterEntry[];
  actor?: string;
}): ShiftRosterEntry[] {
  const { periodKey, year, month, daysInMonth, groups, existingRosters = [], actor = 'System' } = params;
  const now = new Date().toISOString();

  // Preserve manual overrides
  const overrides = new Map<string, ShiftRosterEntry>();
  for (const r of existingRosters) {
    if (r.periodKey === periodKey && r.source === 'override') {
      overrides.set(`${r.empId}:${r.dayIdx}`, r);
    }
  }

  const generated: ShiftRosterEntry[] = [];
  for (const grp of groups) {
    if (!grp.isActive) continue;
    for (const empId of grp.employeeIds) {
      for (let d = 1; d <= daysInMonth; d++) {
        const dayIdx = d - 1;
        const override = overrides.get(`${empId}:${dayIdx}`);
        if (override) {
          generated.push(override);
          continue;
        }
        const dateStr = formatIsoDate(year, month, d);
        const shift = computePlannedShiftForDate(grp, dateStr);
        if (!shift) continue;
        generated.push({
          id: `ros-${periodKey}-${empId}-${dayIdx}`,
          periodKey,
          empId,
          dayIdx,
          plannedShift: shift,
          source: 'rotation',
          rotationGroupId: grp.id,
          updatedBy: actor,
          updatedAt: now,
        });
      }
    }
  }

  // Keep overrides for employees not currently in any group
  for (const [k, ov] of overrides) {
    if (!generated.some((g) => `${g.empId}:${g.dayIdx}` === k)) {
      generated.push(ov);
    }
  }

  return generated;
}

export function detectRosterConflicts(
  rosters: ShiftRosterEntry[],
  employees: EmployeeRow[],
  periodKey: string
): Array<{ empId: string; empName: string; dayIdx: number; reason: string }> {
  const conflicts: Array<{ empId: string; empName: string; dayIdx: number; reason: string }> = [];
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const byEmpDay = new Map<string, ShiftRosterEntry[]>();

  for (const r of rosters) {
    if (r.periodKey !== periodKey) continue;
    const key = `${r.empId}:${r.dayIdx}`;
    const arr = byEmpDay.get(key) ?? [];
    arr.push(r);
    byEmpDay.set(key, arr);
  }

  for (const [key, list] of byEmpDay) {
    if (list.length > 1) {
      const [empId, dayStr] = key.split(':');
      conflicts.push({
        empId,
        empName: empMap.get(empId)?.name || empId,
        dayIdx: Number(dayStr),
        reason: `Multiple rotation groups assigned on day ${Number(dayStr) + 1}`,
      });
    }
  }

  // Check night-to-morning quick turnaround (Shift C -> Shift A next day)
  const byEmp = new Map<string, Map<number, ShiftCode>>();
  for (const r of rosters) {
    if (r.periodKey !== periodKey) continue;
    const m = byEmp.get(r.empId) ?? new Map<number, ShiftCode>();
    m.set(r.dayIdx, r.plannedShift);
    byEmp.set(r.empId, m);
  }

  for (const [empId, dayMap] of byEmp) {
    for (const [dayIdx, shift] of dayMap) {
      if (shift === 'C' && dayMap.get(dayIdx + 1) === 'A') {
        conflicts.push({
          empId,
          empName: empMap.get(empId)?.name || empId,
          dayIdx: dayIdx + 1,
          reason: `Quick turnaround from Shift C (day ${dayIdx + 1}) to Shift A (day ${dayIdx + 2})`,
        });
      }
    }
  }

  return conflicts;
}
