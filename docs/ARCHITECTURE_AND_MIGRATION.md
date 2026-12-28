# Architecture & Data Migration Guide (Schema v2)

## 1. Codebase Audit & Structural Improvements

The Workforce Attendance Management System has been restructured from a legacy string-code model (where shift markers, leave codes like `L`, weekly offs `OFF`/`COFF`, and OT hours `A:2` were overloaded inside a single grid cell) into a policy-driven, multi-engine architecture while preserving all existing employee data (`116` December 2026 employees, multi-year historical archives, RBAC roles, WebSocket + BroadcastChannel + offline queue sync, and Excel/CSV/JSON exports).

### Key Domain Separation
1. **Attendance Grid (`CellRecord`) — Shift-Only (`A`, `B`, `C`, `G` or blank)**:
   - Grid cells accept **only** shift attendance codes (`A`, `A:7`, `B,C`, `A:7,B:4`, `C:6,G`) stored as both normalized `code` and structured `shifts?: DailyShiftDetail[]`.
   - `L`, `OFF`, `COFF`, and ambiguous multi-shift hour strings like `A,B:4` are rejected by `validateAndNormalizeAttendance`.
   - Blank `""` represents unrecorded attendance.
2. **Independent Overtime (`OtRecord[]`)**:
   - Overtime is stored per period in `snapshot.otRecords[periodKey]` independently of attendance cells.
   - Supervisors/HR/Admins manage OT via the cell `ClockPlus` icon (`OtDetailsPopover`), requiring an explicit `otShift` (`A`, `B`, `C`, `G`, or `EXTRA`), duration (`hours` + `minutes` or start/end auto-calc), configurable `reason`, and RBAC approval status (`pending | approved | rejected`).
3. **Individual Leave (`EmployeeLeaveRecord[]`) & Calendar Rules (`CalendarEntry[]`)**:
   - Individual employee leave (`annual`, `casual`, `sick`, `unpaid`, `personal`; `full` or `half`) is stored in `snapshot.leaveRecords` and managed via `EmployeeProfileDrawer`.
   - Factory/Department/Employee Weekly Offs, Public Holidays, Shutdowns, and Maintenance windows are unified under `SystemSettings.calendarEntries` supporting `once`, `weekly` (including `weekOfMonth`), and `date_range` recurrences, rendered in the pinned `DayInformationPanel`.
4. **Compensatory Off (`CoffLedgerEntry[]`) & Policy Engine (`SystemSettings`)**:
   - Every working hour rule, break deduction, rounding interval, OT mode (`daily | weekly | combined` without double counting), OT compensation split (Pay vs COFF), COFF conversion/expiry, and role permission matrix is driven by `SystemSettings` — never hardcoded.

---

## 2. Calculation Engines (`src/engines/`)

| Engine | Responsibility |
| --- | --- |
| `attendanceParser.ts` | Strict validation & normalization of `A`, `B`, `C`, `G` single/multi-shift entries with optional per-shift hours. Rejects `L`/`OFF`/`COFF` and ambiguous multi-shift hour strings. |
| `calendarEngine.ts` | Resolves per-day factory/department/employee holidays & weekly offs, merges legacy `period.holidays`, and builds chronological `DayInformationPanel` groups. |
| `workingHoursEngine.ts` | Computes gross vs net working hours, configured break deductions, rounding, shortfall hours, and additional hours above scheduled targets, honoring `PolicyAssignment` hierarchy (`employee > category > department > factory`). |
| `otEngine.ts` | Evaluates daily/weekly/combined automatic OT (without double counting) alongside manual `OtRecord[]`, enforcing caps and splitting compensation into Payable OT vs COFF-eligible hours. |
| `coffEngine.ts` | Computes per-employee COFF ledger credits, utilised days, expired entries, and remaining balances with manual HR/Admin adjustments. |
| `validationEngine.ts` | Generates actionable period alerts (`missing_attendance`, `invalid_entry`, `unexpected_hours`, `missing_ot_approval`, `excessive_ot`, `insufficient_rest`, `unexpected_shift_change`, `incomplete_monthly_attendance`). |
| `rotationEngine.ts` | Generates monthly planned `ShiftRosterEntry[]` from `RotationGroup` patterns (`cadenceDays`, `startDate`), supports day overrides, and detects night-to-morning (`C -> A`) quick-turnaround conflicts. |
| `closingEngine.ts` | Calculates the 16 Monthly Closing KPIs, coordinates the 12-step closing checklist, supervisor/HR sign-off, locking, and audit-logged Admin reopen workflow. |
| `migration.ts` | Idempotent `migrateLegacySnapshot` upgrading v1 snapshots in-place without losing historical cells or employees. |

---

## 3. Idempotent Legacy Data Migration (`migrateLegacySnapshot`)

When loading an older `schemaVersion < 2` snapshot (`server.ts` on disk restore and `useCentralSync.ts` on client cache hydrate):
1. Legacy `OFF` / `COFF` cell entries are cleared from the shift grid (`""`), while `COFF` usage is preserved in `coffLedger`.
2. Legacy `L` cell entries are converted into `EmployeeLeaveRecord` entries (`leaveType: 'casual'`, `duration: 'full'`).
3. Legacy `A:2` (single-shift `:hours` representing legacy extra OT hours in v1) is migrated by keeping the base shift (`A`) in the attendance cell and creating a corresponding `OtRecord` (`otShift: 'A'`, `status: 'approved'`), while preserving `A:7` or multi-shift `A:7,B:4` where explicitly representing shift hours.
4. Legacy `period.holidays` dates are converted into `CalendarEntry` items if not already present, and `SystemSettings` defaults (`defaultPolicies.ts`) are populated without overwriting customized settings.

---

## 4. Configurable Company Defaults (Central Settings Hub)

All operational defaults can be adjusted in **Settings** (`CentralSettingsHub.tsx`):
- **Shifts (`A/B/C/G`)**: Start/end times, overnight flag, unpaid break minutes, paid work minutes, half-day threshold, standard duty hours.
- **Working Hours Policies**: Calculation base (`net | gross`), break rules, rounding interval (`none | 5 | 15 | 30`), shortfall rules, and weekly/monthly targets.
- **Overtime Policies**: Calculation mode (`daily | weekly | combined`), daily/weekly thresholds, max daily/monthly OT caps, holiday/weekly-off multipliers, Pay vs COFF conversion mode, and configurable OT reason presets.
- **COFF & Ledger**: Earning triggers, conversion ratio (e.g. `8h = 1 day`), max balance cap, expiry window, and manual credit/debit ledger entries.
- **Calendar & Weekly Offs**: Factory/department/employee holidays, weekly offs, 2nd/4th Saturday rules, shutdowns, and maintenance windows.
- **Policy Assignments & Approvals**: Level-based policy profiles with effective dates, role permission matrices, and granular week 1–5 / month locks.
