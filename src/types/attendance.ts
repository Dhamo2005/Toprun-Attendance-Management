export type Category = 'STAFF' | 'DET' | 'TRAINEE' | 'CL';

export type ShiftCode = 'A' | 'B' | 'C' | 'G';
export type OtShiftOption = ShiftCode | 'EXTRA';

export type EmployeeStatus = 'active' | 'hold' | 'resigned' | 'terminated';

export type LifecycleEventType =
  | 'joined'
  | 'rejoined'
  | 'hold'
  | 'activated'
  | 'resigned'
  | 'terminated'
  | 'transferred';

export interface LifecycleEvent {
  id: string;
  type: LifecycleEventType;
  date: string; // YYYY-MM-DD
  reason?: string;
  recordedBy: string;
  recordedAt: string;
}

export type NavSection =
  | 'overview'
  | 'staff'
  | 'cl'
  | 'all'
  | 'rotations'
  | 'closing'
  | 'overall'
  | 'family'
  | 'analysis'
  | 'departments'
  | 'users'
  | 'settings';

export type DepartmentType = 'department' | 'contractor';

export type DepartmentColor =
  | 'blue'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'teal'
  | 'indigo'
  | 'slate';

export interface DepartmentRecord {
  id: string;
  name: string;
  code: string;
  type: DepartmentType;
  headName?: string;
  defaultShift?: ShiftCode;
  color?: DepartmentColor;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type UserRole = 'admin' | 'hr' | 'supervisor' | 'viewer';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  employeeId?: string;
  photoUrl?: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface EmployeeRow {
  id: string;
  name: string;
  category: Category;
  departmentOrContractor: string;
  supervisor?: string;
  shiftDefault?: ShiftCode;
  designation?: string;
  status: EmployeeStatus;
  doj?: string; // YYYY-MM-DD
  dor?: string; // YYYY-MM-DD
  exitReason?: string;
  photoUrl?: string;
  mobile?: string;
  notes?: string;
  lifecycleHistory?: LifecycleEvent[];
}

export interface DailyShiftDetail {
  shift: ShiftCode;
  actualHours?: number;
}

export interface CellRecord {
  code: string; // Normalized A/B/C/G e.g. "A", "A:7", "B,C", "A:7,B:4", "C:6,G", ""
  shifts?: DailyShiftDetail[];
  remark?: string;
  version: number;
  updatedBy: string;
  updatedAt: string;
}

export interface ParsedAttendance {
  shifts: ShiftCode[];
  details: DailyShiftDetail[];
  isLeave: boolean;
  isOff: boolean;
  hours: number | null;
  otHours: number;
  needsOtHours: boolean;
}

export type OtStatus = 'pending' | 'approved' | 'rejected';

export interface OtRecord {
  id: string;
  periodKey: string;
  empId: string;
  dayIdx: number; // 0-indexed day of month
  otShift: OtShiftOption;
  hours: number;
  minutes: number;
  totalHours: number;
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  reason: string;
  status: OtStatus;
  approvalStage?: 'supervisor' | 'manager' | 'hr' | 'payroll' | 'completed';
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  migrated?: boolean;
  createdBy: string;
  updatedBy: string;
  updatedAt: string;
}

export type LeaveType = 'annual' | 'casual' | 'sick' | 'unpaid' | 'personal';

export interface EmployeeLeaveRecord {
  id: string;
  empId: string;
  periodKey: string;
  dayIdx: number;
  leaveType: LeaveType;
  duration: 'full' | 'half';
  reason?: string;
  status: 'approved' | 'pending' | 'rejected';
  migrated?: boolean;
  updatedBy: string;
  updatedAt: string;
}

export type CoffEntryType = 'earned' | 'utilised' | 'expired' | 'adjustment';

export interface CoffLedgerEntry {
  id: string;
  empId: string;
  date: string; // YYYY-MM-DD
  periodKey: string;
  type: CoffEntryType;
  hours: number;
  credits: number; // day equivalents e.g. 1.0, 0.5
  reason: string;
  approvedBy?: string;
  expiresAt?: string;
  createdAt: string;
  createdBy: string;
}

export interface ShiftConfig {
  code: ShiftCode;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  standardHours: number;
  breakDurationMinutes: number;
  breakPaid: boolean;
  lateGraceMinutes: number;
  earlyDepartureToleranceMinutes: number;
  overnight: boolean;
  isActive: boolean;
}

export type RoundingMethod = 'down' | 'nearest' | 'up';

export interface WorkingHoursPolicy {
  id: string;
  name: string;
  standardDailyHours: number;
  standardWeeklyHours: number;
  standardMonthlyHours: number;
  workingDaysPerWeek: number;
  shiftHoursOverride?: Partial<Record<ShiftCode, number>>;
  hoursMode: 'gross' | 'net';
  breakDeductionMethod: 'fixed_per_shift' | 'none' | 'proportional';
  precision: 0.25 | 0.5 | 0.1 | 0.01;
  roundingMethod: RoundingMethod;
  minimumWorkingHoursForFullDay: number;
  shortfallEnabled: boolean;
  multiShiftCalculation: 'sum' | 'cap_daily';
  effectiveFrom: string; // YYYY-MM-DD
}

export type OtCalculationMethod = 'daily' | 'weekly' | 'combined';
export type OtCompensationMethod = 'paid' | 'coff' | 'split' | 'manual_approval';
export type OtApprovalStage = 'supervisor' | 'manager' | 'hr' | 'payroll';

export interface OtPolicy {
  id: string;
  name: string;
  calculationMethod: OtCalculationMethod;
  eligibility: {
    regularDays: boolean;
    weeklyOffs: boolean;
    publicHolidays: boolean;
    additionalShifts: boolean;
    emergencyExtraDuty: boolean;
  };
  dailyOtThreshold: number;
  weeklyOtThreshold: number;
  minEligibleOtMinutes: number;
  otRoundingPrecision: 0.25 | 0.5 | 1 | 0.1;
  otRoundingMethod: RoundingMethod;
  maxOtPerDay: number;
  maxOtPerWeek: number;
  maxOtPerMonth: number;
  warningThresholdHoursPerMonth: number;
  compensationMethod: OtCompensationMethod;
  splitPaidPercent: number;
  requireApprovalBeforeCredit: boolean;
  effectiveFrom: string;
}

export interface CoffPolicy {
  enabled: boolean;
  eligibleWorkCategories: Category[];
  eligibilityConditions: {
    onWeeklyOff: boolean;
    onHoliday: boolean;
    onExtraShift: boolean;
    onAdditionalHours: boolean;
  };
  minAdditionalWorkingHours: number;
  conversionMode: 'hourly' | 'full_shift';
  conversionRatioHoursPerDay: number;
  approvalRequired: boolean;
  maxAccumulatedDays: number;
  expiryDays: number;
  carryForwardEnabled: boolean;
  utilisationModes: {
    fullDay: boolean;
    halfDay: boolean;
    hourly: boolean;
  };
}

export type CalendarDayType =
  | 'weekly_off'
  | 'public_holiday'
  | 'festival_holiday'
  | 'factory_leave'
  | 'maintenance'
  | 'shutdown'
  | 'special_holiday'
  | 'custom';

export interface CalendarEntry {
  id: string;
  title: string;
  dayType: CalendarDayType;
  recurrence: 'once' | 'weekly' | 'date_range';
  date?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  weekday?: number; // 0 (Sun)..6 (Sat)
  weekOfMonth?: number[]; // e.g. [2, 4] for 2nd & 4th occurrence; empty = all
  scope: 'factory' | 'department' | 'employee';
  targetIds?: string[]; // department names or employee IDs
  description?: string;
  effectiveFrom?: string;
  isActive: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface PolicyProfile {
  id: string;
  name: string;
  description?: string;
  workingHoursPolicyId: string;
  otPolicyId: string;
  defaultShift: ShiftCode;
  effectiveFrom: string;
}

export interface PolicyAssignment {
  id: string;
  profileId: string;
  level: 'factory' | 'department' | 'category' | 'employee';
  targetId?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface ApprovalWorkflowSettings {
  attendanceEditRoles: UserRole[];
  otApprovalStages: OtApprovalStage[];
  otApproverRoles: UserRole[];
  monthlyApprovalRoles: UserRole[];
  monthLockRoles: UserRole[];
  monthReopenRoles: UserRole[];
  requireReasonOnReopen: boolean;
}

export type SummaryColumnKey =
  | 'presentDays'
  | 'attendanceHours'
  | 'actualWorkingHours'
  | 'shortfallHours'
  | 'approvedOtHours'
  | 'pendingOtHours'
  | 'coffBalance';

export type BottomMetricKey =
  | 'shiftA'
  | 'shiftB'
  | 'shiftC'
  | 'shiftG'
  | 'totalWorkforce'
  | 'additionalHours';

export interface SystemSettings {
  shifts: Record<ShiftCode, ShiftConfig>;
  workingHoursPolicies: WorkingHoursPolicy[];
  otPolicies: OtPolicy[];
  coffPolicy: CoffPolicy;
  policyProfiles: PolicyProfile[];
  policyAssignments: PolicyAssignment[];
  calendarEntries: CalendarEntry[];
  otReasons: string[];
  approvalSettings: ApprovalWorkflowSettings;
  defaultSummaryColumns: SummaryColumnKey[];
  defaultBottomMetrics: BottomMetricKey[];
}

export interface RotationGroup {
  id: string;
  name: string;
  department?: string;
  pattern: ShiftCode[];
  cadenceDays: number; // e.g. 7 for weekly rotation
  startDate: string; // YYYY-MM-DD
  employeeIds: string[];
  isActive: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface ShiftRosterEntry {
  id: string;
  periodKey: string;
  empId: string;
  dayIdx: number;
  plannedShift: ShiftCode;
  source: 'rotation' | 'override';
  rotationGroupId?: string;
  note?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface MonthlyClosingMetrics {
  totalActualWorkingHours: number;
  shiftWorkingHours: Record<ShiftCode, number>;
  scheduledWorkingHours: number;
  workingHourShortfall: number;
  additionalWorkingHours: number;
  potentialOtHours: number;
  approvedOtHours: number;
  otPaymentHours: number;
  coffEligibleHours: number;
  coffCreditsEarned: number;
  coffUtilisedDays: number;
  remainingCoffBalance: number;
  individualLeaveDays: number;
  absenceRecordsCount: number;
  weeklyOffWorkHours: number;
  holidayWorkHours: number;
}

export interface MonthlyClosingRecord {
  periodKey: string;
  status: 'open' | 'in_review' | 'approved' | 'locked';
  completedSteps: number[]; // 1..12
  supervisorApproval?: { by: string; at: string; note?: string };
  hrApproval?: { by: string; at: string; note?: string };
  lockedBy?: string;
  lockedAt?: string;
  reopenHistory: Array<{ by: string; at: string; reason: string }>;
  snapshotMetrics?: MonthlyClosingMetrics;
}

export interface FamilyGroupRow {
  plan: number;
  actual: number;
  newManpower: number;
  absentTrainee: number;
  absentCl: number;
  late: number;
  replaceLate: number;
  twoShiftContinue: number;
  otHours: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  target: string;
  detail: string;
}

export interface ConnectedOperator {
  clientId: string;
  name: string;
  role: UserRole;
  section: string;
  connectedAt: string;
}

export type StatusFilter =
  | 'all'
  | 'present'
  | 'leave'
  | 'off'
  | 'ot'
  | 'missing_ot'
  | 'unmarked';

export type DayWindow = 'full' | 'w1' | 'w2' | 'w3' | 'w4' | 'offdays';

export type SortKey =
  | 'default'
  | 'id'
  | 'name'
  | 'present_desc'
  | 'ot_desc'
  | 'hours_desc'
  | 'leave_desc';

export interface FilterState {
  search: string;
  contractor: string;
  supervisor: string;
  statusFilter: StatusFilter;
  statusDay: number;
  dayWindow: DayWindow;
  sortBy: SortKey;
  showDeptCol: boolean;
  showSupervisorCol: boolean;
  compactRows: boolean;
  rosterStanding: 'all' | 'active_in_period' | 'hold' | 'exited';
}

export interface SavedView {
  id: string;
  name: string;
  section: NavSection;
  filters: FilterState;
  createdBy: string;
  updatedAt: string;
}

export interface PeriodData {
  periodKey: string; // 'YYYY-MM'
  year: number;
  month: number; // 1..12
  label: string; // e.g. 'December 2026'
  daysInMonth: number;
  locked: boolean;
  lockedDays?: Record<number, boolean>;
  lockedWeeks?: Record<number, boolean>;
  cells: Record<string, CellRecord[]>;
  holidays: Record<number, string>;
  familyGroup: Record<string, FamilyGroupRow>;
}

export interface SyncStateSnapshot {
  schemaVersion: number;
  revision: number;
  activePeriod: string;
  periods: Record<string, PeriodData>;
  employees: EmployeeRow[];
  departments: DepartmentRecord[];
  savedViews: SavedView[];
  auditLog: AuditEntry[];
  settings: SystemSettings;
  otRecords: Record<string, OtRecord[]>; // keyed by periodKey
  leaveRecords: EmployeeLeaveRecord[];
  coffLedger: CoffLedgerEntry[];
  rotationGroups: RotationGroup[];
  rosters: Record<string, ShiftRosterEntry[]>; // keyed by periodKey
  closings: Record<string, MonthlyClosingRecord>; // keyed by periodKey
}

export interface QueuedCellMutation {
  id: string;
  periodKey: string;
  empId: string;
  dayIdx: number;
  code: string;
  shifts?: DailyShiftDetail[];
  remark?: string;
  expectedVersion: number;
  queuedAt: string;
}

export interface CellDeltaPayload {
  periodKey: string;
  empId: string;
  dayIdx: number;
  record: CellRecord;
}
