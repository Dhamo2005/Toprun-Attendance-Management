import type {
  CalendarDayType,
  CalendarEntry,
  EmployeeRow,
  SystemSettings,
} from '../types/attendance.ts';

export interface ResolvedDayCalendarInfo {
  day: number;
  dateStr: string;
  entries: CalendarEntry[];
  primaryType: CalendarDayType | null;
  isWeeklyOff: boolean;
  isHoliday: boolean;
  isNonWorkingDay: boolean;
  shortLabel: string;
  fullDescription: string;
}

export interface DayInformationListItem {
  id: string;
  dates: number[];
  dateLabel: string;
  title: string;
  dayType: CalendarDayType;
  scope: 'factory' | 'department' | 'employee';
  targetSummary?: string;
  description?: string;
  grouped: boolean;
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getDayTypeLabel(dayType: CalendarDayType): string {
  switch (dayType) {
    case 'weekly_off':
      return 'Weekly Off';
    case 'public_holiday':
      return 'Public Holiday';
    case 'festival_holiday':
      return 'Festival Holiday';
    case 'factory_leave':
      return 'Factory Leave';
    case 'maintenance':
      return 'Maintenance';
    case 'shutdown':
      return 'Shutdown';
    case 'special_holiday':
      return 'Special Holiday';
    case 'custom':
    default:
      return 'Custom Event';
  }
}

function getWeekOfMonthForDate(date: Date): number {
  return Math.ceil(date.getDate() / 7);
}

export function doesCalendarEntryMatchDate(
  entry: CalendarEntry,
  dateStr: string,
  dt: Date
): boolean {
  if (!entry.isActive) return false;
  if (entry.effectiveFrom && dateStr < entry.effectiveFrom) return false;

  if (entry.recurrence === 'once') {
    return entry.date === dateStr;
  }

  if (entry.recurrence === 'date_range') {
    if (!entry.date) return false;
    const end = entry.endDate || entry.date;
    return dateStr >= entry.date && dateStr <= end;
  }

  if (entry.recurrence === 'weekly') {
    if (typeof entry.weekday !== 'number') return false;
    if (dt.getDay() !== entry.weekday) return false;
    if (Array.isArray(entry.weekOfMonth) && entry.weekOfMonth.length > 0) {
      return entry.weekOfMonth.includes(getWeekOfMonthForDate(dt));
    }
    return true;
  }

  return false;
}

export function doesCalendarEntryApplyToEmployee(
  entry: CalendarEntry,
  emp?: Pick<EmployeeRow, 'id' | 'departmentOrContractor'> | null
): boolean {
  if (entry.scope === 'factory') return true;
  if (!emp) return true; // When checking period-level calendar without a specific employee
  const targets = entry.targetIds ?? [];
  if (entry.scope === 'department') {
    const dept = emp.departmentOrContractor.trim().toUpperCase();
    return targets.some((t) => t.trim().toUpperCase() === dept);
  }
  if (entry.scope === 'employee') {
    return targets.includes(emp.id);
  }
  return true;
}

export function resolveDayCalendar(
  year: number,
  month: number,
  day: number,
  settings: SystemSettings,
  options?: {
    employee?: Pick<EmployeeRow, 'id' | 'departmentOrContractor'> | null;
    departmentFilter?: string;
    legacyHolidays?: Record<number, string>;
  }
): ResolvedDayCalendarInfo {
  const dateStr = formatIsoDate(year, month, day);
  const dt = new Date(year, month - 1, day);

  const matched: CalendarEntry[] = [];
  for (const entry of settings.calendarEntries ?? []) {
    if (!doesCalendarEntryMatchDate(entry, dateStr, dt)) continue;
    if (options?.employee) {
      if (!doesCalendarEntryApplyToEmployee(entry, options.employee)) continue;
    } else if (options?.departmentFilter && options.departmentFilter !== 'ALL') {
      if (entry.scope === 'department') {
        const filterUpper = options.departmentFilter.trim().toUpperCase();
        if (!(entry.targetIds ?? []).some((t) => t.trim().toUpperCase() === filterUpper)) {
          continue;
        }
      }
    }
    matched.push(entry);
  }

  // Fallback compatibility for any period-level legacy holiday not yet converted into CalendarEntry
  const legacyReason = options?.legacyHolidays?.[day];
  if (legacyReason && !matched.some((m) => m.title.toLowerCase() === legacyReason.toLowerCase())) {
    matched.push({
      id: `legacy-hol-${dateStr}`,
      title: legacyReason,
      dayType: 'public_holiday',
      recurrence: 'once',
      date: dateStr,
      scope: 'factory',
      isActive: true,
      updatedBy: 'System',
      updatedAt: '',
    });
  }

  // Priority order for primary visual indicator: shutdown > maintenance > public/festival > factory_leave/special > weekly_off
  const priority: Record<CalendarDayType, number> = {
    shutdown: 8,
    maintenance: 7,
    public_holiday: 6,
    festival_holiday: 5,
    special_holiday: 4,
    factory_leave: 3,
    custom: 2,
    weekly_off: 1,
  };

  const sorted = [...matched].sort((a, b) => (priority[b.dayType] ?? 0) - (priority[a.dayType] ?? 0));
  const primary = sorted[0] ?? null;
  const isWeeklyOff = matched.some((m) => m.dayType === 'weekly_off');
  const isHoliday = matched.some((m) => m.dayType !== 'weekly_off');

  const shortLabel = primary
    ? primary.dayType === 'weekly_off'
      ? 'WO'
      : primary.dayType === 'maintenance'
      ? 'MNT'
      : primary.dayType === 'shutdown'
      ? 'SHD'
      : 'HOL'
    : '';

  const fullDescription = sorted
    .map((e) => {
      const scopeNote =
        e.scope === 'factory'
          ? ''
          : e.scope === 'department'
          ? ` [${(e.targetIds ?? []).join(', ')}]`
          : ` [${(e.targetIds ?? []).length} emp]`;
      return `${e.title}${scopeNote}${e.description ? ` — ${e.description}` : ''}`;
    })
    .join(' · ');

  return {
    day,
    dateStr,
    entries: sorted,
    primaryType: primary?.dayType ?? null,
    isWeeklyOff,
    isHoliday,
    isNonWorkingDay: matched.length > 0,
    shortLabel,
    fullDescription,
  };
}

/**
 * Generates entries for the pinned Day Information panel based on Settings calendarEntries
 * and active employee/department filter context.
 */
export function buildDayInformationList(
  year: number,
  month: number,
  daysInMonth: number,
  settings: SystemSettings,
  options?: {
    filteredEmployees?: EmployeeRow[];
    departmentFilter?: string;
    legacyHolidays?: Record<number, string>;
    groupRepeatingWeeklyOffs?: boolean;
  }
): {
  perDayEntries: Array<{
    day: number;
    dateStr: string;
    entry: CalendarEntry;
  }>;
  groupedItems: DayInformationListItem[];
} {
  const monthShort = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'short' });
  const filteredEmpIds = options?.filteredEmployees
    ? new Set(options.filteredEmployees.map((e) => e.id))
    : null;
  const filteredDepts = options?.filteredEmployees
    ? new Set(options.filteredEmployees.map((e) => e.departmentOrContractor.trim().toUpperCase()))
    : null;

  const perDayEntries: Array<{ day: number; dateStr: string; entry: CalendarEntry }> = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = formatIsoDate(year, month, d);
    const dt = new Date(year, month - 1, d);
    const seenIds = new Set<string>();

    for (const entry of settings.calendarEntries ?? []) {
      if (!doesCalendarEntryMatchDate(entry, dateStr, dt)) continue;

      if (entry.scope === 'department') {
        if (options?.departmentFilter && options.departmentFilter !== 'ALL') {
          if (
            !(entry.targetIds ?? []).some(
              (t) => t.trim().toUpperCase() === options.departmentFilter!.trim().toUpperCase()
            )
          ) {
            continue;
          }
        } else if (filteredDepts && filteredDepts.size > 0) {
          const matchesFilteredDept = (entry.targetIds ?? []).some((t) =>
            filteredDepts.has(t.trim().toUpperCase())
          );
          if (!matchesFilteredDept) continue;
        }
      }

      if (entry.scope === 'employee' && filteredEmpIds) {
        const matchesFilteredEmp = (entry.targetIds ?? []).some((id) => filteredEmpIds.has(id));
        if (!matchesFilteredEmp) continue;
      }

      if (!seenIds.has(entry.id)) {
        seenIds.add(entry.id);
        perDayEntries.push({ day: d, dateStr, entry });
      }
    }

    const legacyReason = options?.legacyHolidays?.[d];
    if (
      legacyReason &&
      !perDayEntries.some((p) => p.day === d && p.entry.title.toLowerCase() === legacyReason.toLowerCase())
    ) {
      perDayEntries.push({
        day: d,
        dateStr,
        entry: {
          id: `legacy-${dateStr}`,
          title: legacyReason,
          dayType: 'public_holiday',
          recurrence: 'once',
          date: dateStr,
          scope: 'factory',
          isActive: true,
          updatedBy: 'System',
          updatedAt: '',
        },
      });
    }
  }

  if (!options?.groupRepeatingWeeklyOffs) {
    const items: DayInformationListItem[] = perDayEntries.map(({ day, entry }) => ({
      id: `${entry.id}-${day}`,
      dates: [day],
      dateLabel: `${String(day).padStart(2, '0')} ${monthShort}`,
      title: entry.title,
      dayType: entry.dayType,
      scope: entry.scope,
      targetSummary:
        entry.scope === 'factory'
          ? 'Factory-wide'
          : (entry.targetIds ?? []).slice(0, 3).join(', '),
      description: entry.description,
      grouped: false,
    }));
    return { perDayEntries, groupedItems: items };
  }

  // Group repeating weekly_off entries by entry.id while preserving individual date pills for click-to-jump
  const weeklyGroups = new Map<string, { entry: CalendarEntry; days: number[] }>();
  const nonGrouped: DayInformationListItem[] = [];

  for (const { day, entry } of perDayEntries) {
    if (entry.recurrence === 'weekly' && entry.dayType === 'weekly_off') {
      const grp = weeklyGroups.get(entry.id) ?? { entry, days: [] };
      grp.days.push(day);
      weeklyGroups.set(entry.id, grp);
    } else {
      nonGrouped.push({
        id: `${entry.id}-${day}`,
        dates: [day],
        dateLabel: `${String(day).padStart(2, '0')} ${monthShort}`,
        title: entry.title,
        dayType: entry.dayType,
        scope: entry.scope,
        targetSummary:
          entry.scope === 'factory'
            ? 'Factory-wide'
            : (entry.targetIds ?? []).slice(0, 3).join(', '),
        description: entry.description,
        grouped: false,
      });
    }
  }

  const groupedWeekly: DayInformationListItem[] = Array.from(weeklyGroups.values()).map(({ entry, days }) => ({
    id: `grp-${entry.id}`,
    dates: days,
    dateLabel: days.map((d) => `${String(d).padStart(2, '0')} ${monthShort}`).join(', '),
    title: entry.title,
    dayType: entry.dayType,
    scope: entry.scope,
    targetSummary:
      entry.scope === 'factory'
        ? 'Factory-wide'
        : (entry.targetIds ?? []).slice(0, 3).join(', '),
    description: entry.description,
    grouped: true,
  }));

  const combined = [...nonGrouped, ...groupedWeekly].sort(
    (a, b) => (a.dates[0] ?? 99) - (b.dates[0] ?? 99)
  );

  return { perDayEntries, groupedItems: combined };
}

/**
 * Projects legacy period.holidays map from SystemSettings.calendarEntries for backwards-compatible period snapshots.
 */
export function derivePeriodHolidaysMap(
  year: number,
  month: number,
  daysInMonth: number,
  settings: SystemSettings
): Record<number, string> {
  const map: Record<number, string> = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const info = resolveDayCalendar(year, month, d, settings);
    const nonWeekly = info.entries.filter((e) => e.dayType !== 'weekly_off' && e.scope === 'factory');
    if (nonWeekly.length > 0) {
      map[d] = nonWeekly[0].title;
    }
  }
  return map;
}
