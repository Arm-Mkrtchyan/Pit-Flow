import { LpBuilder, primalOf, type HighsLike } from '../solver';
import type { MonthInput } from './calc';

/*
 * Fleet LP for one month (solved in a Web Worker). Variables x[k,f] ≥ 0 = trucks of type k on
 * flow f, s[f] ≥ 0 = share of flow f not covered (0…1).
 *   Σ_k (Cap[k,f] / W[f]) · x[k,f] + s[f] ≥ 1          every flow f
 *   Σ_f x[k,f] ≤ N[k]                                   every type k (trucks in service)
 *   min Σ (1 + B·backup[k,f]) · x[k,f] + M · Σ s[f] · W[f] / Cap*[f]   (Cap* = best allowed type)
 * backup[k,f] = 1 when flow f is backup work for type k. B (100) makes a backup truck far dearer
 * than a main one, so backup work is used only when the main types cannot cover a flow; M (1000)
 * makes a shortage dearer still, so spare trucks of a backup type are used before a shortage.
 *
 * Proportional mode (load spread over the fleet): the cost 1 per truck is replaced by a convex
 * cost of each type's utilisation U[k] = Σ_f x[k,f] / N[k], split into segments of 5 %:
 *   Σ_f x[k,f] = N[k] · Σ_s y[k,s],  0 ≤ y[k,s] ≤ 0.05
 *   cost Σ_s (1 + 4·s) · N[k] · y[k,s]
 * Each further 5 % of a type's fleet costs more than the last, so work goes to the type that is
 * least busy and all types end up at about the same utilisation. The highest slope (77) stays
 * below B and M, so backup work and shortages keep their meaning.
 */

const SHORTAGE_WEIGHT = 1000;
const BACKUP_WEIGHT = 100;
const SEGMENT = 0.05;
const SEGMENTS = Math.round(1 / SEGMENT);
const slope = (segment: number) => 1 + 4 * segment;

export interface MonthSolution {
  month: number;
  /** Trucks (fractional) per flow and type. */
  trucks: Record<string, Record<string, number>>;
  /** Tonnes not covered per flow. */
  shortage: Record<string, number>;
  status: string;
}

export function solveMonth(highs: HighsLike, input: MonthInput): MonthSolution {
  const lp = new LpBuilder();
  const x = (k: number, f: number) => `x_${k}_${f}`;
  const s = (f: number) => `s_${f}`;
  const byType = new Map<number, string[]>();

  input.flows.forEach((flow, fi) => {
    const caps = input.capacity[flow.id] ?? {};
    const backup = new Set(input.backup[flow.id] ?? []);
    const sizing = Object.values(input.sizingCapacity[flow.id] ?? {});
    const finite = sizing.filter((v) => Number.isFinite(v) && v > 0);
    const best = finite.length > 0 ? Math.max(...finite) : 0;
    const terms: Array<readonly [number, string]> = [];
    input.types.forEach((type, ki) => {
      const cap = caps[type.id] ?? 0;
      if (!Number.isFinite(cap) || cap <= 0 || type.available <= 0) return;
      const v = x(ki, fi);
      terms.push([cap / flow.tonnes, v]);
      const base = input.proportional ? 0 : 1;
      lp.addObjective(v, base + (backup.has(type.id) ? BACKUP_WEIGHT : 0));
      byType.set(ki, [...(byType.get(ki) ?? []), v]);
    });
    // Without any type the flow is fully short; the price only needs to be positive.
    lp.addObjective(s(fi), SHORTAGE_WEIGHT * (best > 0 ? flow.tonnes / best : 1));
    lp.addUpperBound(s(fi), 1);
    lp.addConstraint([...terms, [1, s(fi)]], '>=', 1, 'flow');
  });
  for (const [ki, vars] of byType) {
    const n = input.types[ki]?.available ?? 0;
    const load = vars.map((v) => [1, v] as const);
    if (!input.proportional) {
      lp.addConstraint(load, '<=', n, 'fleet');
      continue;
    }
    // Utilisation segments; together they cap the load at the fleet size.
    const segments = Array.from({ length: SEGMENTS }, (_, si) => `u_${ki}_${si}`);
    segments.forEach((u, si) => {
      lp.addUpperBound(u, SEGMENT);
      lp.addObjective(u, slope(si) * n);
    });
    lp.addConstraint([...load, ...segments.map((u) => [-n, u] as const)], '=', 0, 'fleet');
  }

  const trucks: MonthSolution['trucks'] = {};
  const shortage: MonthSolution['shortage'] = {};
  if (input.flows.length === 0) return { month: input.month, trucks, shortage, status: 'Empty' };

  const res = highs.solve(lp.toString());
  input.flows.forEach((flow, fi) => {
    const row: Record<string, number> = {};
    input.types.forEach((type, ki) => {
      const v = primalOf(res.Columns[x(ki, fi)]) ?? 0;
      if (v > 1e-7) row[type.id] = v;
    });
    trucks[flow.id] = row;
    const short =
      (primalOf(res.Columns[s(fi)]) ?? (res.Status === 'Optimal' ? 0 : 1)) * flow.tonnes;
    if (short > 1e-3 * flow.tonnes) shortage[flow.id] = short;
  });
  return { month: input.month, trucks, shortage, status: res.Status };
}
