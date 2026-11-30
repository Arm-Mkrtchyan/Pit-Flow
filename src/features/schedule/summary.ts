import type { IsoDate, RowDescriptor, RowKey } from '../../types/domain';
import type { DayResult } from './diagnostics';

/** Totals over the range: tonnes are summed, grades are ore-tonnage-weighted averages. */
export interface RangeSummary {
  ore: number;
  waste: number;
  /** Weighted achieved value per row (tonnes summed for tonnage rows); null when no ore. */
  rows: Record<RowKey, number | null>;
  /** Weighted info values (Cu-eq, As, Pb) over ore. */
  info: Record<string, number | null>;
  /** Days in band (targets) / within the limit (limits) out of days with a result. */
  compliance: Record<RowKey, { met: number; of: number }>;
}

export function summarize(
  results: ReadonlyMap<IsoDate, DayResult>,
  descriptors: readonly RowDescriptor[],
  infoKeys: readonly string[],
): RangeSummary {
  let ore = 0;
  let waste = 0;
  const sums = new Map<string, { v: number; w: number }>();
  const add = (key: string, value: number | null, weight: number) => {
    if (value === null || !Number.isFinite(value) || weight <= 0) return;
    const acc = sums.get(key) ?? { v: 0, w: 0 };
    acc.v += value * weight;
    acc.w += weight;
    sums.set(key, acc);
  };
  const compliance = {} as RangeSummary['compliance'];
  for (const d of descriptors) compliance[d.key] = { met: 0, of: 0 };
  const tonnage = {} as Record<RowKey, number>;
  for (const d of descriptors) tonnage[d.key] = 0;

  for (const day of results.values()) {
    ore += day.oreTonnes;
    waste += day.wasteTonnes;
    for (const d of descriptors) {
      const r = day.rows[d.key];
      if (d.basis === 'tonnage') tonnage[d.key] += r.value ?? 0;
      else add(d.key, r.value, d.pool === 'ore' ? day.oreTonnes : day.wasteTonnes);
      if (r.status !== 'na') {
        compliance[d.key].of += 1;
        if (r.status === 'ok' || r.status === 'warn') compliance[d.key].met += 1;
      }
    }
    for (const k of infoKeys) add(k, day.info[k] ?? null, day.oreTonnes);
  }
  const avg = (key: string) => {
    const acc = sums.get(key);
    return acc && acc.w > 0 ? acc.v / acc.w : null;
  };
  const rows = {} as RangeSummary['rows'];
  for (const d of descriptors) rows[d.key] = d.basis === 'tonnage' ? tonnage[d.key] : avg(d.key);
  const info: Record<string, number | null> = {};
  for (const k of infoKeys) info[k] = avg(k);
  return { ore, waste, rows, info, compliance };
}
