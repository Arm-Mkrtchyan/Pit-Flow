import type { Excavator, ExcavatorUnit, PlacementPlan } from '../../types/domain';
import { MONTHS } from './defaults';
import { matchExcavator } from './matchType';

/** Machines the plan places but the list does not have (or not enough of them). */
export interface PlacementShortfall {
  month: number;
  /** Model as written in the plan. */
  model: string;
  place: string;
  count: number;
}

export interface PlacementResult {
  units: ExcavatorUnit[];
  shortfalls: PlacementShortfall[];
}

/**
 * Place the machines by the plan; every place set before is replaced, and exactly the planned
 * number of machines of each model works at each place (the others are not placed that month).
 * Machines in service that month (КТГ > 0) are always taken first; for each place the machine is:
 *
 * 1. one that worked at this place the month before (it stays);
 * 2. else an idle one (not placed the month before): one whose last place was this one, or not
 *    used yet, then the one whose last place is closest;
 * 3. else one released that month by another place, the closest first.
 *
 * Distances come from the places' positions on the plan's map; without them, list order decides.
 */
export function applyPlacement(
  plan: PlacementPlan,
  units: readonly ExcavatorUnit[],
  models: readonly Excavator[],
): PlacementResult {
  const places: Array<Array<string | null>> = units.map(() =>
    Array.from({ length: MONTHS }, () => null),
  );
  /** Last place each machine worked at. */
  const home: Array<string | null> = units.map(() => null);
  const shortfalls: PlacementShortfall[] = [];
  const modelIds = new Map<string, string | null>();
  const modelOf = (name: string) => {
    if (!modelIds.has(name)) modelIds.set(name, matchExcavator({ group: '', model: name }, models));
    return modelIds.get(name) ?? null;
  };
  const FAR = 1e15;
  const distance = (a: string | null, b: string): number => {
    if (a === null) return 0;
    if (a === b) return 0;
    const p = plan.positions?.[a];
    const q = plan.positions?.[b];
    return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : FAR;
  };

  for (let m = 0; m < MONTHS; m++) {
    const entries = (plan.months[m] ?? []).map((e) => ({
      ...e,
      left: e.count,
      id: modelOf(e.model),
    }));
    const prev = (i: number): string | null => (m > 0 ? (places[i]?.[m - 1] ?? null) : null);
    const inService = (u: ExcavatorUnit) => (u.ktg[m] ?? 0) > 0;
    /** Rank of a machine for a place in a pass (lower first); null = not in this pass. */
    type Pass = (u: ExcavatorUnit, i: number, place: string) => number | null;
    const passes: Pass[] = [
      (u, i, p) => (inService(u) && prev(i) === p ? 0 : null),
      (u, i, p) => {
        if (!inService(u) || prev(i) !== null) return null;
        const h = home[i] ?? null;
        return h === p ? -1 : distance(h, p);
      },
      (u, i, p) => (inService(u) ? distance(prev(i), p) : null),
      (_, i, p) => (prev(i) === p ? -1 : distance(prev(i) ?? home[i] ?? null, p)),
    ];
    for (const pass of passes) {
      for (const e of entries) {
        while (e.left > 0 && e.id !== null) {
          let pick = -1;
          let rank = Infinity;
          units.forEach((u, i) => {
            if (u.modelId !== e.id || places[i]?.[m] !== null) return;
            const r = pass(u, i, e.place);
            if (r !== null && r < rank) {
              rank = r;
              pick = i;
            }
          });
          const row = places[pick];
          if (!row) break;
          row[m] = e.place;
          e.left--;
        }
      }
    }
    for (const e of entries) {
      if (e.left > 0) shortfalls.push({ month: m, model: e.model, place: e.place, count: e.left });
    }
    units.forEach((_, i) => {
      const p = places[i]?.[m] ?? null;
      if (p !== null) home[i] = p;
    });
  }

  return {
    units: units.map((u, i) => ({ ...u, place: places[i] ?? u.place })),
    shortfalls,
  };
}

/** Number of machine placements in the plan over the year. */
export const placementCount = (plan: PlacementPlan): number =>
  plan.months.reduce((n, entries) => n + entries.reduce((k, e) => k + e.count, 0), 0);

/**
 * The plan after a machine was moved by hand in one month: one machine of its model fewer at the
 * place it left, one more at the place it went to. The model is written the way the plan already
 * writes it ("PC 1250"), else by the model's name. A machine without a model changes nothing.
 */
export function movedInPlan(
  plan: PlacementPlan,
  models: readonly Excavator[],
  modelId: string | null,
  month: number,
  from: string | null,
  to: string | null,
): PlacementPlan {
  if (modelId === null || from === to) return plan;
  const same = (name: string) => matchExcavator({ group: '', model: name }, models) === modelId;
  const name =
    plan.months.flat().find((e) => same(e.model))?.model ??
    models.find((e) => e.id === modelId)?.name;
  if (name === undefined) return plan;

  let list = [...(plan.months[month] ?? [])];
  if (from !== null) {
    const i = list.findIndex((e) => e.place === from && same(e.model));
    const e = list[i];
    if (e) {
      list =
        e.count > 1
          ? list.map((x, j) => (j === i ? { ...x, count: x.count - 1 } : x))
          : list.filter((_, j) => j !== i);
    }
  }
  if (to !== null) {
    const i = list.findIndex((e) => e.place === to && same(e.model));
    if (i >= 0) {
      list = list.map((x, j) => (j === i ? { ...x, count: x.count + 1 } : x));
    } else {
      // After the place's other machines, so the place keeps its position.
      let at = -1;
      list.forEach((e, j) => {
        if (e.place === to) at = j;
      });
      const entry = { place: to, model: name, count: 1 };
      list = at < 0 ? [...list, entry] : [...list.slice(0, at + 1), entry, ...list.slice(at + 1)];
    }
  }
  return {
    ...plan,
    months: plan.months.map((l, m) => (m === month ? list : l)),
    edited: true,
  };
}
