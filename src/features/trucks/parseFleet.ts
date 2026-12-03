import type { FleetTruck } from '../../types/domain';
import { clamp01, MONTHS, slug, uniqueId } from './defaults';
import { findCol, num, readWorkbook, text, type Rows, type SheetRows } from './workbook';

/**
 * Fleet list with monthly КТГ and КИО (e.g. «КТГ КИО 2027г.», sheet «КТГ-Т Т»):
 *   № | Модель | Серийный номер | Год выпуска | Гаражный номер | Наработка | 12 × (КТГ, КИО)
 * Rows with only column A filled are group headers («САТ 777»); «Общая КТГ и КИО» rows are
 * averages and are skipped. Values outside 0…1 are clamped.
 */

export class FleetFormatError extends Error {
  constructor() {
    super('КТГ/КИО columns not found');
  }
}

export interface ParsedFleet {
  sheet: string;
  trucks: FleetTruck[];
  /** Values outside 0…1 that were clamped. */
  clamped: number;
}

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
    ...sheets.filter((s) => !/-\s*т\s*т\s*$/i.test(s.name.trim())),
  ];
  for (const sheet of ordered) {
    const layout = findLayout(sheet.rows);
    if (layout) return { sheet, layout };
  }
  return null;
}

export async function parseFleetWorkbook(buffer: ArrayBuffer): Promise<ParsedFleet> {
  const picked = pickSheet(await readWorkbook(buffer));
  if (!picked) throw new FleetFormatError();
  const { sheet, layout } = picked;
  const { rows } = sheet;
  const trucks: FleetTruck[] = [];
  const ids = new Set<string>();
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
    const garageNo = layout.garage >= 0 ? text(row[layout.garage]) : '';
    const name = model || group;
    const id = uniqueId(slug(`${name}-${garageNo || trucks.length + 1}`), ids);
    ids.add(id);
    trucks.push({
      id,
      typeId: null,
      group,
      model: name,
      serial: layout.serial >= 0 ? text(row[layout.serial]) : '',
      garageNo,
      year: layout.year >= 0 ? (num(row[layout.year]) ?? null) : null,
      ktg: layout.pairs.map((p) => read(row[p.ktg])),
      kio: layout.pairs.map((p) => read(row[p.kio])),
    });
  }
  return { sheet: sheet.name, trucks, clamped };
}
