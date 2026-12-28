import React, { useMemo, useState } from 'react';
import {
  Archive,
  Lock,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  Unlock,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  computeRetentionForRange,
  getPeriodBounds,
  MONTH_NAMES,
} from '../data/seedDecember2026';
import { getCellShiftDetails } from '../engines/attendanceParser';
import { getCoffBalanceMap } from '../engines/coffEngine';
import { evaluateMonthlyOt } from '../engines/otEngine';
import { calculateMonthlyWorkingHours } from '../engines/workingHoursEngine';
import type {
  AuditEntry,
  Category,
  CoffLedgerEntry,
  ConnectedOperator,
  EmployeeLeaveRecord,
  EmployeeRow,
  FamilyGroupRow,
  OtRecord,
  PeriodData,
  ShiftCode,
  ShiftRosterEntry,
  SystemSettings,
  UserRole,
} from '../types/attendance';
import {
  downloadCsv,
  downloadExcelWorkbook,
  downloadJson,
  downloadMultiSectionCsv,
} from '../utils/exportUtils';
import { EmployeeAvatar } from './EmployeeAvatar';
import { ExportMenu } from './ExportMenu';

export function OverallSummaryView({
  period,
  employees,
  otRecords,
  leaveRecords,
}: {
  period: PeriodData;
  employees: EmployeeRow[];
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
}) {
  const [daySlice, setDaySlice] = useState<'d1_10' | 'd11_20' | 'd21_end' | 'full'>('d1_10');
  const monthShort = MONTH_NAMES[period.month - 1]?.slice(0, 3) ?? 'Mon';

  const days = useMemo(() => {
    const all = Array.from({ length: period.daysInMonth }, (_, i) => i + 1);
    if (daySlice === 'd1_10') return all.slice(0, 10);
    if (daySlice === 'd11_20') return all.slice(10, 20);
    if (daySlice === 'd21_end') return all.slice(20);
    return all;
  }, [daySlice, period.daysInMonth]);

  const buildOverallMatrixTable = (fullMonth: boolean) => {
    const targetDays = fullMonth
      ? Array.from({ length: period.daysInMonth }, (_, i) => i + 1)
      : days;
    const headers: string[] = ['Category / Metric'];
    for (const d of targetDays) {
      headers.push(
        `${d} ${monthShort} A`,
        `${d} ${monthShort} B`,
        `${d} ${monthShort} C`,
        `${d} ${monthShort} G`,
        `${d} ${monthShort} Tot`
      );
    }
    headers.push('Range Sum');

    const rows: (string | number)[][] = [];
    for (const cat of ['STAFF', 'DET', 'TRAINEE', 'CL'] as const) {
      const catEmps = employees.filter((e) => e.category === cat);
      let rangeSum = 0;
      const line: (string | number)[] = [cat];
      for (const d of targetDays) {
        const cIdx = d - 1;
        const counts = (['A', 'B', 'C', 'G'] as ShiftCode[]).map(
          (s) =>
            catEmps.filter((emp) =>
              getCellShiftDetails(period.cells[emp.id]?.[cIdx]).some((det) => det.shift === s)
            ).length
        );
        const tot = counts[0] + counts[1] + counts[2] + counts[3];
        rangeSum += tot;
        line.push(counts[0], counts[1], counts[2], counts[3], tot);
      }
      line.push(rangeSum);
      rows.push(line);
    }

    let otRangeSum = 0;
    const otLine: (string | number)[] = ['OT (hours)'];
    for (const d of targetDays) {
      const cIdx = d - 1;
      const ot = otRecords
        .filter((o) => o.periodKey === period.periodKey && o.dayIdx === cIdx && o.status !== 'rejected')
        .reduce((acc, o) => acc + o.totalHours, 0);
      otRangeSum += ot;
      otLine.push('', '', '', '', Number(ot.toFixed(1)));
    }
    otLine.push(Number(otRangeSum.toFixed(1)));
    rows.push(otLine);

    let leaveRangeSum = 0;
    const leaveLine: (string | number)[] = ['Leave (entries)'];
    for (const d of targetDays) {
      const cIdx = d - 1;
      const lv = leaveRecords.filter(
        (l) => l.periodKey === period.periodKey && l.dayIdx === cIdx
      ).length;
      leaveRangeSum += lv;
      leaveLine.push('', '', '', '', lv);
    }
    leaveLine.push(leaveRangeSum);
    rows.push(leaveLine);

    return { headers, rows };
  };

  const exportOverallMatrixExcel = async (fullMonth: boolean) => {
    const { headers, rows } = buildOverallMatrixTable(fullMonth);
    await downloadExcelWorkbook(
      `overall-matrix-${period.periodKey}-${fullMonth ? 'full' : daySlice}.xlsx`,
      [
        {
          title: 'Overall Matrix',
          headers,
          rows,
          stickyColumnsCount: 1,
        },
      ]
    );
  };

  const exportOverallMatrixCsv = (fullMonth: boolean) => {
    const { headers, rows } = buildOverallMatrixTable(fullMonth);
    downloadCsv(
      `overall-matrix-${period.periodKey}-${fullMonth ? 'full' : daySlice}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs shrink-0">
        <span className="text-slate-600 dark:text-slate-300 font-medium">
          Daily Category × Shift Summary · {period.label}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
            {(
              [
                { id: 'd1_10', label: 'Days 1–10' },
                { id: 'd11_20', label: 'Days 11–20' },
                { id: 'd21_end', label: `Days 21–${period.daysInMonth}` },
                { id: 'full', label: 'Full Month' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDaySlice(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                  daySlice === opt.id
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <ExportMenu
            options={[
              {
                id: 'matrix-full-xlsx',
                label: 'Export Full Month Matrix (.xlsx)',
                description: `All ${period.daysInMonth} days + OT hours in Excel workbook`,
                onSelect: () => exportOverallMatrixExcel(true),
              },
              {
                id: 'matrix-visible-xlsx',
                label: 'Export Visible Range (.xlsx)',
                description: `Days ${days[0] ?? 1}–${days[days.length - 1] ?? period.daysInMonth} in Excel`,
                onSelect: () => exportOverallMatrixExcel(false),
              },
              {
                id: 'matrix-visible',
                label: 'Export Visible Range (CSV)',
                description: `Days ${days[0] ?? 1}–${days[days.length - 1] ?? period.daysInMonth} category × shift totals`,
                onSelect: () => exportOverallMatrixCsv(false),
              },
              {
                id: 'matrix-full',
                label: 'Export Full Month Matrix (CSV)',
                description: `All ${period.daysInMonth} days + OT hours for ${period.label}`,
                onSelect: () => exportOverallMatrixCsv(true),
              },
            ]}
          />
        </div>
      </div>

      <section className="flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
            <tr>
              <th
                rowSpan={2}
                className="sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-left font-semibold min-w-[120px]"
              >
                Category
              </th>
              {days.map((d) => (
                <th
                  key={d}
                  colSpan={5}
                  className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center font-semibold"
                >
                  {d} {monthShort}
                </th>
              ))}
              <th
                rowSpan={2}
                className="sticky right-0 z-30 bg-slate-100 dark:bg-slate-800 border-b border-l border-slate-200 dark:border-slate-700 px-3 py-2 text-right font-semibold min-w-[80px]"
              >
                Range Sum
              </th>
            </tr>
            <tr>
              {days.map((d) => (
                <React.Fragment key={d}>
                  <th className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1 text-center text-blue-700 dark:text-blue-300">A</th>
                  <th className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1 text-center text-amber-700 dark:text-amber-300">B</th>
                  <th className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1 text-center text-violet-700 dark:text-violet-300">C</th>
                  <th className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1 text-center text-emerald-700 dark:text-emerald-300">G</th>
                  <th className="border-b border-r border-slate-200 dark:border-slate-700 px-2 py-1 text-center font-bold">Tot</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {(['STAFF', 'DET', 'TRAINEE', 'CL'] as const).map((cat) => {
              const catEmps = employees.filter((e) => e.category === cat);
              let rangeSum = 0;
              return (
                <tr key={cat} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <th className="sticky left-0 z-10 bg-white dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left font-semibold">
                    {cat}
                  </th>
                  {days.map((d) => {
                    const cIdx = d - 1;
                    const counts = (['A', 'B', 'C', 'G'] as ShiftCode[]).map((s) =>
                      catEmps.filter((emp) =>
                        getCellShiftDetails(period.cells[emp.id]?.[cIdx]).some((det) => det.shift === s)
                      ).length
                    );
                    const total = counts[0] + counts[1] + counts[2] + counts[3];
                    rangeSum += total;
                    return (
                      <React.Fragment key={d}>
                        <td className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono">{counts[0]}</td>
                        <td className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono">{counts[1]}</td>
                        <td className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono">{counts[2]}</td>
                        <td className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono">{counts[3]}</td>
                        <td className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono font-bold bg-slate-50/70 dark:bg-slate-800/30">{total}</td>
                      </React.Fragment>
                    );
                  })}
                  <td className="sticky right-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-l border-slate-200 dark:border-slate-800 px-3 py-2.5 text-right font-mono font-bold">
                    {rangeSum}
                  </td>
                </tr>
              );
            })}
            <tr className="bg-teal-50/50 dark:bg-teal-950/20 font-semibold">
              <th className="sticky left-0 z-10 bg-teal-50 dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left text-teal-800 dark:text-teal-300">
                OT (hours)
              </th>
              {(() => {
                let otRangeSum = 0;
                return (
                  <>
                    {days.map((d) => {
                      const cIdx = d - 1;
                      const ot = otRecords
                        .filter(
                          (o) =>
                            o.periodKey === period.periodKey &&
                            o.dayIdx === cIdx &&
                            o.status !== 'rejected'
                        )
                        .reduce((acc, o) => acc + o.totalHours, 0);
                      otRangeSum += ot;
                      return (
                        <td
                          key={d}
                          colSpan={5}
                          className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono text-teal-800 dark:text-teal-300"
                        >
                          {ot.toFixed(1)}
                        </td>
                      );
                    })}
                    <td className="sticky right-0 z-10 bg-teal-50 dark:bg-slate-900 border-b border-l border-slate-200 dark:border-slate-800 px-3 py-2.5 text-right font-mono font-bold text-teal-800 dark:text-teal-300">
                      {otRangeSum.toFixed(1)}h
                    </td>
                  </>
                );
              })()}
            </tr>
            <tr className="bg-rose-50/40 dark:bg-rose-950/15 font-semibold">
              <th className="sticky left-0 z-10 bg-rose-50 dark:bg-slate-900 border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left text-rose-800 dark:text-rose-300">
                Leave (entries)
              </th>
              {(() => {
                let leaveRangeSum = 0;
                return (
                  <>
                    {days.map((d) => {
                      const cIdx = d - 1;
                      const lv = leaveRecords.filter(
                        (l) => l.periodKey === period.periodKey && l.dayIdx === cIdx
                      ).length;
                      leaveRangeSum += lv;
                      return (
                        <td
                          key={d}
                          colSpan={5}
                          className="border-b border-r border-slate-200 dark:border-slate-800 px-2 py-2.5 text-center font-mono text-rose-700 dark:text-rose-300"
                        >
                          {lv}
                        </td>
                      );
                    })}
                    <td className="sticky right-0 z-10 bg-rose-50 dark:bg-slate-900 border-b border-l border-slate-200 dark:border-slate-800 px-3 py-2.5 text-right font-mono font-bold text-rose-700 dark:text-rose-300">
                      {leaveRangeSum}
                    </td>
                  </>
                );
              })()}
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function FamilyGroupView({
  period,
  canEdit,
  onUpdateRow,
}: {
  period: PeriodData;
  canEdit: boolean;
  onUpdateRow: (key: string, row: FamilyGroupRow) => void;
}) {
  const [dayRange, setDayRange] = useState<'w1' | 'w2' | 'w3' | 'w4' | 'full'>('w1');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'A' | 'B' | 'C'>('ALL');
  const mm = String(period.month).padStart(2, '0');

  const days = useMemo(() => {
    const all = Array.from({ length: period.daysInMonth }, (_, i) => i + 1);
    if (dayRange === 'w1') return all.slice(0, 7);
    if (dayRange === 'w2') return all.slice(7, 14);
    if (dayRange === 'w3') return all.slice(14, 21);
    if (dayRange === 'w4') return all.slice(21);
    return all;
  }, [dayRange, period.daysInMonth]);

  const shifts = useMemo(
    () => (shiftFilter === 'ALL' ? (['A', 'B', 'C'] as const) : ([shiftFilter] as const)),
    [shiftFilter]
  );

  const rangeTotals = useMemo(() => {
    let plan = 0;
    let actual = 0;
    let absent = 0;
    let late = 0;
    let ot = 0;
    for (const d of days) {
      for (const s of shifts) {
        const r = period.familyGroup[`${d}|${s}`];
        if (!r) continue;
        plan += r.plan;
        actual += r.actual;
        absent += r.absentCl + r.absentTrainee;
        late += r.late;
        ot += r.otHours;
      }
    }
    return {
      plan,
      actual,
      absentPct: plan > 0 ? ((absent / plan) * 100).toFixed(1) : '0.0',
      latePct: plan > 0 ? ((late / plan) * 100).toFixed(1) : '0.0',
      ot: ot.toFixed(1),
    };
  }, [days, period.familyGroup, shifts]);

  const buildFamilyGroupTable = (fullMonthAllShifts: boolean) => {
    const targetDays = fullMonthAllShifts
      ? Array.from({ length: period.daysInMonth }, (_, i) => i + 1)
      : days;
    const targetShifts = fullMonthAllShifts ? (['A', 'B', 'C'] as const) : shifts;

    const headers = [
      'Date',
      'Shift',
      'Plan',
      'Actual',
      'New Manpower',
      'Absent Trainee',
      'Absent CL',
      'Absent %',
      'Late',
      'Late %',
      'Replace Late',
      '2-Shift Continue',
      'OT Hours',
    ];

    const rows: (string | number)[][] = [];
    for (const d of targetDays) {
      for (const s of targetShifts) {
        const row = period.familyGroup[`${d}|${s}`] ?? {
          plan: 0,
          actual: 0,
          newManpower: 0,
          absentTrainee: 0,
          absentCl: 0,
          late: 0,
          replaceLate: 0,
          twoShiftContinue: 0,
          otHours: 0,
        };
        const absentPct =
          row.plan > 0
            ? Number((((row.absentCl + row.absentTrainee) / row.plan) * 100).toFixed(1))
            : 0;
        const latePct = row.plan > 0 ? Number(((row.late / row.plan) * 100).toFixed(1)) : 0;
        rows.push([
          `${String(d).padStart(2, '0')}.${mm}.${period.year}`,
          s,
          row.plan,
          row.actual,
          row.newManpower,
          row.absentTrainee,
          row.absentCl,
          `${absentPct}%`,
          row.late,
          `${latePct}%`,
          row.replaceLate,
          row.twoShiftContinue,
          row.otHours,
        ]);
      }
    }

    return { headers, rows };
  };

  const exportFamilyGroupExcel = async (fullMonthAllShifts: boolean) => {
    const { headers, rows } = buildFamilyGroupTable(fullMonthAllShifts);
    await downloadExcelWorkbook(
      `family-group-${period.periodKey}-${fullMonthAllShifts ? 'full' : `${dayRange}-${shiftFilter}`}.xlsx`,
      [
        {
          title: 'Family Group',
          headers,
          rows,
          stickyColumnsCount: 2,
        },
      ]
    );
  };

  const exportFamilyGroupCsv = (fullMonthAllShifts: boolean) => {
    const { headers, rows } = buildFamilyGroupTable(fullMonthAllShifts);
    downloadCsv(
      `family-group-${period.periodKey}-${fullMonthAllShifts ? 'full' : `${dayRange}-${shiftFilter}`}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          <span className="font-medium text-slate-600 dark:text-slate-300">
            {period.label} · Summary:
          </span>
          <span className="font-mono">Plan <b>{rangeTotals.plan}</b></span>
          <span className="font-mono">Actual <b>{rangeTotals.actual}</b></span>
          <span className="font-mono text-rose-700 dark:text-rose-300">Absent <b>{rangeTotals.absentPct}%</b></span>
          <span className="font-mono text-amber-700 dark:text-amber-300">Late <b>{rangeTotals.latePct}%</b></span>
          <span className="font-mono text-teal-700 dark:text-teal-300">OT <b>{rangeTotals.ot}h</b></span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
            {(['ALL', 'A', 'B', 'C'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setShiftFilter(s)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  shiftFilter === s
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {s === 'ALL' ? 'All Shifts' : `Shift ${s}`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
            {(
              [
                { id: 'w1', label: '1–7' },
                { id: 'w2', label: '8–14' },
                { id: 'w3', label: '15–21' },
                { id: 'w4', label: `22–${period.daysInMonth}` },
                { id: 'full', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDayRange(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  dayRange === opt.id
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <ExportMenu
            options={[
              {
                id: 'family-full-xlsx',
                label: 'Export Full Month Manpower (.xlsx)',
                description: `All ${period.daysInMonth} days × Shifts A, B, C in Excel`,
                onSelect: () => exportFamilyGroupExcel(true),
              },
              {
                id: 'family-visible-xlsx',
                label: 'Export Visible Range (.xlsx)',
                description: `Selected days (${days[0] ?? 1}–${days[days.length - 1] ?? period.daysInMonth}) in Excel`,
                onSelect: () => exportFamilyGroupExcel(false),
              },
              {
                id: 'family-visible',
                label: 'Export Visible Range (CSV)',
                description: `Selected days (${days[0] ?? 1}–${days[days.length - 1] ?? period.daysInMonth}) & shift filter`,
                onSelect: () => exportFamilyGroupCsv(false),
              },
              {
                id: 'family-full',
                label: 'Export Full Month Manpower (CSV)',
                description: `All ${period.daysInMonth} days × Shifts A, B, C for ${period.label}`,
                onSelect: () => exportFamilyGroupCsv(true),
              },
            ]}
          />
        </div>
      </div>

      <section className="flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800">
            <tr>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-left">Date</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-center">Shift</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Plan</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Actual</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">New</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Absent Trainee</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Absent CL</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Absent %</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Late</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Late %</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">Replace</th>
              <th className="border-b border-r border-slate-200 dark:border-slate-700 px-3 py-2 text-right">2-Shift</th>
              <th className="border-b border-slate-200 dark:border-slate-700 px-3 py-2 text-right">OT Hrs</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) =>
              shifts.map((shift, idx) => {
                const key = `${d}|${shift}`;
                const row = period.familyGroup[key] ?? {
                  plan: 0,
                  actual: 0,
                  newManpower: 0,
                  absentTrainee: 0,
                  absentCl: 0,
                  late: 0,
                  replaceLate: 0,
                  twoShiftContinue: 0,
                  otHours: 0,
                };
                const absentPct = row.plan > 0 ? (((row.absentCl + row.absentTrainee) / row.plan) * 100).toFixed(1) : '0.0';
                const latePct = row.plan > 0 ? ((row.late / row.plan) * 100).toFixed(1) : '0.0';

                const numInput = (field: keyof FamilyGroupRow, step = '1') => (
                  <input
                    type="number"
                    min={0}
                    step={step}
                    disabled={!canEdit}
                    value={Number(row[field] ?? 0)}
                    onChange={(e) =>
                      onUpdateRow(key, { ...row, [field]: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-14 text-right font-mono px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent disabled:opacity-60"
                  />
                );

                return (
                  <tr key={key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {idx === 0 && (
                      <td
                        rowSpan={shifts.length}
                        className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2 font-mono font-medium align-top"
                      >
                        {String(d).padStart(2, '0')}.{mm}.{period.year}
                      </td>
                    )}
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-center font-semibold">
                      {shift}
                    </td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('plan')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('actual')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('newManpower')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('absentTrainee')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('absentCl')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-right font-mono">{absentPct}%</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('late')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-3 py-2 text-right font-mono">{latePct}%</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('replaceLate')}</td>
                    <td className="border-b border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('twoShiftContinue')}</td>
                    <td className="border-b border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right">{numInput('otHours', '0.5')}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function ClAnalysisView({
  period,
  employees,
  settings,
  otRecords,
  leaveRecords,
  coffLedger,
  rosters = [],
  onOpenEmployee,
}: {
  period: PeriodData;
  employees: EmployeeRow[];
  settings: SystemSettings;
  otRecords: OtRecord[];
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  rosters?: ShiftRosterEntry[];
  onOpenEmployee: (emp: EmployeeRow) => void;
}) {
  const [selectedYear, setSelectedYear] = useState<number>(period.year);
  const [catScope, setCatScope] = useState<'ALL' | Category>('ALL');

  const availableYears = useMemo(() => {
    const years = new Set<number>([2024, 2025, 2026, period.year]);
    for (const emp of employees) {
      if (emp.doj) years.add(Number(emp.doj.slice(0, 4)));
      if (emp.dor) years.add(Number(emp.dor.slice(0, 4)));
    }
    return Array.from(years)
      .filter((y) => Number.isFinite(y) && y >= 2020 && y <= 2035)
      .sort((a, b) => a - b);
  }, [employees, period.year]);

  const scopedEmployees = useMemo(
    () => (catScope === 'ALL' ? employees : employees.filter((e) => e.category === catScope)),
    [catScope, employees]
  );

  // Yearly Retention Table (Multi-Year History)
  const yearlyMetrics = useMemo(
    () =>
      availableYears.map((yr) => ({
        year: yr,
        ...computeRetentionForRange(scopedEmployees, `${yr}-01-01`, `${yr}-12-31`, String(yr)),
      })),
    [availableYears, scopedEmployees]
  );

  const selectedYearMetrics = useMemo(
    () =>
      yearlyMetrics.find((m) => m.year === selectedYear) ??
      computeRetentionForRange(
        scopedEmployees,
        `${selectedYear}-01-01`,
        `${selectedYear}-12-31`,
        String(selectedYear)
      ),
    [scopedEmployees, selectedYear, yearlyMetrics]
  );

  // Monthly Retention & Join/Exit Trend for Selected Year
  const monthlyTrend = useMemo(
    () =>
      MONTH_NAMES.map((mName, idx) => {
        const { start, end } = getPeriodBounds(selectedYear, idx + 1);
        return {
          month: idx + 1,
          short: mName.slice(0, 3),
          ...computeRetentionForRange(scopedEmployees, start, end, mName),
        };
      }),
    [scopedEmployees, selectedYear]
  );

  // Retention by Category (for Selected Year)
  const byCategoryRetention = useMemo(
    () =>
      (['STAFF', 'DET', 'TRAINEE', 'CL'] as const).map((cat) => {
        const subset = employees.filter((e) => e.category === cat);
        return {
          category: cat,
          ...computeRetentionForRange(
            subset,
            `${selectedYear}-01-01`,
            `${selectedYear}-12-31`,
            cat
          ),
        };
      }),
    [employees, selectedYear]
  );

  // Exit Reason Breakdown across history
  const exitBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const emp of scopedEmployees) {
      if (emp.status === 'resigned' || emp.status === 'terminated' || emp.dor) {
        const reason = emp.exitReason || 'Unspecified';
        map[reason] = (map[reason] ?? 0) + 1;
      }
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [scopedEmployees]);

  // Average Tenure (in months) across active workforce
  const avgTenureMonths = useMemo(() => {
    const active = scopedEmployees.filter((e) => e.status === 'active' || e.status === 'hold');
    if (active.length === 0) return 0;
    const refMs = new Date(`${selectedYear}-12-31`).getTime();
    let totalMonths = 0;
    for (const emp of active) {
      const dojMs = new Date(emp.doj ?? '2024-01-01').getTime();
      const months = Math.max(0, (refMs - dojMs) / (1000 * 60 * 60 * 24 * 30.4375));
      totalMonths += months;
    }
    return Number((totalMonths / active.length).toFixed(1));
  }, [scopedEmployees, selectedYear]);

  // Joiners & Exits Register for Selected Year (or recent)
  const lifecycleRegister = useMemo(() => {
    const yearStr = String(selectedYear);
    return scopedEmployees
      .filter((e) => e.doj?.startsWith(yearStr) || e.dor?.startsWith(yearStr))
      .sort((a, b) => (b.dor ?? b.doj ?? '').localeCompare(a.dor ?? a.doj ?? ''));
  }, [scopedEmployees, selectedYear]);

  // Active Period CL Attendance, Leave & OT Breakdown
  const clEmps = useMemo(() => {
    const periodOts = otRecords.filter(
      (o) => o.periodKey === period.periodKey && o.status !== 'rejected'
    );
    const periodLeaves = leaveRecords.filter((l) => l.periodKey === period.periodKey);
    return employees
      .filter((e) => e.category === 'CL')
      .map((emp) => {
        const row = period.cells[emp.id] ?? [];
        const presentDays = row.filter((rec) => getCellShiftDetails(rec).length > 0).length;
        const leaveDays = periodLeaves
          .filter((l) => l.empId === emp.id)
          .reduce((acc, l) => acc + (l.duration === 'half' ? 0.5 : 1), 0);
        const otHours = periodOts
          .filter((o) => o.empId === emp.id)
          .reduce((acc, o) => acc + o.totalHours, 0);
        return { emp, presentDays, leaveDays, otHours };
      });
  }, [employees, leaveRecords, otRecords, period.cells, period.periodKey]);

  // Working Hours, Shortfall, OT Pay vs COFF & Roster Adherence for scoped workforce
  const workforceAnalytics = useMemo(() => {
    const coffBalances = getCoffBalanceMap(employees, settings, coffLedger);
    let totalActualHours = 0;
    let totalShortfallHours = 0;
    let totalAdditionalHours = 0;
    let totalPayableOtHours = 0;
    let totalCoffOtHours = 0;
    let totalPendingOtHours = 0;
    let totalRosterMatches = 0;
    let totalRosterChecks = 0;

    const categoryHours: Record<
      Category,
      { headcount: number; actualHours: number; shortfall: number; otPay: number; otCoff: number }
    > = {
      STAFF: { headcount: 0, actualHours: 0, shortfall: 0, otPay: 0, otCoff: 0 },
      DET: { headcount: 0, actualHours: 0, shortfall: 0, otPay: 0, otCoff: 0 },
      TRAINEE: { headcount: 0, actualHours: 0, shortfall: 0, otPay: 0, otCoff: 0 },
      CL: { headcount: 0, actualHours: 0, shortfall: 0, otPay: 0, otCoff: 0 },
    };

    const periodRosters = rosters.filter((r) => r.periodKey === period.periodKey);

    for (const emp of scopedEmployees) {
      const row = period.cells[emp.id] ?? [];
      const empOts = otRecords.filter(
        (o) => o.periodKey === period.periodKey && o.empId === emp.id
      );
      const wh = calculateMonthlyWorkingHours(
        emp,
        row,
        period.year,
        period.month,
        period.daysInMonth,
        settings,
        period.holidays
      );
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

      totalActualHours += wh.netActualWorkingHours;
      totalShortfallHours += wh.shortfallHours;
      totalAdditionalHours += wh.additionalWorkingHours;
      totalPayableOtHours += ot.otPaymentHours;
      totalCoffOtHours += ot.coffEligibleHours;
      totalPendingOtHours += ot.pendingOtHours;

      const bucket = categoryHours[emp.category];
      bucket.headcount += 1;
      bucket.actualHours += wh.netActualWorkingHours;
      bucket.shortfall += wh.shortfallHours;
      bucket.otPay += ot.otPaymentHours;
      bucket.otCoff += ot.coffEligibleHours;

      const empRosters = periodRosters.filter((r) => r.empId === emp.id);
      for (const r of empRosters) {
        const details = getCellShiftDetails(period.cells[emp.id]?.[r.dayIdx]);
        if (details.length > 0) {
          totalRosterChecks += 1;
          if (details.some((d) => d.shift === r.plannedShift)) {
            totalRosterMatches += 1;
          }
        }
      }
    }

    const totalCoffDays = scopedEmployees.reduce(
      (acc, emp) => acc + (coffBalances.get(emp.id)?.balanceDays ?? 0),
      0
    );
    const adherencePct =
      totalRosterChecks > 0 ? Number(((totalRosterMatches / totalRosterChecks) * 100).toFixed(1)) : null;

    return {
      totalActualHours: Number(totalActualHours.toFixed(1)),
      totalShortfallHours: Number(totalShortfallHours.toFixed(1)),
      totalAdditionalHours: Number(totalAdditionalHours.toFixed(1)),
      totalPayableOtHours: Number(totalPayableOtHours.toFixed(1)),
      totalCoffOtHours: Number(totalCoffOtHours.toFixed(1)),
      totalPendingOtHours: Number(totalPendingOtHours.toFixed(1)),
      totalCoffDays: Number(totalCoffDays.toFixed(2)),
      adherencePct,
      totalRosterChecks,
      totalRosterMatches,
      categoryHours,
    };
  }, [coffLedger, otRecords, period, rosters, scopedEmployees, settings]);

  const byContractor = useMemo(() => {
    const map: Record<string, { headcount: number; present: number; leave: number; ot: number }> = {};
    for (const item of clEmps) {
      const key = item.emp.departmentOrContractor;
      if (!map[key]) map[key] = { headcount: 0, present: 0, leave: 0, ot: 0 };
      map[key].headcount += 1;
      map[key].present += item.presentDays;
      map[key].leave += item.leaveDays;
      map[key].ot += item.otHours;
    }
    return Object.entries(map);
  }, [clEmps]);

  const bySupervisor = useMemo(() => {
    const map: Record<string, { headcount: number; present: number; leave: number; ot: number }> = {};
    for (const item of clEmps) {
      const key = item.emp.supervisor ?? 'UNASSIGNED';
      if (!map[key]) map[key] = { headcount: 0, present: 0, leave: 0, ot: 0 };
      map[key].headcount += 1;
      map[key].present += item.presentDays;
      map[key].leave += item.leaveDays;
      map[key].ot += item.otHours;
    }
    return Object.entries(map);
  }, [clEmps]);

  const maxOt = Math.max(1, ...clEmps.map((e) => e.otHours));

  const buildRetentionSections = () => [
    {
      title: 'Multi-Year Retention',
      headers: ['Year', 'Start Headcount', 'Joined', 'Resigned/Exited', 'Retained', 'End Headcount', 'Retain Ratio %', 'Turnover %'],
      rows: yearlyMetrics.map((y) => [
        y.year,
        y.startHeadcount,
        y.joined,
        y.exited,
        y.retained,
        y.endHeadcount,
        `${y.retainRatioPct.toFixed(1)}%`,
        `${y.turnoverPct.toFixed(1)}%`,
      ]),
    },
    {
      title: `By Category (${selectedYear})`,
      headers: ['Category', 'Start', 'Joined', 'Exited', 'End', 'Retain Ratio %'],
      rows: byCategoryRetention.map((c) => [
        c.category,
        c.startHeadcount,
        c.joined,
        c.exited,
        c.endHeadcount,
        `${c.retainRatioPct.toFixed(1)}%`,
      ]),
    },
    {
      title: `Monthly Trend (${selectedYear})`,
      headers: ['Month', 'End Headcount', 'Joined', 'Exited', 'Retain %'],
      rows: monthlyTrend.map((m) => [
        `${m.short} ${selectedYear}`,
        m.endHeadcount,
        m.joined,
        m.exited,
        `${m.retainRatioPct.toFixed(1)}%`,
      ]),
    },
    {
      title: 'Exit Reasons',
      headers: ['Exit Reason', 'Count'],
      rows: exitBreakdown.length > 0 ? exitBreakdown.map(([reason, count]) => [reason, count]) : [['No exits recorded', 0]],
    },
  ];

  const buildClSummarySections = () => [
    {
      title: 'CL by Contractor',
      headers: ['Contractor', 'Headcount', 'Present Days', 'Leave Days', 'OT Hours'],
      rows: byContractor.map(([name, s]) => [name, s.headcount, s.present, s.leave, Number(s.ot.toFixed(1))]),
    },
    {
      title: 'CL by Supervisor',
      headers: ['Supervisor', 'Headcount', 'Present Days', 'Leave Days', 'OT Hours'],
      rows: bySupervisor.map(([name, s]) => [name, s.headcount, s.present, s.leave, Number(s.ot.toFixed(1))]),
    },
    {
      title: 'CL OT Leaderboard',
      headers: ['ID', 'Name', 'Contractor', 'Present Days', 'Leave Days', 'OT Hours'],
      rows: [...clEmps]
        .sort((a, b) => b.otHours - a.otHours)
        .map((item) => [
          item.emp.id,
          item.emp.name,
          item.emp.departmentOrContractor,
          item.presentDays,
          item.leaveDays,
          Number(item.otHours.toFixed(1)),
        ]),
    },
  ];

  const buildWorkingHoursSections = () => [
    {
      title: `Hours & OT Summary (${period.label})`,
      headers: [
        'Category',
        'Headcount',
        'Actual Working Hrs',
        'Shortfall Hrs',
        'Payable OT Hrs',
        'COFF OT Hrs',
      ],
      rows: (['STAFF', 'DET', 'TRAINEE', 'CL'] as Category[]).map((cat) => {
        const c = workforceAnalytics.categoryHours[cat];
        return [
          cat,
          c.headcount,
          Number(c.actualHours.toFixed(1)),
          Number(c.shortfall.toFixed(1)),
          Number(c.otPay.toFixed(1)),
          Number(c.otCoff.toFixed(1)),
        ];
      }),
    },
  ];

  const exportAnalysisExcel = async () => {
    await downloadExcelWorkbook(
      `retention-and-cl-analysis-${selectedYear}-${period.periodKey}.xlsx`,
      [
        ...buildRetentionSections(),
        ...buildWorkingHoursSections(),
        {
          title: `Joiners & Exits ${selectedYear}`,
          headers: ['ID', 'Name', 'Category', 'Dept/Contractor', 'Joined (DOJ)', 'Exited (DOR)', 'Standing', 'Reason / Note'],
          rows: lifecycleRegister.map((emp) => [
            emp.id,
            emp.name,
            emp.category,
            emp.departmentOrContractor,
            emp.doj ?? '',
            emp.dor ?? '',
            emp.status,
            emp.exitReason || emp.notes || '',
          ]),
        },
        ...buildClSummarySections(),
      ]
    );
  };

  const exportRetentionReportCsv = () => {
    downloadMultiSectionCsv(
      `workforce-retention-${selectedYear}-${catScope.toLowerCase()}.csv`,
      buildRetentionSections()
    );
  };

  const exportJoinersResignationsCsv = () => {
    downloadCsv(
      `joiners-resignations-${selectedYear}-${catScope.toLowerCase()}.csv`,
      ['ID', 'Name', 'Category', 'Dept/Contractor', 'Joined (DOJ)', 'Exited (DOR)', 'Standing', 'Reason / Note'],
      lifecycleRegister.map((emp) => [
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        emp.doj ?? '',
        emp.dor ?? '',
        emp.status,
        emp.exitReason || emp.notes || '',
      ])
    );
  };

  const exportClSummaryCsv = () => {
    downloadMultiSectionCsv(`cl-analysis-${period.periodKey}.csv`, buildClSummarySections());
  };

  const exportAnalyticsJson = () => {
    downloadJson(`retention-and-cl-analysis-${selectedYear}-${period.periodKey}.json`, {
      selectedYear,
      categoryScope: catScope,
      activePeriod: period.periodKey,
      avgTenureMonths,
      selectedYearMetrics,
      yearlyMetrics,
      byCategoryRetention,
      monthlyTrend,
      exitBreakdown,
      lifecycleRegister,
      workforceAnalytics,
      clByContractor: byContractor,
      clBySupervisor: bySupervisor,
    });
  };

  return (
    <section className="flex flex-col gap-5 overflow-y-auto pr-0.5">
      {/* Retention Controls Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Workforce Retention Ratio & CL Analysis</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Multi-year employee retain ratio = (Retained from start of period ÷ Starting headcount) × 100
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
            {(['ALL', 'STAFF', 'DET', 'TRAINEE', 'CL'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatScope(cat)}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                  catScope === cat
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat === 'ALL' ? 'All Groups' : cat}
              </button>
            ))}
          </div>
          <select
            aria-label="Retention analysis year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-semibold"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Year {y}
              </option>
            ))}
          </select>
          <ExportMenu
            options={[
              {
                id: 'analysis-xlsx',
                label: 'Export Retention & CL Workbook (.xlsx)',
                description: `8-sheet Excel workbook: Retention, Joiners/Exits & CL Breakdown`,
                onSelect: exportAnalysisExcel,
              },
              {
                id: 'retention-csv',
                label: 'Export Retention Report (CSV)',
                description: `Multi-year, category & ${selectedYear} monthly retain ratios`,
                onSelect: exportRetentionReportCsv,
              },
              {
                id: 'lifecycle-csv',
                label: `Export ${selectedYear} Joiners & Exits (CSV)`,
                description: `${lifecycleRegister.length} lifecycle records with exit reasons`,
                onSelect: exportJoinersResignationsCsv,
              },
              {
                id: 'cl-summary-csv',
                label: `Export CL & OT Summary (${period.label}) (CSV)`,
                description: 'Contractor, supervisor & OT leaderboard tables',
                onSelect: exportClSummaryCsv,
              },
              {
                id: 'analysis-json',
                label: 'Export Full Analytics Bundle (JSON)',
                description: 'Complete structured retention & CL breakdown',
                onSelect: exportAnalyticsJson,
              },
            ]}
          />
        </div>
      </div>

      {/* Retention KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            <span>Employee Retain Ratio ({selectedYear})</span>
            <TrendingUp className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-1.5 text-slate-900 dark:text-white">
            {selectedYearMetrics.retainRatioPct.toFixed(1)}%
          </div>
          <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-1">
            {selectedYearMetrics.retained}/{selectedYearMetrics.startHeadcount} retained · {selectedYearMetrics.turnoverPct}% turnover
          </div>
        </div>

        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-gradient-to-br from-blue-50 to-white dark:from-blue-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-300 font-medium">
            <span>Year-End Headcount</span>
            <UserCheck className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-1.5 text-slate-900 dark:text-white">
            {selectedYearMetrics.endHeadcount}
          </div>
          <div className="text-xs text-blue-700/80 dark:text-blue-300/80 mt-1">
            Avg tenure {avgTenureMonths} months
          </div>
        </div>

        <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/70 bg-gradient-to-br from-indigo-50 to-white dark:from-indigo-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-indigo-700 dark:text-indigo-300 font-medium">
            <span>Joined in {selectedYear}</span>
            <UserPlus className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-1.5 text-slate-900 dark:text-white">
            +{selectedYearMetrics.joined}
          </div>
          <div className="text-xs text-indigo-700/80 dark:text-indigo-300/80 mt-1">
            Started year with {selectedYearMetrics.startHeadcount}
          </div>
        </div>

        <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/70 bg-gradient-to-br from-rose-50 to-white dark:from-rose-950/50 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-rose-700 dark:text-rose-300 font-medium">
            <span>Resigned / Exited ({selectedYear})</span>
            <UserMinus className="w-4 h-4 opacity-80" />
          </div>
          <div className="text-2xl font-bold font-mono mt-1.5 text-slate-900 dark:text-white">
            -{selectedYearMetrics.exited}
          </div>
          <div className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-1">
            {exitBreakdown[0] ? `Top reason: ${exitBreakdown[0][0]}` : 'No exits recorded'}
          </div>
        </div>
      </div>

      {/* Multi-Year Comparison & Monthly Retain Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">01. Multi-Year Retention Ratio History</h3>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-left">Year</th>
                <th className="py-2 text-right">Start</th>
                <th className="py-2 text-right">Joined</th>
                <th className="py-2 text-right">Resigned</th>
                <th className="py-2 text-right">End</th>
                <th className="py-2 text-right">Retain Ratio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {yearlyMetrics.map((row) => (
                <tr
                  key={row.year}
                  onClick={() => setSelectedYear(row.year)}
                  className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                    row.year === selectedYear ? 'bg-blue-50/60 dark:bg-blue-950/30 font-semibold' : ''
                  }`}
                >
                  <td className="py-2.5 font-mono">{row.year}</td>
                  <td className="py-2.5 text-right font-mono">{row.startHeadcount}</td>
                  <td className="py-2.5 text-right font-mono text-indigo-700 dark:text-indigo-300">+{row.joined}</td>
                  <td className="py-2.5 text-right font-mono text-rose-700 dark:text-rose-300">-{row.exited}</td>
                  <td className="py-2.5 text-right font-mono">{row.endHeadcount}</td>
                  <td className="py-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {row.retainRatioPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-5 mb-2">
            Retention by Workforce Category ({selectedYear})
          </h4>
          <div className="flex flex-col gap-2 text-xs tabular-nums">
            {byCategoryRetention.map((c) => (
              <div key={c.category} className="flex items-center gap-3">
                <span className="w-16 font-semibold">{c.category}</span>
                <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600"
                    style={{ width: `${Math.min(100, c.retainRatioPct)}%` }}
                  />
                </div>
                <span className="w-24 text-right font-mono text-slate-500">
                  +{c.joined} / -{c.exited}
                </span>
                <span className="w-14 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                  {c.retainRatioPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Monthly Trend & Exit Reasons */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-sm font-semibold mb-3">02. Monthly Joiners, Exits & Retain % ({selectedYear})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-1.5 text-left">Month</th>
                    <th className="py-1.5 text-right">Headcount</th>
                    <th className="py-1.5 text-right">Joined</th>
                    <th className="py-1.5 text-right">Exited</th>
                    <th className="py-1.5 text-right">Retain %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {monthlyTrend.map((m) => (
                    <tr key={m.month} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-1.5 font-medium">{m.short} {selectedYear}</td>
                      <td className="py-1.5 text-right font-mono">{m.endHeadcount}</td>
                      <td className="py-1.5 text-right font-mono text-indigo-700 dark:text-indigo-300">
                        {m.joined > 0 ? `+${m.joined}` : '0'}
                      </td>
                      <td className="py-1.5 text-right font-mono text-rose-700 dark:text-rose-300">
                        {m.exited > 0 ? `-${m.exited}` : '0'}
                      </td>
                      <td className="py-1.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                        {m.retainRatioPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {exitBreakdown.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-semibold mb-2">All-Time Exit Reasons</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                {exitBreakdown.map(([reason, count]) => (
                  <span key={reason} className="text-slate-600 dark:text-slate-300">
                    {reason}: <b className="font-mono text-slate-900 dark:text-white">{count}</b>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Joiners & Resignations Lifecycle Register */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold mb-3">
          03. Joiners & Resignations in {selectedYear} ({lifecycleRegister.length})
        </h3>
        {lifecycleRegister.length === 0 ? (
          <p className="text-xs text-slate-500">No joiners or resignations recorded in {selectedYear}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-left">Employee</th>
                  <th className="py-2 text-left">Category / Dept</th>
                  <th className="py-2 text-left">Joined</th>
                  <th className="py-2 text-left">Exited</th>
                  <th className="py-2 text-left">Standing</th>
                  <th className="py-2 text-left">Reason / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {lifecycleRegister.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpenEmployee(emp)}
                        className="inline-flex items-center gap-2 font-semibold text-blue-700 dark:text-blue-400 hover:underline text-left cursor-pointer"
                      >
                        <EmployeeAvatar name={emp.name} photoUrl={emp.photoUrl} size="xs" />
                        <span>{emp.id} · {emp.name}</span>
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-slate-500">
                      {emp.category} · {emp.departmentOrContractor}
                    </td>
                    <td className="py-2 pr-3 font-mono">{emp.doj || '—'}</td>
                    <td className="py-2 pr-3 font-mono">{emp.dor || '—'}</td>
                    <td className="py-2 pr-3 font-medium">
                      <span
                        className={
                          emp.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : emp.status === 'hold'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }
                      >
                        {emp.status === 'active'
                          ? 'Active'
                          : emp.status === 'hold'
                          ? 'On Hold'
                          : emp.status === 'terminated'
                          ? 'Terminated'
                          : 'Resigned'}
                      </span>
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">
                      {emp.exitReason || emp.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Period CL Contractor / Supervisor Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">04. CL by Contractor ({period.label})</h3>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-left">Contractor</th>
                <th className="py-2 text-right">Headcount</th>
                <th className="py-2 text-right">Present</th>
                <th className="py-2 text-right">Leave</th>
                <th className="py-2 text-right">OT Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {byContractor.map(([name, s]) => (
                <tr key={name}>
                  <td className="py-2.5 font-medium">{name}</td>
                  <td className="py-2.5 text-right font-mono">{s.headcount}</td>
                  <td className="py-2.5 text-right font-mono">{s.present}</td>
                  <td className="py-2.5 text-right font-mono">{s.leave}</td>
                  <td className="py-2.5 text-right font-mono font-semibold">{s.ot.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-3">05. CL by Supervisor ({period.label})</h3>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-left">Supervisor</th>
                <th className="py-2 text-right">Headcount</th>
                <th className="py-2 text-right">Present</th>
                <th className="py-2 text-right">Leave</th>
                <th className="py-2 text-right">OT Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bySupervisor.map(([name, s]) => (
                <tr key={name}>
                  <td className="py-2.5 font-medium">{name}</td>
                  <td className="py-2.5 text-right font-mono">{s.headcount}</td>
                  <td className="py-2.5 text-right font-mono">{s.present}</td>
                  <td className="py-2.5 text-right font-mono">{s.leave}</td>
                  <td className="py-2.5 text-right font-mono font-semibold">{s.ot.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold">
            07. Working Hours, Shortfall, OT Pay vs COFF & Roster Adherence · {period.label}
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Scope: {catScope === 'ALL' ? 'All Categories' : catScope} ({scopedEmployees.length} staff)
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4 text-xs tabular-nums">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800">
            <div className="text-slate-500">Actual Working Hrs</div>
            <div className="text-lg font-bold font-mono mt-0.5">
              {workforceAnalytics.totalActualHours}h
            </div>
            <div className="text-[11px] text-slate-400">
              +{workforceAnalytics.totalAdditionalHours}h additional
            </div>
          </div>
          <div className="p-3 rounded-lg bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50">
            <div className="text-rose-700 dark:text-rose-300">Working Shortfall</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-rose-700 dark:text-rose-300">
              {workforceAnalytics.totalShortfallHours}h
            </div>
            <div className="text-[11px] text-rose-600/80 dark:text-rose-400/80">
              Below std shift hrs
            </div>
          </div>
          <div className="p-3 rounded-lg bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/80 dark:border-teal-900/50">
            <div className="text-teal-700 dark:text-teal-300">OT Pay vs COFF</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-teal-700 dark:text-teal-300">
              {workforceAnalytics.totalPayableOtHours}h / {workforceAnalytics.totalCoffOtHours}h
            </div>
            <div className="text-[11px] text-teal-600/80 dark:text-teal-400/80">
              Pending manual: {workforceAnalytics.totalPendingOtHours}h
            </div>
          </div>
          <div className="p-3 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-900/50">
            <div className="text-indigo-700 dark:text-indigo-300">COFF Balance</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-indigo-700 dark:text-indigo-300">
              {workforceAnalytics.totalCoffDays}d
            </div>
            <div className="text-[11px] text-indigo-600/80 dark:text-indigo-400/80">
              Remaining across scope
            </div>
          </div>
          <div className="p-3 rounded-lg bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-900/50">
            <div className="text-blue-700 dark:text-blue-300">Roster Adherence</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-blue-700 dark:text-blue-300">
              {workforceAnalytics.adherencePct !== null ? `${workforceAnalytics.adherencePct}%` : '—'}
            </div>
            <div className="text-[11px] text-blue-600/80 dark:text-blue-400/80">
              {workforceAnalytics.totalRosterMatches}/{workforceAnalytics.totalRosterChecks} planned matches
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-left">Category</th>
                <th className="py-2 text-right">Headcount</th>
                <th className="py-2 text-right">Actual Working Hrs</th>
                <th className="py-2 text-right">Shortfall Hrs</th>
                <th className="py-2 text-right">Payable OT Hrs</th>
                <th className="py-2 text-right">COFF OT Hrs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(['STAFF', 'DET', 'TRAINEE', 'CL'] as Category[]).map((cat) => {
                const c = workforceAnalytics.categoryHours[cat];
                return (
                  <tr key={cat} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 font-semibold">{cat}</td>
                    <td className="py-2 text-right font-mono">{c.headcount}</td>
                    <td className="py-2 text-right font-mono">{c.actualHours.toFixed(1)}h</td>
                    <td className="py-2 text-right font-mono text-rose-600 dark:text-rose-400">
                      {c.shortfall.toFixed(1)}h
                    </td>
                    <td className="py-2 text-right font-mono text-teal-700 dark:text-teal-300">
                      {c.otPay.toFixed(1)}h
                    </td>
                    <td className="py-2 text-right font-mono text-indigo-700 dark:text-indigo-300">
                      {c.otCoff.toFixed(1)}h
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold mb-3">08. CL Overtime Leaderboard · {period.label}</h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums">
          {[...clEmps]
            .sort((a, b) => b.otHours - a.otHours)
            .map((item) => (
              <div key={item.emp.id} className="py-2.5 flex items-center gap-3">
                <span className="font-mono w-12 text-slate-500">{item.emp.id}</span>
                <button
                  type="button"
                  onClick={() => onOpenEmployee(item.emp)}
                  className="inline-flex items-center gap-2 font-semibold w-44 truncate text-left text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <EmployeeAvatar name={item.emp.name} photoUrl={item.emp.photoUrl} size="xs" />
                  <span className="truncate">{item.emp.name}</span>
                </button>
                <span className="text-slate-500 hidden sm:inline w-44 truncate">
                  {item.emp.departmentOrContractor}
                </span>
                <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-600"
                    style={{ width: `${Math.round((item.otHours / maxOt) * 100)}%` }}
                  />
                </div>
                <span className="font-mono font-semibold w-14 text-right">{item.otHours.toFixed(1)}h</span>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

export function SettingsAndSyncView({
  period,
  periods,
  employees,
  revision,
  operators,
  offlineQueueCount,
  auditLog,
  operatorRole,
  onSelectPeriod,
  onUpdateHolidays,
  onTogglePeriodLock,
  onForceResync,
  onResetWorkspace,
}: {
  period: PeriodData;
  periods: Record<string, PeriodData>;
  employees: EmployeeRow[];
  revision: number;
  operators: ConnectedOperator[];
  offlineQueueCount: number;
  auditLog: AuditEntry[];
  operatorRole: UserRole;
  onSelectPeriod: (year: number, month: number) => void;
  onUpdateHolidays: (next: Record<number, string>) => void;
  onTogglePeriodLock: (locked: boolean, reason: string, scope?: 'month' | 'week' | 'day', targetKey?: number) => void;
  onForceResync: () => void;
  onResetWorkspace: () => void;
}) {
  const [newDay, setNewDay] = useState('');
  const [newReason, setNewReason] = useState('');
  const [lockReason, setLockReason] = useState('');
  const canLock = operatorRole === 'admin' || operatorRole === 'hr';

  const sortedPeriods = useMemo(
    () => Object.values(periods).sort((a, b) => b.periodKey.localeCompare(a.periodKey)),
    [periods]
  );

  const buildPeriodTable = () => {
    const header = [
      'Period',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Status',
      'DOJ',
      'DOR',
      ...Array.from({ length: period.daysInMonth }, (_, i) => `Day ${i + 1}`),
    ];
    const rows = employees.map((emp) => {
      const vals = Array.from(
        { length: period.daysInMonth },
        (_, i) => period.cells[emp.id]?.[i]?.code ?? ''
      );
      return [
        period.periodKey,
        emp.id,
        emp.name,
        emp.category,
        emp.departmentOrContractor,
        emp.supervisor ?? '',
        emp.status,
        emp.doj ?? '',
        emp.dor ?? '',
        ...vals,
      ];
    });
    return { header, rows };
  };

  const buildAllYearsTable = () => {
    const header = [
      'Period',
      'Locked',
      'ID',
      'Name',
      'Category',
      'Dept/Contractor',
      'Supervisor',
      'Status',
      'DOJ',
      'DOR',
      ...Array.from({ length: 31 }, (_, i) => `Day ${i + 1}`),
    ];
    const rows: (string | number)[][] = [];
    for (const p of sortedPeriods) {
      for (const emp of employees) {
        const vals = Array.from({ length: 31 }, (_, i) =>
          i < p.daysInMonth ? p.cells[emp.id]?.[i]?.code ?? '' : ''
        );
        rows.push([
          p.periodKey,
          p.locked ? 'Yes' : 'No',
          emp.id,
          emp.name,
          emp.category,
          emp.departmentOrContractor,
          emp.supervisor ?? '',
          emp.status,
          emp.doj ?? '',
          emp.dor ?? '',
          ...vals,
        ]);
      }
    }
    return { header, rows };
  };

  const exportArchiveWorkbookExcel = async () => {
    const activeTbl = buildPeriodTable();
    const allTbl = buildAllYearsTable();
    const holidayRows = Object.entries(period.holidays)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([d, r]) => [`${String(d).padStart(2, '0')}.${String(period.month).padStart(2, '0')}.${period.year}`, r]);

    await downloadExcelWorkbook(`workforce-attendance-archive-${period.periodKey}.xlsx`, [
      {
        title: period.label,
        headers: activeTbl.header,
        rows: activeTbl.rows,
        stickyColumnsCount: 3,
      },
      {
        title: 'All Stored Years',
        headers: allTbl.header,
        rows: allTbl.rows,
        stickyColumnsCount: 4,
      },
      {
        title: 'Holidays',
        headers: ['Date', 'Reason'],
        rows: holidayRows.length > 0 ? holidayRows : [['—', 'No holidays configured']],
      },
      {
        title: 'Audit Log',
        headers: ['Timestamp', 'Actor', 'Role', 'Target', 'Detail'],
        rows: auditLog.map((a) => [a.timestamp, a.actor, a.role, a.target, a.detail]),
      },
    ]);
  };

  const exportSinglePeriodExcel = async () => {
    const activeTbl = buildPeriodTable();
    await downloadExcelWorkbook(`workforce-attendance-${period.periodKey}.xlsx`, [
      {
        title: period.label,
        headers: activeTbl.header,
        rows: activeTbl.rows,
        stickyColumnsCount: 3,
      },
    ]);
  };

  const exportPeriodCsv = () => {
    const { header, rows } = buildPeriodTable();
    downloadCsv(`workforce-attendance-${period.periodKey}.csv`, header, rows);
  };

  const exportAllYearsCsv = () => {
    const { header, rows } = buildAllYearsTable();
    downloadCsv('workforce-attendance-all-years-archive.csv', header, rows);
  };

  const exportAuditLogCsv = () => {
    downloadCsv(
      `attendance-audit-log-rev-${revision}.csv`,
      ['Timestamp', 'Actor', 'Role', 'Target', 'Detail'],
      auditLog.map((a) => [a.timestamp, a.actor, a.role, a.target, a.detail])
    );
  };

  const exportWorkspaceBackupJson = () => {
    downloadJson(`attendance-workspace-backup-rev-${revision}.json`, {
      exportedAt: new Date().toISOString(),
      revision,
      activePeriod: period.periodKey,
      employees,
      periods,
      auditLog,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 overflow-y-auto pr-0.5">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">01. Centralised Sync & Export ({period.label})</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onForceResync}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Resync</span>
            </button>
            <ExportMenu
              variant="primary"
              options={[
                {
                  id: 'settings-archive-xlsx',
                  label: 'Export Multi-Year Archive (.xlsx)',
                  description: `4-sheet Excel: ${period.label}, All ${sortedPeriods.length} Months, Holidays & Audit`,
                  onSelect: exportArchiveWorkbookExcel,
                },
                {
                  id: 'settings-period-xlsx',
                  label: `Export ${period.label} Only (.xlsx)`,
                  description: `${employees.length} employees × ${period.daysInMonth} days in Excel`,
                  onSelect: exportSinglePeriodExcel,
                },
                {
                  id: 'settings-period-csv',
                  label: `Export ${period.label} (CSV)`,
                  description: `${employees.length} employees × ${period.daysInMonth} days`,
                  onSelect: exportPeriodCsv,
                },
                {
                  id: 'settings-all-years-csv',
                  label: 'Export All Stored Years (CSV)',
                  description: `Combined archive across ${sortedPeriods.length} stored month(s)`,
                  onSelect: exportAllYearsCsv,
                },
                {
                  id: 'settings-audit-csv',
                  label: 'Export Audit Log (CSV)',
                  description: `${auditLog.length} recorded changes & approvals`,
                  onSelect: exportAuditLogCsv,
                },
                {
                  id: 'settings-backup-json',
                  label: 'Export Full Workspace Backup (JSON)',
                  description: 'Complete multi-year snapshot & roster archive',
                  onSelect: exportWorkspaceBackupJson,
                },
              ]}
            />
          </div>
        </div>

        <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          <div className="py-2 flex justify-between">
            <dt className="text-slate-500">Server Revision</dt>
            <dd className="font-mono font-semibold">rev #{revision}</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-slate-500">Stored Monthly Archives</dt>
            <dd className="font-mono font-semibold">{sortedPeriods.length} months</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-slate-500">Queued Offline Edits</dt>
            <dd className="font-mono font-semibold">{offlineQueueCount}</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-slate-500">Connected Operators</dt>
            <dd className="font-mono font-semibold">{operators.length}</dd>
          </div>
        </dl>

        {/* Multi-Year Historical Archive List */}
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 mb-2">
            <Archive className="w-3.5 h-3.5" />
            <span>Multi-Year Attendance Archives</span>
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs border border-slate-200 dark:border-slate-800 rounded-lg px-3">
            {sortedPeriods.map((p) => (
              <div key={p.periodKey} className="py-2 flex items-center justify-between gap-2">
                <span className="font-medium">
                  {p.label}
                  {p.periodKey === period.periodKey && (
                    <span className="ml-1.5 text-[11px] text-blue-600 dark:text-blue-400">(active)</span>
                  )}
                </span>
                <div className="flex items-center gap-3">
                  <span className={p.locked ? 'text-amber-600 dark:text-amber-400 font-mono' : 'text-emerald-600 dark:text-emerald-400 font-mono'}>
                    {p.locked ? 'Locked' : 'Open'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPeriod(p.year, p.month)}
                    className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Granular Week & Month Locking (HR / Admin Only)
            </span>
            <span className="text-[11px] text-slate-500">
              {period.locked ? 'Month Locked' : 'Month Open'}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((wk) => {
              const isWkLocked = Boolean(period.lockedWeeks?.[wk]);
              return (
                <button
                  key={wk}
                  type="button"
                  disabled={!canLock}
                  onClick={() => onTogglePeriodLock(!isWkLocked, lockReason || `Week ${wk} toggle`, 'week', wk)}
                  className={`p-2 rounded-lg border text-xs font-mono font-medium flex flex-col items-center gap-1 disabled:opacity-55 cursor-pointer transition-colors ${
                    isWkLocked
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span className="text-[10px] uppercase opacity-75">Week {wk}</span>
                  {isWkLocked ? <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> : <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="text"
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
                placeholder="Lock/unlock reason"
                className="h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-transparent flex-1"
              />
              <button
                type="button"
                disabled={!canLock}
                onClick={() => onTogglePeriodLock(!period.locked, lockReason, 'month')}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {period.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{period.locked ? `Unlock Month` : `Lock Month`}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={!canLock}
              onClick={onResetWorkspace}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 disabled:opacity-40 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Seed</span>
            </button>
          </div>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <h2 className="text-base font-semibold">02. Holidays ({period.label}) & Audit Log</h2>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {Object.entries(period.holidays).length === 0 ? (
            <div className="py-2 text-slate-500">No holidays configured for {period.label}.</div>
          ) : (
            Object.entries(period.holidays)
              .sort((a, b) => Number(a[0]) - Number(b[0]))
              .map(([day, reason]) => (
                <div key={day} className="py-2 flex items-center justify-between gap-3">
                  <span className="font-mono">
                    {String(day).padStart(2, '0')}.{String(period.month).padStart(2, '0')}.{period.year}
                  </span>
                  <span className="flex-1 text-slate-600 dark:text-slate-300">{reason}</span>
                  {(operatorRole === 'admin' || operatorRole === 'hr') && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...period.holidays };
                        delete next[Number(day)];
                        onUpdateHolidays(next);
                      }}
                      className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))
          )}
        </div>
        {(operatorRole === 'admin' || operatorRole === 'hr') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = Number(newDay);
              if (d >= 1 && d <= period.daysInMonth) {
                onUpdateHolidays({ ...period.holidays, [d]: newReason.trim() || 'Holiday' });
                setNewDay('');
                setNewReason('');
              }
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="number"
              min={1}
              max={period.daysInMonth}
              placeholder="Day"
              value={newDay}
              onChange={(e) => setNewDay(e.target.value)}
              className="w-20 h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
            />
            <input
              type="text"
              placeholder="Holiday reason"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              className="flex-1 min-w-[140px] h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-transparent"
            />
            <button
              type="submit"
              className="h-8 px-3 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
            >
              Add
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold mb-2">Recent Audit Entries</div>
          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {auditLog.slice(0, 14).map((a) => (
              <div key={a.id} className="py-1.5 flex justify-between gap-2">
                <span className="truncate">
                  <span className="font-medium">{a.actor}</span> · {a.detail}
                </span>
                <span className="font-mono text-slate-400 shrink-0">
                  {new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
