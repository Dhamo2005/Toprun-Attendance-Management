import type {
  CoffLedgerEntry,
  EmployeeLeaveRecord,
  EmployeeRow,
  OtRecord,
  PeriodData,
  ShiftCode,
  ShiftConfig,
  SyncStateSnapshot,
  SystemSettings,
} from '../types/attendance.ts';
import { formatShiftDetails, isValidShiftCode, validateAndNormalizeAttendance } from './attendanceParser.ts';
import { derivePeriodHolidaysMap, formatIsoDate } from './calendarEngine.ts';
import { DEFAULT_SHIFTS, createDefaultRotationGroups, createDefaultSettings } from '../data/defaultPolicies.ts';

export const CURRENT_SCHEMA_VERSION = 2;

export interface MigrationInput {
  revision: number;
  activePeriod: string;
  periods: Record<string, PeriodData>;
  employees: EmployeeRow[];
  departments: SyncStateSnapshot['departments'];
  savedViews: SyncStateSnapshot['savedViews'];
  auditLog: SyncStateSnapshot['auditLog'];
  schemaVersion?: number;
  settings?: SystemSettings;
  otRecords?: Record<string, OtRecord[]>;
  leaveRecords?: EmployeeLeaveRecord[];
  coffLedger?: CoffLedgerEntry[];
  rotationGroups?: SyncStateSnapshot['rotationGroups'];
  rosters?: SyncStateSnapshot['rosters'];
  closings?: SyncStateSnapshot['closings'];
}

/**
 * Idempotently migrates legacy string-based cell codes ("L", "COFF", "B+C:4", "A:2", "C:7")
 * into:
 *  - strict A/B/C/G attendance cells with structured `DailyShiftDetail[]`
 *  - independent `OtRecord[]` preserving exact historical OT hours
 *  - `EmployeeLeaveRecord[]` for legacy "L" cells
 *  - `CoffLedgerEntry[]` for legacy "COFF" cells
 *  - Settings calendar entries from period holidays
 */
export function migrateLegacySnapshot(
  raw: MigrationInput,
  shifts: Record<ShiftCode, ShiftConfig> = DEFAULT_SHIFTS
): SyncStateSnapshot {
  const settings: SystemSettings = raw.settings ?? createDefaultSettings();
  const otRecordsByPeriod: Record<string, OtRecord[]> = structuredClone(raw.otRecords ?? {});
  const leaveRecords: EmployeeLeaveRecord[] = Array.isArray(raw.leaveRecords)
    ? [...raw.leaveRecords]
    : [];
  const coffLedger: CoffLedgerEntry[] = Array.isArray(raw.coffLedger) ? [...raw.coffLedger] : [];
  const rotationGroups = Array.isArray(raw.rotationGroups)
    ? raw.rotationGroups
    : createDefaultRotationGroups();
  const rosters = raw.rosters ?? {};
  const closings = raw.closings ?? {};

  const now = new Date().toISOString();
  const periods: Record<string, PeriodData> = {};

  // Merge any custom period holidays into settings.calendarEntries if not yet present
  for (const period of Object.values(raw.periods ?? {})) {
    for (const [dayKey, reason] of Object.entries(period.holidays ?? {})) {
      const day = Number(dayKey);
      if (!Number.isInteger(day) || day < 1 || day > period.daysInMonth || !reason) continue;
      const dateStr = formatIsoDate(period.year, period.month, day);
      const exists = settings.calendarEntries.some(
        (e) => e.recurrence === 'once' && e.date === dateStr && e.scope === 'factory'
      );
      if (!exists) {
        settings.calendarEntries.push({
          id: `cal-migrated-${dateStr}`,
          title: reason,
          dayType: 'public_holiday',
          recurrence: 'once',
          date: dateStr,
          scope: 'factory',
          description: 'Migrated from period holiday calendar',
          isActive: true,
          updatedBy: 'Migration',
          updatedAt: now,
        });
      }
    }
  }

  const existingLeaveKeys = new Set(
    leaveRecords.map((l) => `${l.periodKey}:${l.empId}:${l.dayIdx}`)
  );
  const existingCoffKeys = new Set(
    coffLedger.map((c) => `${c.periodKey}:${c.empId}:${c.date}:${c.type}`)
  );
  const existingOtKeys = new Set<string>();
  for (const [pk, list] of Object.entries(otRecordsByPeriod)) {
    for (const o of list) {
      existingOtKeys.add(`${pk}:${o.empId}:${o.dayIdx}:${o.migrated ? 'mig' : o.id}`);
    }
  }

  for (const [pk, period] of Object.entries(raw.periods ?? {})) {
    if (!otRecordsByPeriod[pk]) otRecordsByPeriod[pk] = [];
    const nextCells: Record<string, PeriodData['cells'][string]> = {};

    for (const [empId, row] of Object.entries(period.cells ?? {})) {
      nextCells[empId] = row.map((cell, dayIdx) => {
        // Already migrated & normalized
        if (cell.shifts && Array.isArray(cell.shifts)) {
          return cell;
        }
        const rawCode = String(cell.code ?? '').trim().toUpperCase();
        if (!rawCode) {
          return { ...cell, code: '', shifts: [] };
        }

        // Legacy Leave ("L") -> EmployeeLeaveRecord + blank attendance cell
        if (rawCode === 'L') {
          const leaveKey = `${pk}:${empId}:${dayIdx}`;
          if (!existingLeaveKeys.has(leaveKey)) {
            existingLeaveKeys.add(leaveKey);
            leaveRecords.push({
              id: `leave-mig-${pk}-${empId}-${dayIdx}`,
              empId,
              periodKey: pk,
              dayIdx,
              leaveType: 'personal',
              duration: 'full',
              reason: cell.remark || 'Migrated from legacy attendance code L',
              status: 'approved',
              migrated: true,
              updatedBy: cell.updatedBy || 'Migration',
              updatedAt: cell.updatedAt || now,
            });
          }
          return {
            ...cell,
            code: '',
            shifts: [],
            remark: cell.remark,
          };
        }

        // Legacy COFF ("COFF") -> CoffLedgerEntry + blank attendance cell
        if (rawCode === 'COFF') {
          const dateStr = formatIsoDate(period.year, period.month, dayIdx + 1);
          const coffKey = `${pk}:${empId}:${dateStr}:utilised`;
          if (!existingCoffKeys.has(coffKey)) {
            existingCoffKeys.add(coffKey);
            coffLedger.push({
              id: `coff-mig-${pk}-${empId}-${dayIdx}`,
              empId,
              date: dateStr,
              periodKey: pk,
              type: 'utilised',
              hours: 8,
              credits: 1,
              reason: cell.remark || 'Migrated from legacy COFF entry',
              approvedBy: cell.updatedBy || 'Migration',
              createdAt: cell.updatedAt || now,
              createdBy: 'Migration',
            });
          }
          return {
            ...cell,
            code: '',
            shifts: [],
            remark: cell.remark,
          };
        }

        // Legacy single or multi-shift with optional :otHours suffix (e.g. "B+C:7", "A:2", "B:8.5", "B+C")
        const colonIdx = rawCode.indexOf(':');
        const shiftPartRaw = colonIdx >= 0 ? rawCode.slice(0, colonIdx) : rawCode;
        const hrsPartRaw = colonIdx >= 0 ? rawCode.slice(colonIdx + 1) : '';
        const shiftLetters = shiftPartRaw
          .split(/[+,;\s]+/)
          .map((s) => s.trim())
          .filter(isValidShiftCode);

        if (shiftLetters.length > 0) {
          const uniqueShifts = Array.from(new Set(shiftLetters));
          const details = uniqueShifts.map((s) => ({ shift: s }));
          const canonicalCode = formatShiftDetails(details);

          // In legacy system, ":X" stored overtime hours (e.g. A:2 = Shift A + 2h OT, B+C:7 = Shift B,C + 7h OT)
          const parsedOt = hrsPartRaw ? Number(hrsPartRaw) : 0;
          if (Number.isFinite(parsedOt) && parsedOt > 0) {
            const migKey = `${pk}:${empId}:${dayIdx}:mig`;
            if (!existingOtKeys.has(migKey)) {
              existingOtKeys.add(migKey);
              const wholeH = Math.floor(parsedOt);
              const mins = Math.round((parsedOt - wholeH) * 60);
              const attributedShift = uniqueShifts[uniqueShifts.length - 1];
              otRecordsByPeriod[pk].push({
                id: `ot-mig-${pk}-${empId}-${dayIdx}`,
                periodKey: pk,
                empId,
                dayIdx,
                otShift: attributedShift,
                hours: wholeH,
                minutes: mins,
                totalHours: Number(parsedOt.toFixed(2)),
                reason: 'Migrated Legacy Entry',
                status: 'approved',
                approvalStage: 'completed',
                approvedBy: cell.updatedBy || 'Imported Excel',
                approvedAt: cell.updatedAt || now,
                migrated: true,
                createdBy: cell.updatedBy || 'Imported Excel',
                updatedBy: cell.updatedBy || 'Imported Excel',
                updatedAt: cell.updatedAt || now,
              });
            }
          }

          return {
            ...cell,
            code: canonicalCode,
            shifts: details,
          };
        }

        // Strict normalization fallback if already valid modern string (e.g. "A:7,B:4")
        const modern = validateAndNormalizeAttendance(rawCode);
        if (modern.valid) {
          return {
            ...cell,
            code: modern.canonicalCode,
            shifts: modern.shifts,
          };
        }

        return { ...cell, code: '', shifts: [] };
      });
    }

    periods[pk] = {
      ...period,
      cells: nextCells,
      holidays: derivePeriodHolidaysMap(period.year, period.month, period.daysInMonth, settings),
    };
  }

  // Seed initial COFF earned credits for employees who utilised COFF in Dec 2026 so balances start non-negative
  for (const utilised of coffLedger) {
    if (utilised.type === 'utilised' && utilised.createdBy === 'Migration') {
      const hasEarned = coffLedger.some(
        (c) => c.empId === utilised.empId && c.type === 'earned'
      );
      if (!hasEarned) {
        coffLedger.push({
          id: `coff-mig-credit-${utilised.empId}`,
          empId: utilised.empId,
          date: '2026-11-29',
          periodKey: utilised.periodKey,
          type: 'earned',
          hours: 16,
          credits: 2,
          reason: 'Opening COFF balance carried forward',
          approvedBy: 'System Migration',
          createdAt: now,
          createdBy: 'Migration',
        });
      }
    }
  }

  void shifts;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: raw.revision,
    activePeriod: raw.activePeriod,
    periods,
    employees: raw.employees,
    departments: raw.departments,
    savedViews: raw.savedViews,
    auditLog: raw.auditLog,
    settings,
    otRecords: otRecordsByPeriod,
    leaveRecords,
    coffLedger,
    rotationGroups,
    rosters,
    closings,
  };
}
