import type {
  CellRecord,
  DailyShiftDetail,
  ParsedAttendance,
  ShiftCode,
  ShiftConfig,
} from '../types/attendance.ts';

export const SHIFT_ORDER: ShiftCode[] = ['A', 'B', 'C', 'G'];

const BANNED_NON_SHIFT_TOKENS = new Set([
  'L',
  'OFF',
  'COFF',
  'COMP',
  'COMPOFF',
  'LEAVE',
  'HOLIDAY',
  'ABSENT',
  'AB',
  'WO',
  'W',
  'P',
  'HD',
]);

export interface AttendanceValidationResult {
  valid: boolean;
  canonicalCode: string;
  shifts: DailyShiftDetail[];
  error?: string;
}

export function isValidShiftCode(v: string): v is ShiftCode {
  return v === 'A' || v === 'B' || v === 'C' || v === 'G';
}

export function formatShiftDetails(details: DailyShiftDetail[]): string {
  if (!details || details.length === 0) return '';
  const sorted = [...details].sort(
    (a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift)
  );
  return sorted
    .map((d) => {
      if (typeof d.actualHours === 'number' && Number.isFinite(d.actualHours)) {
        const clean = Number(d.actualHours.toFixed(2));
        return `${d.shift}:${clean}`;
      }
      return d.shift;
    })
    .join(',');
}

/**
 * Validates and normalizes strict shift-only attendance entry (A, B, C, G only).
 * Supports:
 *   ""          -> blank (unmarked)
 *   "A"         -> [{ shift: 'A' }]
 *   "A:7"       -> [{ shift: 'A', actualHours: 7 }]
 *   "A,B"       -> [{ shift: 'A' }, { shift: 'B' }]
 *   "A:7,B:4"   -> [{ shift: 'A', actualHours: 7 }, { shift: 'B', actualHours: 4 }]
 *   "C:6,G"     -> [{ shift: 'C', actualHours: 6 }, { shift: 'G' }]
 * Rejects L, OFF, COFF, ambiguous "A,B:4", invalid hours <= 0 or > 24, or duplicate shifts.
 */
export function validateAndNormalizeAttendance(raw: string): AttendanceValidationResult {
  const trimmed = String(raw ?? '').trim().toUpperCase();
  if (!trimmed) {
    return { valid: true, canonicalCode: '', shifts: [] };
  }

  // Reject banned non-shift codes immediately with clear guidance
  const bareTokens = trimmed
    .split(/[,+;\s:]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const tok of bareTokens) {
    if (BANNED_NON_SHIFT_TOKENS.has(tok)) {
      return {
        valid: false,
        canonicalCode: '',
        shifts: [],
        error: `"${tok}" is not a valid attendance entry. Only shift codes A, B, C, and G are allowed. Record leave in Employee Profiles and holidays in Settings Calendar.`,
      };
    }
  }

  // Reject ambiguous format like "A,B:4" or "A+B:8" where an earlier shift has no explicit hours before a trailing :hours
  if (/^[ABCG](?:[,+/][ABCG])+:\d+(?:\.\d+)?$/.test(trimmed.replace(/\s+/g, ''))) {
    return {
      valid: false,
      canonicalCode: '',
      shifts: [],
      error: 'Ambiguous shift hours format. Specify hours explicitly per shift (e.g. A:8,B:4 instead of A,B:4).',
    };
  }

  // Split by comma or plus (allowing spaces around them)
  const segments = trimmed
    .replace(/\s+/g, '')
    .split(/[,+]+/)
    .filter(Boolean);

  if (segments.length === 0) {
    return { valid: true, canonicalCode: '', shifts: [] };
  }

  const seen = new Set<ShiftCode>();
  const details: DailyShiftDetail[] = [];

  for (const seg of segments) {
    // Also detect shorthand "AB" (2 adjacent shift letters without separator) -> allow if purely [ABCG]+? No, prefer explicit A,B, or support AB safely if no colon
    const colonParts = seg.split(':');
    if (colonParts.length > 2) {
      return {
        valid: false,
        canonicalCode: '',
        shifts: [],
        error: `Invalid shift segment "${seg}". Use format like A:7 or A:7,B:4.`,
      };
    }

    const shiftPart = colonParts[0];
    if (!isValidShiftCode(shiftPart)) {
      // Check if user typed "AB" without comma and no colon
      if (colonParts.length === 1 && /^[ABCG]{2,4}$/.test(shiftPart)) {
        for (const ch of shiftPart) {
          if (isValidShiftCode(ch) && !seen.has(ch)) {
            seen.add(ch);
            details.push({ shift: ch });
          }
        }
        continue;
      }
      return {
        valid: false,
        canonicalCode: '',
        shifts: [],
        error: `Invalid shift "${shiftPart}". Allowed shift codes are A, B, C, and G only.`,
      };
    }

    if (seen.has(shiftPart)) {
      return {
        valid: false,
        canonicalCode: '',
        shifts: [],
        error: `Duplicate shift "${shiftPart}" in the same cell.`,
      };
    }

    let actualHours: number | undefined;
    if (colonParts.length === 2) {
      const hrsStr = colonParts[1];
      if (!/^\d+(?:\.\d+)?$/.test(hrsStr)) {
        return {
          valid: false,
          canonicalCode: '',
          shifts: [],
          error: `Invalid working hours "${hrsStr}" for Shift ${shiftPart}.`,
        };
      }
      const hrs = Number(hrsStr);
      if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24) {
        return {
          valid: false,
          canonicalCode: '',
          shifts: [],
          error: `Shift ${shiftPart} hours must be between 0.1 and 24.`,
        };
      }
      actualHours = Number(hrs.toFixed(2));
    }

    seen.add(shiftPart);
    details.push(actualHours !== undefined ? { shift: shiftPart, actualHours } : { shift: shiftPart });
  }

  const sorted = [...details].sort(
    (a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift)
  );

  return {
    valid: true,
    canonicalCode: formatShiftDetails(sorted),
    shifts: sorted,
  };
}

/**
 * Legacy-compatible input normalizer returning canonical string or null if invalid.
 */
export function normalizeAttendanceCode(raw: string): string | null {
  const res = validateAndNormalizeAttendance(raw);
  return res.valid ? res.canonicalCode : null;
}

/**
 * Extracts structured DailyShiftDetail[] from a CellRecord (preferring structured `cell.shifts`,
 * falling back to parsing `cell.code`).
 */
export function getCellShiftDetails(cell?: Pick<CellRecord, 'code' | 'shifts'> | null): DailyShiftDetail[] {
  if (!cell) return [];
  if (Array.isArray(cell.shifts) && cell.shifts.length > 0) {
    return cell.shifts.filter((s) => isValidShiftCode(s.shift));
  }
  const code = String(cell.code ?? '').trim();
  if (!code) return [];
  const res = validateAndNormalizeAttendance(code);
  if (res.valid) return res.shifts;
  return [];
}

/**
 * Legacy-tolerant attendance parser for UI/reporting consumers reading CellRecord or raw string.
 */
export function parseAttendanceCell(
  input: string | Pick<CellRecord, 'code' | 'shifts'> | null | undefined,
  shiftConfigs?: Record<ShiftCode, ShiftConfig>
): ParsedAttendance | null {
  if (!input) return null;
  if (typeof input !== 'string') {
    const details = getCellShiftDetails(input);
    if (details.length === 0 && !input.code?.trim()) return null;
    if (details.length > 0) {
      let totalHours = 0;
      let hasExplicit = false;
      for (const d of details) {
        const std = shiftConfigs?.[d.shift]?.standardHours ?? 8;
        if (typeof d.actualHours === 'number') {
          hasExplicit = true;
          totalHours += d.actualHours;
        } else {
          totalHours += std;
        }
      }
      return {
        shifts: details.map((d) => d.shift),
        details,
        isLeave: false,
        isOff: false,
        hours: hasExplicit ? Number(totalHours.toFixed(2)) : null,
        otHours: 0,
        needsOtHours: false,
      };
    }
    input = input.code ?? '';
  }

  const res = validateAndNormalizeAttendance(input);
  if (!res.valid || res.shifts.length === 0) return null;
  let total = 0;
  let hasExplicit = false;
  for (const d of res.shifts) {
    const std = shiftConfigs?.[d.shift]?.standardHours ?? 8;
    if (typeof d.actualHours === 'number') {
      hasExplicit = true;
      total += d.actualHours;
    } else {
      total += std;
    }
  }
  return {
    shifts: res.shifts.map((d) => d.shift),
    details: res.shifts,
    isLeave: false,
    isOff: false,
    hours: hasExplicit ? Number(total.toFixed(2)) : null,
    otHours: 0,
    needsOtHours: false,
  };
}

/**
 * Computes raw attendance hours from shift details using active ShiftConfig standard hours when omitted.
 */
export function computeRawAttendanceHours(
  details: DailyShiftDetail[],
  shiftConfigs: Record<ShiftCode, ShiftConfig>
): number {
  let sum = 0;
  for (const d of details) {
    const cfg = shiftConfigs[d.shift];
    const std = cfg?.standardHours ?? 8;
    sum += typeof d.actualHours === 'number' && Number.isFinite(d.actualHours) ? d.actualHours : std;
  }
  return Number(sum.toFixed(2));
}

/**
 * Computes scheduled duration (minutes) for a ShiftConfig, properly handling overnight spans (e.g. 22:00 -> 06:00).
 */
export function computeShiftSpanMinutes(cfg: Pick<ShiftConfig, 'startTime' | 'endTime' | 'overnight'>): number {
  const parseHm = (hm: string): number => {
    const [h, m] = hm.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
    return h * 60 + m;
  };
  const start = parseHm(cfg.startTime);
  let end = parseHm(cfg.endTime);
  if (cfg.overnight || end <= start) {
    end += 24 * 60;
  }
  return Math.max(0, end - start);
}
