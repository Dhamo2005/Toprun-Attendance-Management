import type {
  CellRecord,
  EmployeeRow,
  FamilyGroupRow,
  FilterState,
  ParsedAttendance,
  PeriodData,
  SavedView,
} from '../types/attendance.ts';

export const PERIOD_YEAR = 2026;
export const PERIOD_MONTH_INDEX = 11; // December (0-indexed)
export const DAYS_IN_MONTH = 31;
export const DEFAULT_PERIOD_KEY = '2026-12';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const EXIT_REASONS = [
  'Better Opportunity',
  'Personal / Relocated',
  'Contract Completed',
  'Health / Family',
  'Higher Studies',
  'Attendance / Policy',
  'Retirement',
] as const;

export function formatPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function parsePeriodKey(key: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return { year: 2026, month: 12 };
  const year = Math.max(2020, Math.min(2035, Number(m[1])));
  const month = Math.max(1, Math.min(12, Number(m[2])));
  return { year, month };
}

export function daysInYearMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatPeriodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1] ?? 'Month'} ${year}`;
}

export function getLiveDefaultDay(year: number, month: number): number {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return now.getDate();
  }
  return 1;
}

export function getPeriodBounds(year: number, month: number): { start: string; end: string } {
  const days = daysInYearMonth(year, month);
  const mm = String(month).padStart(2, '0');
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(days).padStart(2, '0')}`,
  };
}

export function isEmployeeInPeriod(emp: EmployeeRow, year: number, month: number): boolean {
  const { start, end } = getPeriodBounds(year, month);
  if (emp.doj && emp.doj > end) return false;
  if (emp.dor && emp.dor < start) return false;
  return true;
}

export const INITIAL_HOLIDAYS: Record<number, string> = {
  25: 'Christmas',
};

export const EMPLOYEES_SEED: EmployeeRow[] = [
  // ================= STAFF, DIPLOMA TRAINEE & TRAINEE (27 records) =================
  { id: 'S015', name: 'SUDHAKAR M', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'G', status: 'active', doj: '2018-07-16', mobile: '9698510051', notes: 'Deputy Manager' },
  { id: 'S046', name: 'SANTHOSH KUMAR D', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2022-04-01', mobile: '9080407709', notes: 'Executive' },
  { id: 'S097', name: 'AJITHKUMAR D', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2025-07-01', mobile: '8778319646', notes: 'Junior Executive' },
  { id: 'S090', name: 'SELVAKUMAR N', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-04-01', mobile: '7010093199', notes: 'Junior Executive' },
  { id: 'S078', name: 'MOHAN .D', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2024-04-01', mobile: '6385635507', notes: 'Executive' },
  { id: 'S083', name: 'YUVARAJ E', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2024-08-17', mobile: '7094044796', notes: 'Executive' },
  { id: 'S100', name: 'PRAVEEN', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2025-07-01', mobile: '7092962897', notes: 'Junior Executive' },
  { id: 'S084', name: 'PURUSHOTHAMAN S', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'G', status: 'active', doj: '2024-10-01', mobile: '9659488374', notes: 'Executive' },
  { id: 'S096', name: 'RUTHRAMOORTHY P', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2025-07-01', mobile: '9787439246', notes: 'Junior Executive' },
  { id: 'S102', name: 'RAJKIRAN A', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-07-01', mobile: '9751997003', notes: 'Junior Executive' },
  { id: 'S109', name: 'AJITH M', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-11-21', mobile: '9894409898', notes: 'Junior Executive' },
  { id: 'DT056', name: 'SUDHAKAR R', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2023-05-02', mobile: '8838698093', notes: 'Diploma Trainee 2' },
  { id: 'S103', name: 'PONNAMBALAM P', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-07-01', mobile: '6374603731', notes: 'Junior Executive' },
  { id: 'S104', name: 'DEEPAN RAJ P', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2025-07-01', mobile: '7094057949', notes: 'Junior Executive' },
  { id: 'S098', name: 'SATHIYAVANAN S', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-07-01', mobile: '9677374368', notes: 'Junior Executive' },
  { id: 'S123', name: 'DEVARAJAN B', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2026-08-01', mobile: '6369360551', notes: 'Junior Executive' },
  { id: 'DT102', name: 'MANIKANDAN V', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2025-09-01', mobile: '6383031854', notes: 'Diploma Trainee 1' },
  { id: 'S122', name: 'RAKESH R', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2026-08-01', mobile: '9080265607', notes: 'Junior Executive' },
  { id: 'T480', name: 'RAJESWARAN A', category: 'TRAINEE', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2026-09-01', mobile: '6369262488', notes: 'Trainee' },
  { id: 'DT101', name: 'ARUL DASS Y', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2025-09-01', mobile: '9751540446', notes: 'Diploma Trainee 1' },
  { id: 'S099', name: 'A SURYA', category: 'STAFF', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2025-07-01', mobile: '9942093478', notes: 'Junior Executive' },
  { id: 'DT117', name: 'AJITH B', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2026-04-01', mobile: '8610255230', notes: 'Diploma Trainee 1' },
  { id: 'DT114', name: 'ADHAVAN HARISH', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2026-04-01', mobile: '9384977548', notes: 'Diploma Trainee 1' },
  { id: 'T418', name: 'PRASANNA', category: 'TRAINEE', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2025-04-01', notes: 'Trainee' },
  { id: 'T466', name: 'VIGNESH S', category: 'TRAINEE', departmentOrContractor: 'PRODUCTION', shiftDefault: 'B', status: 'active', doj: '2026-03-07', mobile: '8056780604', notes: 'Trainee' },
  { id: 'DT094', name: 'VINOTH KUMER .S', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'C', status: 'active', doj: '2025-07-24', mobile: '6380805669', notes: 'Diploma Trainee 2' },
  { id: 'DT123', name: 'SATHISH', category: 'DET', departmentOrContractor: 'PRODUCTION', shiftDefault: 'A', status: 'active', doj: '2025-04-01', mobile: '7200227729', notes: 'Diploma Trainee 1' },

  // ================= CONTRACT LABOUR / CL (89 records) =================
  { id: 'A022', name: 'ARUN', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2023-08-02', notes: 'Skilled · PRODUCTION' },
  { id: 'A428', name: 'JAYABHARATHI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SUDHAKAR', shiftDefault: 'C', status: 'active', doj: '2024-07-05', notes: 'Skilled · PRODUCTION' },
  { id: 'A459', name: 'ANANDH E', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2024-11-14', notes: 'Skilled · PRODUCTION' },
  { id: 'A488', name: 'PREMALATHA J', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2025-02-13', notes: 'Unskilled · PRODUCTION' },
  { id: 'A496', name: 'ASARAF ALI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2025-03-03', notes: 'Skilled · PRODUCTION' },
  { id: 'A513', name: 'RAGU', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2025-06-12', notes: 'Skilled · PRODUCTION' },
  { id: 'KK917', name: 'PRASANTHKUMAR B', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'REGRINDING', shiftDefault: 'A', status: 'active', doj: '2023-05-23', notes: 'Semi Skilled - 2 · PRODUCTION' },
  { id: 'KK1007', name: 'RAGUL R', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'A', status: 'active', doj: '2023-06-12', notes: 'Skilled · PRODUCTION' },
  { id: 'KK1397', name: 'SHOBANA B', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'A', status: 'active', doj: '2024-07-11', notes: 'Skilled · PRODUCTION' },
  { id: 'KK1434', name: 'KALAIMATHI R', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SUDHAKAR', shiftDefault: 'A', status: 'active', doj: '2024-07-17', notes: 'Skilled · PRODUCTION' },
  { id: 'KK1653', name: 'PERUMAL', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'REGRINDING', shiftDefault: 'B', status: 'active', doj: '2025-02-01', notes: 'Skilled · PRODUCTION' },
  { id: 'M375', name: 'MASTHAN R', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2025-02-01', notes: 'Skilled · PRODUCTION' },
  { id: 'M027', name: 'MALIK BASHA', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2025-02-01', notes: 'Skilled · PRODUCTION' },
  { id: 'M447', name: 'RAJESH P', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2024-03-04', notes: 'Semi Skilled - 2 · PRODUCTION' },
  { id: 'A-15', name: 'MOMIN ALI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-10-23', notes: 'Skilled · Sheet ID: A (Row 15) · PRODUCTION' },
  { id: 'M595', name: 'RASHITHA R', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2025-03-18', notes: 'Skilled · PRODUCTION' },
  { id: 'SVA164', name: 'MADHAN V', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2024-08-07', notes: 'Semi Skilled - 1 · PRODUCTION' },
  { id: 'M-18', name: 'AKASH', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2025-10-23', notes: 'Semi Skilled · Sheet Row 18 · PRODUCTION' },
  { id: 'SVA269', name: 'THAMOTHARAN', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'SUDHAKAR', shiftDefault: 'B', status: 'active', doj: '2025-06-05', notes: 'Skilled · PRODUCTION' },
  { id: 'SVA-20', name: 'KEERTHANA', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2025-08-11', notes: 'Unskilled - 1 · Sheet ID: SVA (Row 20) · PRODUCTION' },
  { id: 'KK-21', name: 'SELVI', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2024-07-11', notes: 'Skilled · Sheet ID: KK (Row 21) · PRODUCTION' },
  { id: 'KK-22', name: 'PRABHATH. KUMAR', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-01-25', notes: 'Skilled · Sheet ID: KK (Row 22) · PRODUCTION' },
  { id: 'M-23', name: 'SUBAM', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-02-17', notes: 'Un Skilled · Sheet ID: M (Row 23) · PRODUCTION' },
  { id: 'SVA-24', name: 'SANTHIP', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-02-17', notes: 'Un Skilled · Sheet ID: SVA (Row 24) · PRODUCTION' },
  { id: 'M-25', name: 'DHANSINGH', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', notes: 'Un Skilled · Sheet Row 25 · PRODUCTION' },
  { id: 'M-26', name: 'GANESH', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', notes: 'Un Skilled · Sheet Row 26 · PRODUCTION' },
  { id: 'KK-27', name: 'LOGANAYAGI', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-02-17', notes: 'Un Skilled · Sheet ID: KK (Row 27) · PRODUCTION' },
  { id: 'M-28', name: 'KARTHICK', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-03-09', notes: 'Un Skilled · Sheet ID: M (Row 28) · PRODUCTION' },
  { id: 'NAPS-29', name: 'KALPANA', category: 'CL', departmentOrContractor: 'NAPS', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-02-13', notes: 'Un Skilled · Sheet ID: NAPS (Row 29) · PRODUCTION' },
  { id: 'NAPS-30', name: 'KOUTAM', category: 'CL', departmentOrContractor: 'NAPS', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-02-13', notes: 'Un Skilled · Sheet ID: NAPS (Row 30) · PRODUCTION' },
  { id: 'M-31', name: 'SANTHOSH', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'A', status: 'active', doj: '2026-05-11', notes: 'Skilled · Sheet ID: M (Row 31) · PRODUCTION' },
  { id: 'M-32', name: 'RUBI', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-05-11', notes: 'Un Skilled · Sheet ID: M (Row 32) · PRODUCTION' },
  { id: 'KK-33', name: 'NANDAKUMAR', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SUDHAKAR', shiftDefault: 'B', status: 'active', doj: '2026-05-12', notes: 'Un Skilled · Sheet ID: KK (Row 33) · PRODUCTION' },
  { id: 'KK-34', name: 'PURUSOTH', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-01-12', notes: 'Skilled · Sheet ID: KK (Row 34) · PRODUCTION' },
  { id: 'A-35', name: 'GOKUL', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SUDHAKAR', shiftDefault: 'A', status: 'active', notes: 'Skilled · Sheet ID: A (Row 35) · PRODUCTION' },
  { id: 'KK-36', name: 'GOVINDH', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-06-17', notes: 'Skilled · Sheet ID: KK (Row 36) · PRODUCTION' },
  { id: 'ANNAI-37', name: 'ISMAIL', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-06-24', notes: 'Un Skilled · Sheet ID: ANNAI (Row 37) · PRODUCTION' },
  { id: 'ANNAI-38', name: 'HAKKIM', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'A', status: 'active', doj: '2025-06-23', notes: 'Skilled · Sheet ID: ANNAI (Row 38) · PRODUCTION' },
  { id: 'ANNAI-39', name: 'SAIDURRAHMAN', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2025-06-23', notes: 'Skilled · Sheet ID: ANNAI (Row 39) · PRODUCTION' },
  { id: 'ANNAI-40', name: 'SADIK', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2025-06-23', notes: 'Skilled · Sheet ID: ANNAI (Row 40) · PRODUCTION' },
  { id: 'M-41', name: 'KUSHAL', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', notes: 'Un Skilled · Sheet ID: M (Row 41) · PRODUCTION' },
  { id: 'ANNAI-42', name: 'AKIM', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-07-06', notes: 'Un Skilled · Sheet ID: ANNAI (Row 42) · PRODUCTION' },
  { id: 'MR-43', name: 'RAJU', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-07-15', notes: 'Un Skilled · Sheet ID: MR (Row 43) · PRODUCTION' },
  { id: 'A-44', name: 'SAMIR', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'YUVARAJ', shiftDefault: 'A', status: 'active', doj: '2026-07-15', notes: 'Un Skilled · Sheet ID: A (Row 44) · PRODUCTION' },
  { id: 'ANNAI-45', name: 'AMARESH', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-07-24', notes: 'Skilled · Sheet ID: ANNAI (Row 45) · PRODUCTION' },
  { id: 'KK-46', name: 'KUNDHAN', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', notes: 'Un Skilled · Sheet ID: KK (Row 46) · PRODUCTION' },
  { id: 'MR-47', name: 'ALIP', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-08-03', notes: 'Un Skilled · Sheet ID: MR (Row 47) · PRODUCTION' },
  { id: 'A-48', name: 'THALIP', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-08-24', notes: 'Un Skilled · Sheet ID: A (Row 48) · PRODUCTION' },
  { id: 'A-49', name: 'JAMAT ALI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-09-02', notes: 'Un Skilled · Sheet ID: A (Row 49) · PRODUCTION' },
  { id: 'SVA-50', name: 'MALINI', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-09-17', notes: 'Un Skilled · Sheet ID: SVA (Row 50) · PRODUCTION' },
  { id: 'SVA-51', name: 'SARAN KUMAR', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-09-21', notes: 'Un Skilled · Sheet ID: SVA (Row 51) · PRODUCTION' },
  { id: 'KK-52', name: 'SANTHANAM', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-09-24', notes: 'Un Skilled · Sheet ID: KK (Row 52) · PRODUCTION' },
  { id: 'MR-53', name: 'ALEX', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-09-28', notes: 'Un Skilled · Sheet ID: MR (Row 53) · PRODUCTION' },
  { id: 'KK-54', name: 'AMITH', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-09-01', notes: 'Un Skilled · Sheet ID: KK (Row 54) · PRODUCTION' },
  { id: 'A-55', name: 'MOKADASS ALI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2026-10-03', notes: 'Skilled · Sheet ID: A (Row 55) · PRODUCTION' },
  { id: 'MR-56', name: 'KARAN', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-10-01', notes: 'Un Skilled · Sheet ID: MR (Row 56) · PRODUCTION' },
  { id: 'S-57', name: 'KOTTI', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'REGRINDING', shiftDefault: 'A', status: 'active', doj: '2026-09-01', notes: 'Skilled · Sheet ID: S (Row 57) · PRODUCTION' },
  { id: 'KK-58', name: 'ANIL', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2026-10-01', notes: 'Un Skilled · Sheet ID: KK (Row 58) · PRODUCTION' },
  { id: 'KK-59', name: 'DILIP KUMAR', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2026-10-01', notes: 'Un Skilled · Sheet ID: KK (Row 59) · PRODUCTION' },
  { id: 'S-60', name: 'RANJITH', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-09-05', notes: 'Un Skilled · Sheet ID: S (Row 60) · PRODUCTION' },
  { id: 'MR-61', name: 'SIVA', category: 'CL', departmentOrContractor: 'MARATHAN', shiftDefault: 'A', status: 'active', doj: '2026-10-06', notes: 'Un Skilled · Sheet ID: MR (Row 61) · PRODUCTION' },
  { id: 'S-62', name: 'DEEPAK', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-10-07', notes: 'Un Skilled · Sheet ID: S (Row 62) · PRODUCTION' },
  { id: 'KK1441', name: 'TAMIL SELVAN', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'A', status: 'active', doj: '2026-10-15', notes: 'Un Skilled · PRODUCTION' },
  { id: 'S-64', name: 'GUNAL', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-10-16', notes: 'Un Skilled · Sheet ID: S (Row 64) · PRODUCTION' },
  { id: 'S-65', name: 'SABARI', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-10-16', notes: 'Un Skilled · Sheet ID: S (Row 65) · PRODUCTION' },
  { id: 'M-66', name: 'KARAN', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-10-17', notes: 'Un Skilled · Sheet ID: M (Row 66) · PRODUCTION' },
  { id: 'A-67', name: 'NOOR RAKI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-10-22', notes: 'Un Skilled · Sheet ID: A (Row 67) · PRODUCTION' },
  { id: 'N-68', name: 'MATHU MITHA', category: 'CL', departmentOrContractor: 'NAPS', supervisor: 'SUDHAKAR', shiftDefault: 'C', status: 'active', doj: '2026-10-28', notes: 'Un Skilled · Sheet ID: N (Row 68) · PRODUCTION' },
  { id: 'A-69', name: 'RAKIBULL ISLAM', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-11-02', notes: 'Un Skilled · Sheet ID: A (Row 69) · PRODUCTION' },
  { id: 'SVA-70', name: 'TAMIL SELVI', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-11-06', notes: 'Un Skilled · Sheet ID: SVA (Row 70) · PRODUCTION' },
  { id: 'SVA-71', name: 'DHARSHINI', category: 'CL', departmentOrContractor: 'SVA', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-11-06', notes: 'Un Skilled · Sheet ID: SVA (Row 71) · PRODUCTION' },
  { id: 'KK-72', name: 'SRITHER', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'A', status: 'active', doj: '2026-11-11', notes: 'Un Skilled · Sheet ID: KK (Row 72) · PRODUCTION' },
  { id: 'KK-73', name: 'NARENRAN', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-11-16', notes: 'Un Skilled · Sheet ID: KK (Row 73) · PRODUCTION' },
  { id: 'ANNAI-74', name: 'RUBAK', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-11-06', notes: 'Un Skilled · Sheet ID: ANNAI (Row 74) · PRODUCTION' },
  { id: 'KK-75', name: 'GURUDEV', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SANTHOSHKUMAR', shiftDefault: 'C', status: 'active', doj: '2026-11-11', notes: 'Skilled · Sheet ID: KK (Row 75) · PRODUCTION' },
  { id: 'KK-76', name: 'RAJI', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-11-11', notes: 'Un Skilled · Sheet ID: KK (Row 76) · PRODUCTION' },
  { id: 'ANNAI-77', name: 'WADUT ALI', category: 'CL', departmentOrContractor: 'ANNAI ENTERPRISES', shiftDefault: 'A', status: 'active', doj: '2026-11-13', notes: 'Un Skilled · Sheet ID: ANNAI (Row 77) · PRODUCTION' },
  { id: 'SVA-78', name: 'ARAVIDHU', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-11-25', notes: 'Un Skilled · Sheet ID: SVA (Row 78) · PRODUCTION' },
  { id: 'KK-79', name: 'ANIL KUMAR', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-11-16', notes: 'Un Skilled · Sheet ID: KK (Row 79) · PRODUCTION' },
  { id: 'M-80', name: 'RASMITHA', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-11-20', notes: 'Un Skilled · Sheet ID: M (Row 80) · PRODUCTION' },
  { id: 'M-81', name: 'JITAN', category: 'CL', departmentOrContractor: 'MARATHAN', supervisor: 'MOHAN.D', shiftDefault: 'A', status: 'active', doj: '2026-11-20', notes: 'Un Skilled · Sheet ID: M (Row 81) · PRODUCTION' },
  { id: 'KK-82', name: 'DEEPAK', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-11-23', notes: 'Un Skilled · Sheet ID: kk (Row 82) · PRODUCTION' },
  { id: 'KK-83', name: 'RAGUL R', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'PRAVEEN KUMAR', shiftDefault: 'B', status: 'active', doj: '2026-11-23', notes: 'Un Skilled · Sheet ID: kk (Row 83) · PRODUCTION' },
  { id: 'KK-84', name: 'VISHAL', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-11-23', notes: 'Un Skilled · Sheet ID: kk (Row 84) · PRODUCTION' },
  { id: 'KK-85', name: 'RAM', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'AJITH KUMAR', shiftDefault: 'C', status: 'active', doj: '2026-11-23', notes: 'Skilled · Sheet ID: KK (Row 85) · PRODUCTION' },
  { id: 'KK-86', name: 'LAKSHMANAN', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'SELVA', shiftDefault: 'A', status: 'active', doj: '2026-12-03', notes: 'Skilled · Sheet ID: KK (Row 86) · PRODUCTION' },
  { id: 'KK-87', name: 'DARSHAN', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'YUVARAJ', shiftDefault: 'B', status: 'active', doj: '2026-12-10', notes: 'Unskilled · Sheet ID: KK (Row 87) · PRODUCTION' },
  { id: 'KK-88', name: 'SANTHA KUMAR', category: 'CL', departmentOrContractor: 'KK ENTERPRISES', supervisor: 'REGRINDING', shiftDefault: 'A', status: 'active', doj: '2026-12-15', notes: 'Unskilled · Sheet ID: KK (Row 88) · PRODUCTION' },
  { id: 'SVA-89', name: 'RAGUL R', category: 'CL', departmentOrContractor: 'SVA', shiftDefault: 'A', status: 'active', doj: '2026-12-15', notes: 'Unskilled · Sheet ID: SVA (Row 89) · PRODUCTION' },
];

function decCells(days: Record<number, string>): string[] {
  const row = Array.from({ length: DAYS_IN_MONTH }, () => '');
  for (const [k, v] of Object.entries(days)) {
    const d = Number(k);
    if (Number.isInteger(d) && d >= 1 && d <= DAYS_IN_MONTH && v) {
      row[d - 1] = v;
    }
  }
  return row;
}

export const INITIAL_GRID_VALUES: Record<string, string[]> = {
  // Staff, DET & Trainee (Dec 01 – Dec 17, 2026)
  S015: decCells({ 1: 'G', 2: 'G', 3: 'G', 4: 'G', 5: 'COFF', 7: 'G', 8: 'G', 9: 'G', 10: 'G', 11: 'G', 12: 'G', 14: 'L', 15: 'G', 16: 'G' }),
  S046: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A:2', 8: 'A', 9: 'L', 10: 'A', 11: 'A', 12: 'A', 13: 'C:7', 14: 'C', 15: 'C', 16: 'C' }),
  S097: decCells({ 1: 'COFF', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  S090: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 14: 'B', 15: 'A', 16: 'A', 17: 'A' }),
  S078: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  S083: decCells({ 1: 'A+B:8', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'A', 15: 'L', 16: 'L', 17: 'L' }),
  S100: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 13: 'B:8.5', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  S084: decCells({ 1: 'L', 2: 'L', 3: 'G', 4: 'G', 5: 'G', 7: 'L', 8: 'G', 9: 'L', 10: 'L', 11: 'L', 12: 'L', 14: 'G', 15: 'G', 16: 'G', 17: 'L' }),
  S096: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  S102: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'COFF', 9: 'B', 10: 'C', 11: 'C', 12: 'C', 14: 'B+C:7', 15: 'B', 16: 'L', 17: 'B' }),
  S109: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'A', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  DT056: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  S103: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 13: 'A:8.5', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  S104: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A:2', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'L', 15: 'C', 16: 'C' }),
  S098: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'B', 16: 'A', 17: 'A' }),
  S123: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  DT102: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'A', 9: 'L', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'A', 16: 'B', 17: 'B' }),
  S122: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A:2', 8: 'C', 9: 'A', 10: 'A', 11: 'A', 12: 'L', 14: 'C', 15: 'C', 16: 'C' }),
  T480: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  DT101: decCells({ 1: 'A', 2: 'A', 3: 'A', 5: 'A', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'A', 14: 'A', 15: 'A', 16: 'B', 17: 'A' }),
  S099: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A:2', 8: 'A', 9: 'A', 10: 'L', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  DT117: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  DT114: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  T418: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'L', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'B', 17: 'L' }),
  T466: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  DT094: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'B', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  DT123: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B+C:7', 9: 'L', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),

  // CL Shiftwise (Dec 01 – Dec 17, 2026)
  A022: decCells({ 1: 'A', 2: 'A', 3: 'A', 5: 'A', 7: 'L', 8: 'L', 9: 'L', 10: 'L', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B+C:7', 17: 'B' }),
  A428: decCells({ 1: 'B+C', 2: 'B', 3: 'B', 4: 'B', 5: 'A', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'L', 14: 'C', 15: 'C', 16: 'C' }),
  A459: decCells({ 1: 'L', 2: 'L', 3: 'L', 4: 'L', 5: 'L', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  A488: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'L', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  A496: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'L', 10: 'L', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  A513: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'A', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A+B', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  KK917: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'L', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  KK1007: decCells({ 1: 'A', 2: 'A', 3: 'L', 4: 'L', 5: 'L', 7: 'L', 8: 'L', 9: 'L', 10: 'L', 11: 'L', 12: 'L', 14: 'L', 15: 'L', 16: 'L', 17: 'L' }),
  KK1397: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'L', 9: 'C', 10: 'L', 11: 'C', 12: 'L', 14: 'B', 15: 'L', 16: 'L', 17: 'L' }),
  KK1434: decCells({ 1: 'A', 2: 'A', 3: 'L', 4: 'A', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'L', 15: 'A', 16: 'A' }),
  KK1653: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'L', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  M375: decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'B', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  M027: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  M447: decCells({ 1: 'B+C', 2: 'B', 3: 'B', 4: 'C', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A+B:8', 12: 'A', 14: 'L', 15: 'C', 16: 'C' }),
  'A-15': decCells({ 1: 'L', 2: 'L', 3: 'B', 4: 'B', 5: 'B', 7: 'A+B:8', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 13: 'C:7', 14: 'C', 15: 'C', 16: 'L' }),
  M595: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'L', 15: 'C', 16: 'C' }),
  SVA164: decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'B+C:7', 17: 'B' }),
  'M-18': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  SVA269: decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'L', 5: 'B', 7: 'A', 8: 'C', 9: 'L', 10: 'B+C:0', 11: 'B', 12: 'L', 14: 'A+B:8', 15: 'B', 16: 'B', 17: 'B' }),
  'SVA-20': decCells({ 1: 'B', 2: 'B', 3: 'B+C', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'KK-21': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'L', 11: 'C', 12: 'L', 14: 'B', 15: 'L', 16: 'B', 17: 'B' }),
  'KK-22': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'A+B:8', 8: 'B+C:7', 9: 'B+C:7', 10: 'B', 11: 'B+C:7', 12: 'B', 13: 'A:8', 14: 'A', 15: 'A', 16: 'A', 17: 'A+B:8' }),
  'M-23': decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'SVA-24': decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A+B:8', 8: 'A', 9: 'A+B', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'M-25': decCells({ 1: 'A', 2: 'A', 3: 'A+B:8', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B+C:7', 15: 'B+C:8', 16: 'B', 17: 'B' }),
  'M-26': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 13: 'B+C:8', 14: 'B', 15: 'B+C:8', 16: 'B', 17: 'A+B:8' }),
  'KK-27': decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'L', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'M-28': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B', 8: 'B+C:7', 9: 'B', 10: 'A+B:8', 11: 'B', 14: 'A', 15: 'A+B:8', 16: 'A', 17: 'A' }),
  'NAPS-29': decCells({ 1: 'L', 2: 'C', 3: 'C', 4: 'C', 7: 'B', 8: 'B', 9: 'B+C:7', 10: 'B', 11: 'B', 12: 'L', 14: 'A+B:8', 15: 'A', 16: 'A', 17: 'A+B:8' }),
  'NAPS-30': decCells({ 1: 'L', 2: 'C', 3: 'C', 4: 'C', 7: 'B+C:7', 8: 'B', 9: 'B+C:7', 10: 'B+C:7', 11: 'B', 12: 'L', 14: 'A+B:8', 15: 'A', 16: 'A', 17: 'A+B:8' }),
  'M-31': decCells({ 1: 'B', 2: 'B', 3: 'A+B:8', 4: 'B', 5: 'A', 7: 'L', 8: 'A', 9: 'A', 10: 'A', 11: 'L', 12: 'L', 14: 'L', 15: 'L', 16: 'L' }),
  'M-32': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B+C:7', 8: 'B+C:7', 9: 'B+C', 10: 'B+C:7', 11: 'B+C:7', 12: 'L', 14: 'A', 15: 'A+B:8', 16: 'A', 17: 'A' }),
  'KK-33': decCells({ 1: 'L', 2: 'L', 3: 'L', 4: 'L', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  'KK-34': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'L' }),
  'A-35': decCells({ 1: 'L', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'KK-36': decCells({ 7: 'L' }),
  'ANNAI-37': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B+C:7', 8: 'B', 9: 'B', 10: 'L', 11: 'A+B:8', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'ANNAI-38': decCells({ 1: 'L', 2: 'B', 3: 'B', 4: 'B', 5: 'L', 7: 'L', 8: 'L', 10: 'L', 11: 'L', 12: 'L', 14: 'L', 15: 'L', 16: 'L' }),
  'ANNAI-39': decCells({ 1: 'L', 2: 'B', 3: 'B', 4: 'A+B:8', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A+B', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'ANNAI-40': decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'A+B:8', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'M-41': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A+B:8', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'L', 15: 'B', 16: 'B+C:7', 17: 'B' }),
  'ANNAI-42': decCells({ 1: 'L', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'A+B:8', 9: 'B', 10: 'A+B:8', 11: 'A+B:8', 12: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'MR-43': decCells({ 1: 'B', 2: 'B', 3: 'A+B:8', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'L' }),
  'A-44': decCells({ 1: 'L', 2: 'L', 3: 'L', 4: 'L', 5: 'L', 7: 'L', 8: 'L', 9: 'L', 10: 'L', 11: 'L', 12: 'L', 14: 'L', 15: 'L', 16: 'L', 17: 'L' }),
  'ANNAI-45': decCells({ 7: 'L' }),
  'KK-46': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'B+C', 11: 'B+C:8', 12: 'L', 14: 'A+B:8', 15: 'A+B:8', 16: 'B', 17: 'B' }),
  'MR-47': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'A+B:8', 11: 'A+B:8', 12: 'B', 13: 'A:8', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'A-48': decCells({ 1: 'A+B:8', 2: 'B', 3: 'A+B:8', 4: 'B', 5: 'B', 7: 'A', 8: 'A+B', 10: 'A', 11: 'A', 12: 'A', 13: 'C:7', 14: 'C', 15: 'L', 16: 'C' }),
  'A-49': decCells({ 1: 'A+B:8', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'L', 8: 'L', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'B', 17: 'A+B:8' }),
  'SVA-50': decCells({ 1: 'C', 2: 'L', 3: 'L', 4: 'L', 7: 'L' }),
  'SVA-51': decCells({ 1: 'L', 2: 'L', 3: 'L', 4: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'L', 12: 'L', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'KK-52': decCells({ 7: 'L' }),
  'MR-53': decCells({ 1: 'A+B:8', 2: 'A+B:8', 3: 'A', 4: 'A+B:8', 5: 'A', 7: 'C', 8: 'L', 9: 'C', 10: 'C', 11: 'L', 12: 'L', 14: 'B', 15: 'B', 16: 'A+B', 17: 'A+B:8' }),
  'KK-54': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 7: 'B+C:7', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'L', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'A-55': decCells({ 1: 'B+C', 2: 'B', 3: 'B+C:7', 4: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A+B', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'MR-56': decCells({ 1: 'A+B:8', 2: 'A+B:8', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B+C:7', 15: 'B+C:8', 16: 'B+C:7', 17: 'B' }),
  'S-57': decCells({ 1: 'L', 2: 'B', 3: 'B', 5: 'L', 7: 'A', 8: 'A', 9: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'B', 15: 'A', 16: 'A', 17: 'B' }),
  'KK-58': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'B+C:8', 11: 'C', 12: 'L', 13: 'B:8', 14: 'A+B:8', 15: 'B+C:8', 16: 'B', 17: 'B' }),
  'KK-59': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'B+C:8', 11: 'B+C:8', 12: 'L', 14: 'A+B:8', 15: 'B', 16: 'B+C:7', 17: 'B' }),
  'S-60': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'C', 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  'MR-61': decCells({ 7: 'L' }),
  'S-62': decCells({ 7: 'L' }),
  KK1441: decCells({ 1: 'A', 2: 'A', 3: 'L', 4: 'L', 5: 'L', 7: 'C', 8: 'C', 9: 'L', 10: 'L', 11: 'L', 12: 'L', 14: 'L', 15: 'L', 16: 'L', 17: 'L' }),
  'S-64': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B', 8: 'B', 9: 'L', 10: 'L', 11: 'L', 14: 'A', 15: 'A+B:8', 16: 'A', 17: 'A' }),
  'S-65': decCells({ 7: 'L' }),
  'M-66': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'A+B:8', 8: 'B+C:7', 9: 'B', 10: 'A+B:8', 11: 'B', 14: 'A', 15: 'A+B:8', 16: 'A', 17: 'A' }),
  'A-67': decCells({ 7: 'L' }),
  'N-68': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B+C:7', 10: 'COFF', 11: 'C', 12: 'L', 14: 'C', 15: 'C', 16: 'C' }),
  'A-69': decCells({ 1: 'B+C', 2: 'L', 3: 'L', 4: 'L', 5: 'L', 7: 'L' }),
  'SVA-70': decCells({ 7: 'L' }),
  'SVA-71': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B', 8: 'B', 9: 'B', 10: 'L', 11: 'B', 14: 'L', 15: 'A', 16: 'A', 17: 'A' }),
  'KK-72': decCells({ 1: 'B', 2: 'B', 3: 'B', 4: 'B', 5: 'B', 7: 'A', 8: 'A', 10: 'A', 11: 'A', 12: 'A', 14: 'C', 15: 'L', 16: 'L' }),
  'KK-73': decCells({ 1: 'L', 2: 'C', 3: 'C', 4: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'L', 14: 'A', 15: 'A', 16: 'L', 17: 'A' }),
  'ANNAI-74': decCells({ 1: 'L', 7: 'L' }),
  'KK-75': decCells({ 1: 'A+B:8', 2: 'B+C', 3: 'B', 4: 'A+B:8', 5: 'L', 7: 'A+B:8', 8: 'A', 9: 'A+B', 10: 'A', 11: 'A+B:8', 12: 'A', 14: 'C', 15: 'C', 16: 'B+C:8' }),
  'KK-76': decCells({}),
  'ANNAI-77': decCells({ 1: 'L', 2: 'C', 3: 'L' }),
  'SVA-78': decCells({ 1: 'L', 2: 'L', 3: 'L', 4: 'L' }),
  'KK-79': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B', 9: 'B', 10: 'B', 11: 'B', 12: 'L', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'M-80': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B+C:7', 8: 'B', 9: 'B', 10: 'B+C:7', 11: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'A' }),
  'M-81': decCells({ 1: 'C', 2: 'C', 3: 'C', 4: 'C', 5: 'L', 7: 'B', 8: 'B', 9: 'B', 10: 'B+C:7', 11: 'B', 14: 'A', 15: 'A', 16: 'A', 17: 'L' }),
  'KK-82': decCells({ 1: 'A', 2: 'L', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'L', 12: 'L', 14: 'B+C:7', 15: 'B+C:8', 16: 'B', 17: 'B' }),
  'KK-83': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'A+B', 17: 'A+B:8' }),
  'KK-84': decCells({ 1: 'A', 2: 'A', 3: 'A', 4: 'A', 5: 'A', 7: 'C', 8: 'C', 9: 'C', 10: 'C', 11: 'C', 12: 'L', 14: 'B', 15: 'B', 16: 'A+B', 17: 'A+B:8' }),
  'KK-85': decCells({ 1: 'B+C', 2: 'B+C', 3: 'B+C:7', 4: 'B+C:7', 5: 'L', 7: 'A+B:8', 8: 'A+B', 9: 'A+B', 10: 'A', 11: 'A+B', 12: 'A', 14: 'C', 15: 'C', 16: 'C' }),
  'KK-86': decCells({ 3: 'C', 4: 'C', 5: 'C', 7: 'B', 8: 'B+C:7', 9: 'B+C:7', 10: 'B', 11: 'B+C:7', 12: 'B', 14: 'A+B:8', 15: 'A', 16: 'A+B:8', 17: 'A' }),
  'KK-87': decCells({ 14: 'B', 15: 'B', 16: 'B', 17: 'B' }),
  'KK-88': decCells({ 15: 'A', 16: 'A' }),
  'SVA-89': decCells({ 15: 'A' }),
};

export const INITIAL_FAMILY_GROUP: Record<string, FamilyGroupRow> = {};

export const DEFAULT_FILTER_STATE: FilterState = {
  search: '',
  contractor: 'ALL',
  supervisor: 'ALL',
  statusFilter: 'all',
  statusDay: getLiveDefaultDay(PERIOD_YEAR, PERIOD_MONTH_INDEX + 1),
  dayWindow: 'full',
  sortBy: 'default',
  showDeptCol: true,
  showSupervisorCol: true,
  compactRows: false,
  rosterStanding: 'active_in_period',
};

export const INITIAL_SAVED_VIEWS: SavedView[] = [
  {
    id: 'view-ot-watch',
    name: 'CL Missing OT Hours',
    section: 'cl',
    filters: {
      ...DEFAULT_FILTER_STATE,
      statusFilter: 'missing_ot',
      sortBy: 'ot_desc',
    },
    createdBy: 'Workspace Admin',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
  {
    id: 'view-week3-all',
    name: 'Dec 15–21 Active Window',
    section: 'all',
    filters: {
      ...DEFAULT_FILTER_STATE,
      dayWindow: 'w3',
      compactRows: true,
    },
    createdBy: 'HR Desk',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
];

const DEPT_COLORS = ['blue', 'emerald', 'violet', 'amber', 'rose', 'teal', 'indigo', 'slate'] as const;

export function makeDepartmentCode(name: string): string {
  const cleaned = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .trim();
  if (!cleaned) return 'DEPT';
  const words = cleaned.split(/\s+/);
  if (words.length >= 2) {
    return words
      .map((w) => w.slice(0, 3))
      .join('')
      .slice(0, 8);
  }
  return cleaned.slice(0, 6);
}

export function buildInitialDepartments(employees: EmployeeRow[]) {
  const now = new Date().toISOString();
  const byName = new Map<
    string,
    {
      id: string;
      name: string;
      code: string;
      type: 'department' | 'contractor';
      color: (typeof DEPT_COLORS)[number];
      defaultShift: 'A' | 'B' | 'C' | 'G';
      isActive: boolean;
      createdAt: string;
    }
  >();

  const starterDepartments: {
    name: string;
    code: string;
    type: 'department' | 'contractor';
    color: (typeof DEPT_COLORS)[number];
    defaultShift: 'A' | 'B' | 'C' | 'G';
  }[] = [
    { name: 'PRODUCTION', code: 'PROD', type: 'department', color: 'blue', defaultShift: 'A' },
    { name: 'PPC', code: 'PPC', type: 'department', color: 'indigo', defaultShift: 'G' },
    { name: 'QUALITY', code: 'QA', type: 'department', color: 'emerald', defaultShift: 'G' },
    { name: 'ASSEMBLY', code: 'ASM', type: 'department', color: 'teal', defaultShift: 'A' },
    { name: 'DISPATCH', code: 'DISP', type: 'department', color: 'amber', defaultShift: 'G' },
    { name: 'MAINTENANCE', code: 'MAINT', type: 'department', color: 'violet', defaultShift: 'G' },
    { name: 'TOOLING', code: 'TOOL', type: 'department', color: 'rose', defaultShift: 'G' },
    { name: 'DEVELOPMENT', code: 'DEV', type: 'department', color: 'slate', defaultShift: 'G' },
    { name: 'ANNAI ENTERPRISES', code: 'ANNAI', type: 'contractor', color: 'blue', defaultShift: 'A' },
    { name: 'KK ENTERPRISES', code: 'KK', type: 'contractor', color: 'emerald', defaultShift: 'A' },
    { name: 'MARATHAN', code: 'MAR', type: 'contractor', color: 'violet', defaultShift: 'A' },
    { name: 'NAPS', code: 'NAPS', type: 'contractor', color: 'amber', defaultShift: 'G' },
    { name: 'SVA', code: 'SVA', type: 'contractor', color: 'teal', defaultShift: 'A' },
  ];

  for (const s of starterDepartments) {
    byName.set(s.name, {
      id: `dept-${s.code.toLowerCase()}`,
      name: s.name,
      code: s.code,
      type: s.type,
      color: s.color,
      defaultShift: s.defaultShift,
      isActive: true,
      createdAt: now,
    });
  }

  let idx = starterDepartments.length;
  for (const emp of employees) {
    const cleanName = String(emp.departmentOrContractor ?? '').trim().toUpperCase();
    if (!cleanName || byName.has(cleanName)) continue;
    const isContractor = emp.category === 'CL';
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    byName.set(cleanName, {
      id: `dept-${slug || idx}`,
      name: cleanName,
      code: makeDepartmentCode(cleanName),
      type: isContractor ? 'contractor' : 'department',
      color: DEPT_COLORS[idx % DEPT_COLORS.length],
      defaultShift: emp.shiftDefault ?? 'A',
      isActive: true,
      createdAt: now,
    });
    idx += 1;
  }

  return Array.from(byName.values());
}

export function buildEmptyPeriod(
  year: number,
  month: number,
  employees: EmployeeRow[],
  options?: { locked?: boolean; holidays?: Record<number, string> }
): PeriodData {
  const periodKey = formatPeriodKey(year, month);
  const days = daysInYearMonth(year, month);
  const now = new Date().toISOString();
  const cells: Record<string, CellRecord[]> = {};
  for (const emp of employees) {
    cells[emp.id] = Array.from({ length: days }, () => ({
      code: '',
      version: 1,
      updatedBy: 'System',
      updatedAt: now,
    }));
  }
  return {
    periodKey,
    year,
    month,
    label: formatPeriodLabel(year, month),
    daysInMonth: days,
    locked: Boolean(options?.locked),
    lockedDays: {},
    lockedWeeks: {},
    cells,
    holidays: options?.holidays ?? {},
    familyGroup: {},
  };
}

export function buildHistoricalSeedPeriods(employees: EmployeeRow[]): Record<string, PeriodData> {
  const now = new Date().toISOString();
  const periods: Record<string, PeriodData> = {};

  const year = 2026;
  const month = 12;
  const key = formatPeriodKey(year, month);
  const days = daysInYearMonth(year, month);
  const cells: Record<string, CellRecord[]> = {};

  for (const emp of employees) {
    const seed = INITIAL_GRID_VALUES[emp.id] ?? [];
    cells[emp.id] = Array.from({ length: days }, (_, i) => ({
      code: seed[i] ?? '',
      version: 1,
      updatedBy: 'Imported Excel',
      updatedAt: now,
    }));
  }

  periods[key] = {
    periodKey: key,
    year,
    month,
    label: formatPeriodLabel(year, month),
    daysInMonth: days,
    locked: false,
    lockedDays: {},
    lockedWeeks: {},
    cells,
    holidays: { ...INITIAL_HOLIDAYS },
    familyGroup: { ...INITIAL_FAMILY_GROUP },
  };

  return periods;
}

export interface RetentionMetrics {
  label: string;
  startHeadcount: number;
  joined: number;
  exited: number;
  retained: number;
  endHeadcount: number;
  retainRatioPct: number;
  turnoverPct: number;
}

export function computeRetentionForRange(
  employees: EmployeeRow[],
  rangeStart: string,
  rangeEnd: string,
  label: string
): RetentionMetrics {
  let startHeadcount = 0;
  let joined = 0;
  let exited = 0;
  let retained = 0;
  let endHeadcount = 0;

  for (const emp of employees) {
    const doj = emp.doj ?? '2020-01-01';
    const dor = emp.dor;
    const isAtStart = doj <= rangeStart && (!dor || dor >= rangeStart);
    const joinedInRange = doj >= rangeStart && doj <= rangeEnd;
    const exitedInRange = Boolean(dor && dor >= rangeStart && dor <= rangeEnd);
    const isAtEnd = doj <= rangeEnd && (!dor || dor > rangeEnd);

    if (isAtStart) startHeadcount += 1;
    if (joinedInRange) joined += 1;
    if (exitedInRange) exited += 1;
    if (isAtStart && !exitedInRange) retained += 1;
    if (isAtEnd) endHeadcount += 1;
  }

  const retainRatioPct =
    startHeadcount > 0
      ? Number(((retained / startHeadcount) * 100).toFixed(1))
      : endHeadcount > 0
      ? 100
      : 0;
  const avgHeadcount = (startHeadcount + endHeadcount) / 2;
  const turnoverPct =
    avgHeadcount > 0 ? Number(((exited / avgHeadcount) * 100).toFixed(1)) : 0;

  return {
    label,
    startHeadcount,
    joined,
    exited,
    retained,
    endHeadcount,
    retainRatioPct,
    turnoverPct,
  };
}

export function isSafePhotoUrl(url?: string): boolean {
  if (!url) return false;
  if (/^\/src\/assets\/images\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(url)) {
    return true;
  }
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length <= 450_000) {
    return true;
  }
  return false;
}

export function maskMobile(mobile: string | undefined, role: string): string {
  if (!mobile) return '—';
  if (role === 'admin' || role === 'hr') return mobile;
  if (mobile.length <= 4) return '••••';
  return `${'•'.repeat(mobile.length - 4)}${mobile.slice(-4)}`;
}

import { normalizeAttendanceCode, parseAttendanceCell } from '../engines/attendanceParser.ts';

export function parseCode(raw: string): ParsedAttendance | null {
  return parseAttendanceCell(raw);
}

export function normalizeCodeInput(raw: string): string | null {
  return normalizeAttendanceCode(raw);
}
