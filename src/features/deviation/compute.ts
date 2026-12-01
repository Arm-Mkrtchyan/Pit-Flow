import type { IsoDate } from '../../types/domain';
import type { ParsedOrderFact } from '../actuals';
import { actualKey, displayName, LG_KEY } from './blockKey';
import {
  DEVIATION_CATEGORIES,
  SECTION_CATEGORIES,
  type DeviationCategory,
  type DeviationSection,
  type DeviationRow,
  type DeviationTables,
  type ParsedPlan,
  type Triple,
} from './types';

const EPS = 1e-6;

const emptyValues = (): Record<DeviationCategory, Triple> => ({
  crusher: { order: 0, plan: 0, fact: 0 },
  osp: { order: 0, plan: 0, fact: 0 },
  overburden: { order: 0, plan: 0, fact: 0 },
});

function addInto(
  target: Record<DeviationCategory, Triple>,
  src: Record<DeviationCategory, Triple>,
) {
  for (const c of DEVIATION_CATEGORIES) {
    target[c].order += src[c].order;
    target[c].plan += src[c].plan;
    target[c].fact += src[c].fact;
  }
}

/** Copy of `v` keeping only the columns of one section (others zero). */
function onlySection(
  v: Record<DeviationCategory, Triple>,
  section: DeviationSection,
): Record<DeviationCategory, Triple> {
  const out = emptyValues();
  for (const c of SECTION_CATEGORIES[section]) out[c] = { ...v[c] };
  return out;
}

const isZero = (v: Record<DeviationCategory, Triple>) =>
  DEVIATION_CATEGORIES.every(
    (c) => Math.abs(v[c].order) < EPS && Math.abs(v[c].plan) < EPS && Math.abs(v[c].fact) < EPS,
  );

/**
 * Deviation tables over the plan period, one per section (ore: crusher and OSP columns;
 * overburden: overburden column). Per date: the block rows with their subtotal; a grand total
 * last. Order and fact come from the plan/actual workbook, plan from the weekly plan.
 * Order/fact rows outside the plan period are ignored; all-zero block rows are dropped.
 */
export function computeDeviation(plan: ParsedPlan, orderFact: ParsedOrderFact): DeviationTables {
  const period = new Set(plan.dates);
  const factDates = new Set(orderFact.factDates);
  /** date → block key → values */
  const byDate = new Map<IsoDate, Map<string, Record<DeviationCategory, Triple>>>();
  const names = new Map<string, string>();
  const cell = (date: IsoDate, key: string) => {
    const blocks = byDate.get(date) ?? new Map<string, Record<DeviationCategory, Triple>>();
    byDate.set(date, blocks);
    const v = blocks.get(key) ?? emptyValues();
    blocks.set(key, v);
    return v;
  };

  for (const e of plan.entries) {
    cell(e.date, e.key)[e.category].plan += e.tonnes;
  }
  for (const r of orderFact.rows) {
    if (!period.has(r.date)) continue;
    const key = actualKey(r.name);
    // All LG stockpile rows (LG1890, LG1875-4, …) are shown as one "LG" row.
    if (!names.has(key)) names.set(key, key === LG_KEY ? 'LG' : r.name);
    const v = cell(r.date, key);
    const field = r.kind === 'order' ? 'order' : 'fact';
    v.crusher[field] += r.crusher;
    v.osp[field] += r.osp;
    v.overburden[field] += r.overburden;
  }

  const blocksOf = (date: IsoDate) =>
    [...(byDate.get(date) ?? new Map<string, Record<DeviationCategory, Triple>>())]
      .map(([key, values]) => ({ key, name: names.get(key) ?? displayName(key), values }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

  // Each block is split by section: its ore columns go to the ore table, its overburden
  // column to the overburden table (a block with both appears in both).
  const table = (section: DeviationSection): DeviationRow[] => {
    const rows: DeviationRow[] = [];
    const total = emptyValues();
    const totalToDate = emptyValues();
    for (const date of plan.dates) {
      const hasFact = factDates.has(date);
      const subtotal = emptyValues();
      for (const b of blocksOf(date)) {
        // Old dumps (WD…) have their own table; they are left out of the overburden one.
        if ((section === 'dumps') !== isOldDump(b.key)) continue;
        const values = onlySection(b.values, section);
        if (isZero(values)) continue;
        rows.push({
          key: `${date}|${b.name}`,
          kind: 'block',
          section,
          date,
          block: b.name,
          values,
          hasFact,
        });
        addInto(subtotal, values);
      }
      rows.push({
        key: `${date}|subtotal`,
        kind: 'subtotal',
        section,
        date,
        block: '',
        values: subtotal,
        hasFact,
      });
      addInto(total, subtotal);
      if (hasFact) addInto(totalToDate, subtotal);
    }
    rows.push({
      key: 'total',
      kind: 'total',
      section,
      date: null,
      block: '',
      values: total,
      hasFact: plan.dates.some((d) => factDates.has(d)),
      execRef: totalToDate,
    });
    return rows;
  };

  return { ore: table('ore'), overburden: table('overburden'), dumps: table('dumps') };
}

/** Execution of a reference (order or plan): signed difference fact − reference. */
export function execution(fact: number, ref: number): Execution {
  return { diff: fact - ref };
}

export interface Execution {
  diff: number;
}

/** What one category group of a row shows (shared by the table and the Excel export). */
export interface CategoryView {
  order: number;
  plan: number;
  /** Null when the date has no actual data yet. */
  fact: number | null;
  /** Null when there is no fact yet or nothing to compare (reference and fact both 0). */
  execOrder: Execution | null;
  execPlan: Execution | null;
}

export function categoryView(row: DeviationRow, c: DeviationCategory): CategoryView {
  const v = row.values[c];
  const ref = row.execRef?.[c] ?? v;
  const exec = (r: number): Execution | null =>
    !row.hasFact || (Math.abs(r) < EPS && Math.abs(v.fact) < EPS) ? null : execution(v.fact, r);
  return {
    order: v.order,
    plan: v.plan,
    fact: row.hasFact ? v.fact : null,
    execOrder: exec(ref.order),
    execPlan: exec(ref.plan),
  };
}

/** Block-column label of a row: block name (null), or the section subtotal label. */
export function rowLabelKey(row: DeviationRow): `deviation.subtotal.${DeviationSection}` | null {
  return row.kind === 'subtotal' ? `deviation.subtotal.${row.section}` : null;
}

/** Old dump being hauled: the actual workbook names it WD<elevation>-<n> (key "wd1860-4"). */
export function isOldDump(key: string): boolean {
  return /^wd\d/.test(key);
}

/** Group header above a category's columns; the old-dumps table has its own title. */
export function groupKey(
  section: DeviationSection,
  c: DeviationCategory,
): `deviation.group.${DeviationCategory}` | 'deviation.group.dumps' {
  return section === 'dumps' ? 'deviation.group.dumps' : `deviation.group.${c}`;
}
