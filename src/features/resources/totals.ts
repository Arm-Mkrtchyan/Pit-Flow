import { parseActualName, siteKey } from '../../shared/utils/site';
import type { ActualRow } from '../actuals';

/** Actual tonnes of one block, by destination. */
export interface BlockActual {
  /** Ore: shift tonnes, ore sent to stockpiles and oxidised ore. */
  ore: number;
  /** Overburden (Մակաբացում). */
  overburden: number;
}

/**
 * Exported tonnes per block over all actual (Փաստ) rows of the workbook, whatever the material,
 * keyed like the resource file's locations ("cn1740-24"). Rows without a block number
 * (stockpiles such as OSP8) are skipped.
 */
export function actualTotals(rows: readonly ActualRow[]): Map<string, BlockActual> {
  const out = new Map<string, BlockActual>();
  for (const r of rows) {
    const ref = parseActualName(r.name);
    if (!ref) continue;
    const key = siteKey(ref);
    const acc = out.get(key) ?? { ore: 0, overburden: 0 };
    acc.ore += r.tonnes + r.stockpileTonnes + r.oxidisedTonnes;
    acc.overburden += r.overburdenTonnes;
    out.set(key, acc);
  }
  return out;
}
