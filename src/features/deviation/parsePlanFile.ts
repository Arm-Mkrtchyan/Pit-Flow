import type { IsoDate } from '../../types/domain';
import { cellToIsoDate } from '../../shared/utils/dates';
import { parseNumber } from '../../shared/utils/numbers';
import type { WorkBook } from 'xlsx';
import { isLg, LG_KEY, planKey } from './blockKey';
import type { DeviationCategory, ParsedPlan, PlanEntry } from './types';

/*
 * Two mining plan formats are accepted:
 *
 * Weekly plan ("План горных работ … на период …"): sheets "Блоки CuEq" (ore, CuEq at or above
 * the cutoff) and "Блоки CuEq ниже порога" (below the cutoff). Each has a header row
 * "Блок, Участок, …" followed by one column per date; one row per block with tonnes per date.
 * Rows "ИТОГО" and notes below the table are skipped.
 *
 * Monthly plan ("План горных работ ЗММК на Декабрь 2026г."): one sheet with a header row
 * "<empty>, ед.изм., ИТОГО, <dates…>"; each block is a row "cn1740_mf_20 | влж. т | …" followed
 * by its grade rows (Cu %, Mo %, …). Summary rows (Итого …, contractors) and dump haulage
 * ("sb1860_3wd Перевозка временного отвала …") are skipped, so ore and overburden match the
 * file's "Итого добыча руды" and "Итого добыча вскрышных пород".
 *
 * Both: the row "Руда из склада LG" (weekly: on the "Горный план" sheet) becomes one block "LG",
 * ore reclaimed to the crusher.
 */

const SHEETS: ReadonlyArray<{ re: RegExp; fallback: DeviationCategory }> = [
  // Below-threshold first: its name also matches the ore sheet's pattern.
  { re: /блоки\s*cueq\s*ниже\s*порога/i, fallback: 'overburden' },
  { re: /блоки\s*cueq/i, fallback: 'crusher' },
];
const BLOCK_LABEL = /^блок$/i;
const TOTAL = /^итого/i;
const STOCKPILE = /^osp\s*\d+$/i;
/** Unit header of the plan-by-date sheets ("ед.изм.") and the wet-tonnes unit ("влж. т"). */
const UNIT_LABEL = /^ед\.?\s*изм/i;
const WET_TONNES = /^влж/i;
/** Dump haulage, not extraction. */
const HAULAGE = /перевозк/i;
/** Block name at the start of a row label: "cn1740_mf_20", "wn2235-5-wd", "osp8". */
const BLOCK_NAME = /^[a-z]{1,4}\d{3,4}[-_\w]*$/i;

export class PlanFormatError extends Error {}

/**
 * Destination of a planned block by its name: "wd" → overburden; a pit block that also names
 * "osp" goes to an OSP stockpile; a stockpile itself ("osp8") is reclaimed to the crusher;
 * "mf" → crusher; anything else by its sheet.
 */
export function planCategory(name: string, fallback: DeviationCategory): DeviationCategory {
  const n = name.trim().toLowerCase();
  if (STOCKPILE.test(n)) return 'crusher';
  if (/wd/.test(n)) return 'overburden';
  if (/osp/.test(n)) return 'osp';
  if (/mf/.test(n)) return 'crusher';
  return fallback;
}

type Rows = unknown[][];

const sheetRows = (XLSX: typeof import('xlsx'), wb: WorkBook, name: string): Rows | null => {
  const ws = wb.Sheets[name];
  return ws?.['!ref']
    ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null })
    : null;
};

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const tonnesOf = (cell: unknown): number | undefined => {
  const v = parseNumber(typeof cell === 'number' || typeof cell === 'string' ? cell : null);
  return v !== undefined && Number.isFinite(v) && v > 0 ? v : undefined;
};

/** Date columns of a header row: cells that read as dates (numbers or Date cells). */
function dateColumns(header: readonly unknown[]): Array<{ col: number; date: IsoDate }> {
  const out: Array<{ col: number; date: IsoDate }> = [];
  header.forEach((v, col) => {
    if (typeof v !== 'number' && !(v instanceof Date)) return;
    const date = cellToIsoDate(v);
    if (date) out.push({ col, date });
  });
  return out;
}

/** A plan-by-date table: header row with "ед.изм." in column B, then dates. */
function byDateTable(rows: Rows) {
  const headerIdx = rows.findIndex((r) => UNIT_LABEL.test(text(r[1])));
  const header = rows[headerIdx];
  if (!header) return null;
  const dateCols = dateColumns(header);
  return dateCols.length > 0 ? { body: rows.slice(headerIdx + 1), dateCols } : null;
}

/** Entries of one row label, tonnes per date column. */
function rowEntries(
  row: readonly unknown[],
  dateCols: ReadonlyArray<{ col: number; date: IsoDate }>,
  name: string,
  key: string,
  category: DeviationCategory,
): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const { col, date } of dateCols) {
    const v = tonnesOf(row[col]);
    if (v !== undefined) out.push({ date, key, name, category, tonnes: v });
  }
  return out;
}

/** The first "… из склада LG …" wet-tonnes row (later ones repeat it in breakdowns). */
function lgEntries(table: NonNullable<ReturnType<typeof byDateTable>>): PlanEntry[] {
  const row = table.body.find((r) => isLg(text(r[0])) && WET_TONNES.test(text(r[1])));
  return row ? rowEntries(row, table.dateCols, 'LG', LG_KEY, 'crusher') : [];
}

/** Weekly plan: the "Блоки CuEq" sheets, plus LG from the plan-by-date sheet; null if absent. */
function parseWeekly(XLSX: typeof import('xlsx'), wb: WorkBook): ParsedPlan | null {
  const entries: PlanEntry[] = [];
  const dates = new Set<IsoDate>();
  const used = new Set<string>();
  let found = 0;

  for (const { re, fallback } of SHEETS) {
    const sheetName = wb.SheetNames.find((n) => re.test(n.trim()) && !used.has(n));
    const rows = sheetName ? sheetRows(XLSX, wb, sheetName) : null;
    if (!sheetName || !rows) continue;
    used.add(sheetName);

    const headerIdx = rows.findIndex((r) => r.some((v) => BLOCK_LABEL.test(text(v))));
    const header = rows[headerIdx];
    if (!header) continue;
    found++;
    const nameCol = header.findIndex((v) => BLOCK_LABEL.test(text(v)));
    const dateCols = dateColumns(header);
    dateCols.forEach((d) => dates.add(d.date));

    for (const row of rows.slice(headerIdx + 1)) {
      const name = text(row[nameCol]);
      if (!name || TOTAL.test(name) || /\s/.test(name)) continue; // totals, notes
      entries.push(...rowEntries(row, dateCols, name, planKey(name), planCategory(name, fallback)));
    }
  }
  if (found === 0) return null;

  // LG stockpile ore is only on the plan-by-date sheet ("Горный план"); only the plan period.
  for (const name of wb.SheetNames) {
    if (used.has(name)) continue;
    const rows = sheetRows(XLSX, wb, name);
    const table = rows ? byDateTable(rows) : null;
    const lg = table ? lgEntries(table).filter((e) => dates.has(e.date)) : [];
    if (lg.length > 0) {
      entries.push(...lg);
      break;
    }
  }
  return { dates: [...dates].sort(), entries };
}

/** Monthly plan: the first sheet with a plan-by-date table of block rows; null if none. */
function parseMonthly(XLSX: typeof import('xlsx'), wb: WorkBook): ParsedPlan | null {
  for (const sheetName of wb.SheetNames) {
    const rows = sheetRows(XLSX, wb, sheetName);
    const table = rows ? byDateTable(rows) : null;
    if (!table) continue;
    const entries: PlanEntry[] = [];
    let blocks = 0;
    for (const row of table.body) {
      const label = text(row[0]);
      if (!label || !WET_TONNES.test(text(row[1])) || HAULAGE.test(label)) continue;
      // "wn2235-5-wd «Э.К. Констракшн»": the block name is the first word.
      const name = label.split(/\s+/)[0] ?? '';
      if (!BLOCK_NAME.test(name) || isLg(name)) continue;
      blocks++;
      entries.push(
        ...rowEntries(row, table.dateCols, name, planKey(name), planCategory(name, 'crusher')),
      );
    }
    if (blocks === 0) continue;
    entries.push(...lgEntries(table));
    return { dates: table.dateCols.map((d) => d.date).sort(), entries };
  }
  return null;
}

export async function parsePlanWorkbook(buffer: ArrayBuffer): Promise<ParsedPlan> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  const plan = parseWeekly(XLSX, wb) ?? parseMonthly(XLSX, wb);
  if (!plan) throw new PlanFormatError('notFound');
  return plan;
}
