import writeXlsxFile from 'write-excel-file/browser';
import type { Cell, FileContent, Row, Sheet } from 'write-excel-file/browser';

export type CsvCell = string | number | boolean | null | undefined;

function sanitizeFormulaText(raw: string): string {
  if (/^[=+\-@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function formatCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '""';
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  const safe = sanitizeFormulaText(String(value));
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvContent(headers: string[], rows: CsvCell[][]): string {
  const lines: string[] = [];
  if (headers.length > 0) {
    lines.push(headers.map((h) => formatCsvCell(h)).join(','));
  }
  for (const row of rows) {
    lines.push(row.map((cell) => formatCsvCell(cell)).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export interface ExportSheetSection {
  title: string;
  headers: string[];
  rows: CsvCell[][];
  stickyColumnsCount?: number;
}

export type CsvSection = ExportSheetSection;

function sanitizeSheetName(raw: string, used: Set<string>): string {
  let clean = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) clean = 'Sheet';
  clean = clean.slice(0, 31);
  let candidate = clean;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${n}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function toExcelHeaderCell(label: string): Cell {
  return {
    value: label,
    type: String,
    fontWeight: 'bold',
    backgroundColor: '#1E293B',
    textColor: '#FFFFFF',
    borderColor: '#334155',
    borderStyle: 'thin',
    alignVertical: 'center',
  };
}

function toExcelBodyCell(raw: CsvCell, altRow: boolean): Cell {
  const bg = altRow ? '#F8FAFC' : '#FFFFFF';
  if (raw === null || raw === undefined || raw === '') {
    return {
      value: '',
      type: String,
      backgroundColor: bg,
      borderColor: '#E2E8F0',
      borderStyle: 'thin',
    };
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return {
      value: raw,
      type: Number,
      align: 'right',
      backgroundColor: bg,
      borderColor: '#E2E8F0',
      borderStyle: 'thin',
    };
  }
  if (typeof raw === 'boolean') {
    return {
      value: raw,
      type: Boolean,
      align: 'center',
      backgroundColor: bg,
      borderColor: '#E2E8F0',
      borderStyle: 'thin',
    };
  }
  const text = sanitizeFormulaText(String(raw));
  return {
    value: text,
    type: String,
    backgroundColor: bg,
    borderColor: '#E2E8F0',
    borderStyle: 'thin',
  };
}

export async function downloadExcelWorkbook(
  filename: string,
  sections: ExportSheetSection[]
): Promise<void> {
  const safeName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const usedNames = new Set<string>();

  const sheets: Sheet<FileContent>[] = sections.map((sec) => {
    const colWidths = sec.headers.map((h, colIdx) => {
      let maxLen = h.length;
      const sampleCount = Math.min(sec.rows.length, 60);
      for (let r = 0; r < sampleCount; r++) {
        const val = sec.rows[r]?.[colIdx];
        if (val !== null && val !== undefined) {
          maxLen = Math.max(maxLen, String(val).length);
        }
      }
      return { width: Math.min(40, Math.max(8, maxLen + 3)) };
    });

    const data: Row[] = [
      sec.headers.map((h) => toExcelHeaderCell(h)),
      ...sec.rows.map((row, rIdx) =>
        sec.headers.map((_, cIdx) => toExcelBodyCell(row[cIdx], rIdx % 2 === 1))
      ),
    ];

    return {
      sheet: sanitizeSheetName(sec.title, usedNames),
      data,
      columns: colWidths,
      stickyRowsCount: 1,
      stickyColumnsCount: sec.stickyColumnsCount,
    };
  });

  await writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 10,
  }).toFile(safeName);
}

export function downloadCsv(filename: string, headers: string[], rows: CsvCell[][]): void {
  const csv = buildCsvContent(headers, rows);
  triggerBlobDownload(filename, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
}

export function downloadMultiSectionCsv(filename: string, sections: CsvSection[]): void {
  const blocks = sections.map((sec) => {
    const titleRow = formatCsvCell(sec.title);
    const body = buildCsvContent(sec.headers, sec.rows).replace(/^\uFEFF/, '');
    return `${titleRow}\r\n${body}`;
  });
  const csv = '\uFEFF' + blocks.join('\r\n\r\n');
  triggerBlobDownload(filename, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
}

export function downloadJson(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  triggerBlobDownload(filename, new Blob([json], { type: 'application/json;charset=utf-8;' }));
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
