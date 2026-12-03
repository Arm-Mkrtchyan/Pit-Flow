/** A sheet as rows of raw cell values. */
export type Rows = readonly (readonly unknown[])[];

export interface SheetRows {
  name: string;
  rows: Rows;
}

/** Read every sheet of a workbook as rows (SheetJS is loaded lazily). */
export async function readWorkbook(buffer: ArrayBuffer): Promise<SheetRows[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  return wb.SheetNames.flatMap((name) => {
    const ws = wb.Sheets[name];
    if (!ws) return [];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
    return [{ name, rows }];
  });
}

/** Cell as trimmed text with single spaces; '' when empty. */
export const text = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim();

/** Cell as a finite number, or undefined. Text with a decimal comma is accepted. */
export function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s/g, '').replace(',', '.');
  if (s === '' || !/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return undefined;
  return Number(s);
}

export const cell = (rows: Rows, r: number, c: number): unknown => rows[r]?.[c] ?? null;

/** Index of the first cell of a row whose text matches, or -1. */
export const findCol = (row: readonly unknown[] | undefined, re: RegExp, from = 0): number => {
  if (!row) return -1;
  for (let c = from; c < row.length; c++) if (re.test(text(row[c]))) return c;
  return -1;
};
