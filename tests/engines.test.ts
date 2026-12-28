import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultRotationGroups, createDefaultSettings } from '../src/data/defaultPolicies.ts';
import {
  computeRawAttendanceHours,
  computeShiftSpanMinutes,
  validateAndNormalizeAttendance,
} from '../src/engines/attendanceParser.ts';
import { buildDayInformationList, resolveDayCalendar } from '../src/engines/calendarEngine.ts';
import { evaluateCoffConversion, summarizeEmployeeCoffLedger } from '../src/engines/coffEngine.ts';
import { migrateLegacySnapshot } from '../src/engines/migration.ts';
import { evaluateMonthlyOt } from '../src/engines/otEngine.ts';
import { detectRosterConflicts, generateMonthlyRosterFromGroups } from '../src/engines/rotationEngine.ts';
import { calculateDailyWorkingHours } from '../src/engines/workingHoursEngine.ts';
import type { CellRecord, CoffLedgerEntry, EmployeeRow, OtRecord } from '../src/types/attendance.ts';

test('strict attendance parser accepts A/B/C/G, multi-shift, partial hours, and rejects L/OFF/COFF', () => {
  const blank = validateAndNormalizeAttendance('');
  assert.equal(blank.valid, true);
  assert.equal(blank.canonicalCode, '');
  assert.deepEqual(blank.shifts, []);

  const single = validateAndNormalizeAttendance('a');
  assert.equal(single.valid, true);
  assert.equal(single.canonicalCode, 'A');

  const partial = validateAndNormalizeAttendance('A:7');
  assert.equal(partial.valid, true);
  assert.equal(partial.canonicalCode, 'A:7');
  assert.deepEqual(partial.shifts, [{ shift: 'A', actualHours: 7 }]);

  const multi = validateAndNormalizeAttendance('B,A');
  assert.equal(multi.valid, true);
  assert.equal(multi.canonicalCode, 'A,B');

  const multiPartial = validateAndNormalizeAttendance('A:7,B:4');
  assert.equal(multiPartial.valid, true);
  assert.equal(multiPartial.canonicalCode, 'A:7,B:4');
  assert.equal(multiPartial.shifts[0].actualHours, 7);
  assert.equal(multiPartial.shifts[1].actualHours, 4);

  const mixed = validateAndNormalizeAttendance('C:6,G');
  assert.equal(mixed.valid, true);
  assert.equal(mixed.canonicalCode, 'C:6,G');

  for (const invalid of ['L', 'OFF', 'COFF', 'A,B:4', 'X', 'A:28']) {
    const res = validateAndNormalizeAttendance(invalid);
    assert.equal(res.valid, false, `Expected "${invalid}" to be rejected`);
  }
});

test('overnight Shift C span computes 480 minutes across midnight', () => {
  const settings = createDefaultSettings();
  assert.equal(computeShiftSpanMinutes(settings.shifts.C), 480);
  const rawHours = computeRawAttendanceHours([{ shift: 'C', actualHours: 6 }, { shift: 'G' }], settings.shifts);
  assert.equal(rawHours, 14);
});

test('calendar engine resolves factory weekly offs, employee overrides, and Day Information panel entries', () => {
  const settings = createDefaultSettings();
  settings.calendarEntries.push({
    id: 'cal-maint-14',
    title: 'Factory Maintenance',
    dayType: 'maintenance',
    recurrence: 'once',
    date: '2026-12-14',
    scope: 'factory',
    isActive: true,
    updatedBy: 'Admin',
    updatedAt: '2026-12-01T00:00:00Z',
  });

  // Dec 6, 2026 is a Sunday
  const sunInfo = resolveDayCalendar(2026, 12, 6, settings);
  assert.equal(sunInfo.isWeeklyOff, true);
  assert.equal(sunInfo.entries[0].title, 'Sunday Leave');

  // Dec 25, 2026 is Christmas
  const xmas = resolveDayCalendar(2026, 12, 25, settings);
  assert.equal(xmas.isHoliday, true);
  assert.equal(xmas.entries[0].title, 'Christmas Holiday');

  const dayList = buildDayInformationList(2026, 12, 31, settings, { groupRepeatingWeeklyOffs: true });
  assert.ok(dayList.groupedItems.some((item) => item.title === 'Factory Maintenance' && item.dates[0] === 14));
  const sundayGroup = dayList.groupedItems.find((item) => item.title === 'Sunday Leave');
  assert.ok(sundayGroup && sundayGroup.dates.length === 4); // Dec 6, 13, 20, 27
});

test('working hours and combined OT engine avoids double-counting daily and weekly overtime', () => {
  const settings = createDefaultSettings();
  const emp: EmployeeRow = {
    id: 'A022',
    name: 'ARUN',
    category: 'CL',
    departmentOrContractor: 'ANNAI ENTERPRISES',
    status: 'active',
    doj: '2023-08-02',
  };

  // Dec 1: worked A:8,B:4 = 12h gross on a regular working day -> 4h daily OT potential
  const cell: CellRecord = {
    code: 'A:8,B:4',
    shifts: [{ shift: 'A', actualHours: 8 }, { shift: 'B', actualHours: 4 }],
    version: 1,
    updatedBy: 'Tester',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const daily = calculateDailyWorkingHours(emp, cell, 2026, 12, 1, settings);
  assert.equal(daily.netActualHours, 12);
  assert.equal(daily.additionalWorkingHours, 4);
  assert.equal(daily.shortfallHours, 0);

  // Explicit OT record attached independently
  const otRecords: OtRecord[] = [
    {
      id: 'ot-1',
      periodKey: '2026-12',
      empId: 'A022',
      dayIdx: 0,
      otShift: 'B',
      hours: 4,
      minutes: 0,
      totalHours: 4,
      reason: 'Production requirement',
      status: 'approved',
      createdBy: 'Sup',
      updatedBy: 'Admin',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  // Build full week (Mon-Sat Dec 7..12 = 8h/day = 48h regular + 12h day 1 -> regular bucket does not exceed 48h)
  const row: CellRecord[] = Array.from({ length: 31 }, () => ({
    code: '',
    shifts: [],
    version: 1,
    updatedBy: 'Sys',
    updatedAt: '',
  }));
  row[0] = cell;
  for (let d = 7; d <= 12; d++) {
    row[d - 1] = { code: 'A', shifts: [{ shift: 'A' }], version: 1, updatedBy: 'Sys', updatedAt: '' };
  }
  const otSummary = evaluateMonthlyOt(emp, row, otRecords, 2026, 12, 31, settings);
  assert.equal(otSummary.approvedOtHours, 4);
  assert.equal(otSummary.potentialOtHours, 4);
});

test('COFF conversion & ledger calculates net balance accurately', () => {
  const settings = createDefaultSettings();
  const staff: EmployeeRow = {
    id: 'S015',
    name: 'SUDHAKAR M',
    category: 'STAFF',
    departmentOrContractor: 'PRODUCTION',
    status: 'active',
  };
  const conv = evaluateCoffConversion(
    8,
    staff,
    { isWeeklyOff: true, isHoliday: false, isExtraShift: false },
    settings.coffPolicy
  );
  assert.equal(conv.eligible, true);
  assert.equal(conv.credits, 1);

  const ledger: CoffLedgerEntry[] = [
    {
      id: 'c1',
      empId: 'S015',
      date: '2026-12-06',
      periodKey: '2026-12',
      type: 'earned',
      hours: 8,
      credits: 1,
      reason: 'Sunday duty',
      createdAt: '',
      createdBy: 'HR',
    },
    {
      id: 'c2',
      empId: 'S015',
      date: '2026-12-10',
      periodKey: '2026-12',
      type: 'utilised',
      hours: 4,
      credits: 0.5,
      reason: 'Half day COFF',
      createdAt: '',
      createdBy: 'HR',
    },
  ];
  const summary = summarizeEmployeeCoffLedger('S015', ledger, settings.coffPolicy);
  assert.equal(summary.balanceDays, 0.5);
});

test('legacy snapshot migration cleanly separates L, COFF, and B+C:7 OT records', () => {
  const now = '2026-12-17T00:00:00Z';
  const emp: EmployeeRow = {
    id: 'S046',
    name: 'SANTHOSH KUMAR D',
    category: 'STAFF',
    departmentOrContractor: 'PRODUCTION',
    status: 'active',
  };
  const cells: CellRecord[] = Array.from({ length: 31 }, () => ({
    code: '',
    version: 1,
    updatedBy: 'Seed',
    updatedAt: now,
  }));
  cells[0] = { code: 'B+C:7', version: 1, updatedBy: 'Seed', updatedAt: now };
  cells[1] = { code: 'L', version: 1, updatedBy: 'Seed', updatedAt: now };
  cells[2] = { code: 'COFF', version: 1, updatedBy: 'Seed', updatedAt: now };

  const migrated = migrateLegacySnapshot({
    revision: 1,
    activePeriod: '2026-12',
    employees: [emp],
    departments: [],
    savedViews: [],
    auditLog: [],
    periods: {
      '2026-12': {
        periodKey: '2026-12',
        year: 2026,
        month: 12,
        label: 'December 2026',
        daysInMonth: 31,
        locked: false,
        cells: { S046: cells },
        holidays: { 25: 'Christmas' },
        familyGroup: {},
      },
    },
  });

  const decCells = migrated.periods['2026-12'].cells.S046;
  assert.equal(decCells[0].code, 'B,C');
  assert.equal(decCells[1].code, ''); // L moved to leaveRecords
  assert.equal(decCells[2].code, ''); // COFF moved to coffLedger

  const decOts = migrated.otRecords['2026-12'];
  assert.equal(decOts.length, 1);
  assert.equal(decOts[0].otShift, 'C');
  assert.equal(decOts[0].totalHours, 7);
  assert.equal(migrated.leaveRecords.length, 1);
  assert.ok(migrated.coffLedger.some((c) => c.type === 'utilised'));
});

test('shift rotation generator produces planned roster and detects C->A turnaround conflict', () => {
  const groups = createDefaultRotationGroups();
  const rosters = generateMonthlyRosterFromGroups({
    periodKey: '2026-12',
    year: 2026,
    month: 12,
    daysInMonth: 31,
    groups,
  });
  assert.ok(rosters.length > 0);
  // Force a C -> A quick turnaround conflict on S090 day 1 -> day 2
  const idx = rosters.findIndex((r) => r.empId === 'S090' && r.dayIdx === 0);
  const idxNext = rosters.findIndex((r) => r.empId === 'S090' && r.dayIdx === 1);
  rosters[idx].plannedShift = 'C';
  rosters[idxNext].plannedShift = 'A';
  const conflicts = detectRosterConflicts(
    rosters,
    [{ id: 'S090', name: 'SELVAKUMAR N', category: 'STAFF', departmentOrContractor: 'PRODUCTION', status: 'active' }],
    '2026-12'
  );
  assert.ok(conflicts.some((c) => c.empId === 'S090' && c.dayIdx === 1));
});
