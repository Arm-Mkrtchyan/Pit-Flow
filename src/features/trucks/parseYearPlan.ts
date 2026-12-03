import type { HaulFlow, MonthValues, TruckPlan, TruckUse } from '../../types/domain';
import { placeOf, slug, uniqueId } from './defaults';
import { findCol, num, readWorkbook, text, type Rows } from './workbook';

/**
 * Year production plan (e.g. «Производственный план ЗММК на 2027»): indicators per row, months
 * Январь…Декабрь as columns. Read from the «Погрузка и перевозка» section: every haulage flow is
 * a tonnage row (влж.т) followed by «Дистанция» (km) and «Перевозка» (t·km). Subtotals
 * («Всего», «Итого», «Общая») are skipped; a named subtotal is used only when it has no
 * «в том числе» rows below it.
 */

export class YearPlanFormatError extends Error {
  constructor() {
    super('Month columns or «Погрузка и перевозка» section not found');
  }
}

const MONTH_RE = [
  /^январ/i,
  /^феврал/i,
  /^март/i,
  /^апрел/i,
  /^ма[йя]/i,
  /^июн/i,
  /^июл/i,
  /^август/i,
  /^сентябр/i,
  /^октябр/i,
  /^ноябр/i,
  /^декабр/i,
];

const SUBTOTAL = /^(всего|итого|общая|общий)/i;
const DISTANCE = /^дистанц|^расстоян/i;
const TRANSPORT_UNIT = /т\s*[*·x×]\s*км|ткм/i;
const INCLUDING = /^в\s*том\s*числе/i;

/** Category of a plan section by its title. */
export function categoryOf(section: string): TruckUse {
  if (/временн|стар.*отвал|отвал.*стар/i.test(section)) return 'oldDumps';
  if (/дорог|дорож/i.test(section)) return 'roads';
  if (/руд/i.test(section)) return 'ore';
  return 'overburden';
}

interface Layout {
  head: number;
  unitCol: number;
  monthCols: number[];
}

function findLayout(rows: Rows): Layout | null {
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const row = rows[r] ?? [];
    const monthCols = MONTH_RE.map((re) => findCol(row, re));
    if (monthCols.every((c) => c >= 0)) {
      return { head: r, unitCol: findCol(row, /ед\.?\s*изм/i), monthCols };
    }
  }
  return null;
}

export async function parseYearPlanWorkbook(buffer: ArrayBuffer): Promise<TruckPlan> {
  for (const sheet of await readWorkbook(buffer)) {
    const plan = parseYearPlanRows(sheet.rows);
    if (plan) return plan;
  }
  throw new YearPlanFormatError();
}

export function parseYearPlanRows(rows: Rows): TruckPlan | null {
  const layout = findLayout(rows);
  if (!layout) return null;
  const { unitCol, monthCols } = layout;
  const label = (r: number) => text(rows[r]?.[0]);
  const unitOf = (r: number) => (unitCol >= 0 ? text(rows[r]?.[unitCol]) : '');
  const values = (r: number): MonthValues => monthCols.map((c) => num(rows[r]?.[c]) ?? 0);
  const hasValues = (r: number) => monthCols.some((c) => num(rows[r]?.[c]) !== undefined);

  // Year from the title rows, e.g. «… на 2027 год».
  let year = new Date().getFullYear();
  for (let r = 0; r <= layout.head; r++) {
    const m = /(20\d\d)/.exec((rows[r] ?? []).map(text).join(' '));
    if (m?.[1]) {
      year = Number(m[1]);
      break;
    }
  }

  const start = rows.findIndex(
    (_, r) => r > layout.head && /погрузка\s*и\s*перевозка/i.test(label(r)),
  );
  if (start < 0) return null;

  const flows: HaulFlow[] = [];
  const ids = new Set<string>();
  let section = '';
  for (let r = start + 1; r < rows.length; r++) {
    const name = label(r);
    if (/^итого/i.test(name) && !hasValues(r)) break; // «Итого погрузка и перевозка»
    if (!hasValues(r)) {
      if (name && !INCLUDING.test(name)) section = name;
      continue;
    }
    if (DISTANCE.test(name) || TRANSPORT_UNIT.test(unitOf(r)) || /^перевозка$/i.test(name))
      continue;
    if (/^км$/i.test(unitOf(r))) continue;
    // A tonnage row must be followed by its distance row.
    if (!DISTANCE.test(label(r + 1))) continue;
    const tonnes = values(r);
    if (SUBTOTAL.test(name)) {
      // A subtotal is skipped when it is plain «Всего», has «в том числе» rows below it, or
      // equals the flows of its section read so far; otherwise it is the only row of its flow.
      if (/^(всего|итого)\s*$/i.test(name) || /^общая/i.test(name)) continue;
      if (INCLUDING.test(label(r + 3))) continue;
      const sum = flows.filter((f) => f.section === section).map((f) => f.tonnes);
      const total = (v: MonthValues) => v.reduce((a, b) => a + b, 0);
      const sectionSum = total(sum.map(total));
      if (sum.length > 0 && Math.abs(sectionSum - total(tonnes)) <= 0.005 * total(tonnes)) {
        continue;
      }
    }
    if (tonnes.every((v) => v <= 0)) continue;
    const contractor = /подряд/i.test(name);
    const id = uniqueId(slug(`${section}-${name}`), ids);
    ids.add(id);
    flows.push({
      id,
      section,
      name,
      place: placeOf(name),
      category: categoryOf(section),
      contractor,
      included: !contractor,
      tonnes,
      distanceKm: values(r + 1),
    });
  }
  if (flows.length === 0) return null;
  return {
    year,
    flows,
  };
}
