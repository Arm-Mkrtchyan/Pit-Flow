import type { FleetTruck } from '../../types/domain';
import { clamp01, MONTHS, slug, uniqueId } from './defaults';
import { findCol, num, readWorkbook, text, type Rows, type SheetRows } from './workbook';

/**
 * Fleet list with monthly КТГ and КИО (e.g. «КТГ КИО 2027г.», sheet «КТГ-Т Т»):
 *   № | Модель | Серийный номер | Год выпуска | Гаражный номер | Наработка | 12 × (КТГ, КИО)
 * Rows with only column A filled are group headers («САТ 777»); «Общая КТГ и КИО» rows are
 * averages and are skipped. Values outside 0…1 are clamped.
 * The excavator sheet («КТГ-ПиБ Т», loading and drilling equipment) has the same layout and is
 * read too, when present.
 */

export class FleetFormatError extends Error {
  constructor() {
    super('КТГ/КИО columns not found');
  }
}

/** One machine row of a КТГ/КИО sheet. */
export interface CoefRow {
  /** Group header above it, e.g. «САТ 993». */
  group: string;
  model: string;
  serial: string;
  garageNo: string;
  year: number | null;
  ktg: number[];
  kio: number[];
}

export interface ParsedFleet {
  sheet: string;
  trucks: FleetTruck[];
  /** Rows of the excavator sheet («КТГ-ПиБ Т»); null when the file has none. */
  excavators: CoefRow[] | null;
  /** Values outside 0…1 that were clamped. */
  clamped: number;
}

/** The loading and drilling equipment sheet: «КТГ-ПиБ Т». */
const EXCAVATOR_SHEET = /пиб/i;

const SUMMARY = /общая|итого|средн|всего/i;

interface Layout {
  head: number;
  pairs: Array<{ ktg: number; kio: number }>;
  model: number;
  serial: number;
  year: number;
  garage: number;
}

function findLayout(rows: Rows): Layout | null {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const pairs: Layout['pairs'] = [];
    for (let c = 0; c < row.length; c++) {
      if (/^ктг$/i.test(text(row[c])) && /^кио$/i.test(text(row[c + 1]))) {
        pairs.push({ ktg: c, kio: c + 1 });
      }
    }
    if (pairs.length < MONTHS) continue;
    // Column titles sit in one of the rows above the КТГ/КИО row.
    const col = (re: RegExp) => {
      for (let h = r; h >= Math.max(0, r - 4); h--) {
        const c = findCol(rows[h], re);
        if (c >= 0) return c;
      }
      return -1;
    };
    return {
      head: r,
      pairs: pairs.slice(0, MONTHS),
      model: col(/модел|model/i),
      serial: col(/серийн|serial/i),
      year: col(/год\s*вып|year/i),
      garage: col(/гараж|garage/i),
    };
  }
  return null;
}

/** The truck sheet: «КТГ-Т Т» if present, else the first sheet with a КТГ/КИО table. */
function pickSheet(sheets: SheetRows[]): { sheet: SheetRows; layout: Layout } | null {
  const ordered = [
    ...sheets.filter((s) => /-\s*т\s*т\s*$/i.test(s.name.trim())),
    ...sheets.filter((s) => !/-\s*т\s*т\s*$/i.test(s.name.trim()) && !EXCAVATOR_SHEET.test(s.name)),
  ];
  for (const sheet of ordered) {
    const layout = findLayout(sheet.rows);
    if (layout) return { sheet, layout };
  }
  return null;
}

/** Machine rows below the КТГ/КИО header; group headers and «Общая» rows are skipped. */
function readRows(rows: Rows, layout: Layout): { rows: CoefRow[]; clamped: number } {
  const out: CoefRow[] = [];
  let group = '';
  let clamped = 0;
  const read = (v: unknown) => {
    const n = num(v) ?? 0;
    const c = clamp01(n);
    if (c !== n) clamped++;
    return c;
  };
  for (let r = layout.head + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const first = text(row[0]);
    const model = layout.model >= 0 ? text(row[layout.model]) : '';
    const hasValues = layout.pairs.some((p) => num(row[p.ktg]) !== undefined);
    if (SUMMARY.test(first)) continue;
    if (!hasValues) {
      // A group header: text in column A only.
      if (first && !model && num(row[0]) === undefined) group = first;
      continue;
    }
    if (!model && !first) continue;
    out.push({
      group,
      model: model || group,
      serial: layout.serial >= 0 ? text(row[layout.serial]) : '',
      garageNo: layout.garage >= 0 ? text(row[layout.garage]) : '',
      year: layout.year >= 0 ? (num(row[layout.year]) ?? null) : null,
      ktg: layout.pairs.map((p) => read(row[p.ktg])),
      kio: layout.pairs.map((p) => read(row[p.kio])),
    });
  }
  return { rows: out, clamped };
}

export async function parseFleetWorkbook(buffer: ArrayBuffer): Promise<ParsedFleet> {
  const sheets = await readWorkbook(buffer);
  const picked = pickSheet(sheets);
  if (!picked) throw new FleetFormatError();
  const { sheet, layout } = picked;
  const read = readRows(sheet.rows, layout);
  const ids = new Set<string>();
  const trucks: FleetTruck[] = read.rows.map((r, i) => {
    const id = uniqueId(slug(`${r.model}-${r.garageNo || i + 1}`), ids);
    ids.add(id);
    return { id, typeId: null, ...r };
  });

  const excSheet = sheets.find((sh) => EXCAVATOR_SHEET.test(sh.name));
  const excLayout = excSheet ? findLayout(excSheet.rows) : null;
  const exc = excSheet && excLayout ? readRows(excSheet.rows, excLayout) : null;
  return {
    sheet: sheet.name,
    trucks,
    excavators: exc?.rows ?? null,
    clamped: read.clamped + (exc?.clamped ?? 0),
  };
}
