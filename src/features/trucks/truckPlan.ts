import type { FleetTruck, HaulFlow, TruckType } from '../../types/domain';
import { LpBuilder, primalOf, type HighsLike } from '../solver';
import { cycle, daysInMonth, placedModels, type CalcInput, type CycleBreakdown } from './calc';
import { MONTHS, workPriority } from './defaults';

/*
 * Work plan of every dump truck: the excavator (and so the site) it works with each month, and
 * the flows (destinations) it hauls there. Pure; solved in a Web Worker, month after month, so a
 * month knows where every truck worked before.
 *
 * Loaders e of month m: the excavator machines placed at a site and in service (КТГ·КИО > 0); a
 * site with flows but no machine placed gets one "unplaced" loader (loading time = average of the
 * allowed models, no capacity limit). Trucks in service (КТГ·КИО > 0) are grouped by type and
 * КТГ·КИО (steps of 0.025); group g has N[g] trucks and r[g] = readiness of its least ready truck,
 * so whichever trucks of the group are given out can haul what the model planned. L[g,e] and
 * L[g,p] = trucks of g that last worked with loader e / at site p.
 *
 * For a group g, loader e and flow f loaded at e's site that g's type may haul with e's model:
 *   cap[g,e,f] = Q · 60 / C(k, e, d_f) · H · r[g]        t a truck moves in the month
 *   τ[g,e,f]   = (loading + spotting at loading) / Q     excavator minutes per tonne
 * Variables: n[g,e] ∈ ℤ≥0 trucks of g with e; q[g,e,f] ≥ 0 truck-months of g on f with e;
 * s[f] ∈ [0,1] uncovered share of f; o[e] ≥ 0 overload of e (share of its time);
 * k[g,e], h[g,p] ≥ 0 trucks of g that stay with their loader / at their site.
 *   Σ_e n[g,e] ≤ N[g]                                    trucks of the group
 *   Σ_f q[g,e,f] ≤ n[g,e]                                a truck's month is split over e's flows
 *   Σ_{g,e} cap[g,e,f] · q[g,e,f] / W[f] + s[f] ≥ 1      every flow
 *   Σ_{g,f} cap[g,e,f] · τ[g,e,f] · q[g,e,f] / A[e] − o[e] ≤ 1   A[e] = 60 · H · КТГ · КИО, min
 *   k[g,e] ≤ n[g,e], k[g,e] ≤ L[g,e];   h[g,p] ≤ Σ_{e at p} n[g,e], h[g,p] ≤ L[g,p]
 *   min Σ n[g,e] − κ_e · Σ k[g,e] − κ_p · Σ h[g,p] + Σ (ε + B·backup[g,f]) · q[g,e,f]
 *       + V · Σ o[e] + M · Σ s[f] · W[f] / cap*[f]
 * κ_e = 0.06, κ_p = 0.04: a truck moves only when that saves a truck, and then rather to another
 * excavator of its site; B = 100 (backup work only when the main types cannot cover it); V = 200
 * (an overloaded excavator is reported, its site's other machines take the load first); M = 1000
 * (a shortage is the last resort); cap* = best capacity on f; ε = 0.01 keeps trucks off work no
 * flow needs.
 *
 * Trucks of a group are then given out: to each loader first those that last worked with it, then
 * those that last worked at its site, then the rest, most ready first. The tonnes planned on the
 * loader's flows fill its trucks one after the other, each truck at its own readiness; trucks
 * left over are the reserve.
 */

const SHORTAGE_WEIGHT = 1000;
const OVERLOAD_WEIGHT = 200;
const BACKUP_WEIGHT = 100;
const STAY_LOADER = 0.06;
const STAY_PLACE = 0.04;
const WORK_COST = 0.01;
const FACTOR_STEP = 0.025;
/*
 * Whole trucks per excavator make a weak LP bound: good plans are found within a second, proving
 * them optimal takes far longer for little gain (a 30 s solve saved 0.4 % of truck-months over 1 s
 * on 150 trucks and 20 excavators), so each month stops after 2 s or within 1 % of the bound.
 */
const TIME_LIMIT_SEC = 2;
const MIP_GAP = 0.01;

export type TruckMonthStatus = 'work' | 'reserve' | 'down' | 'noType';

/** Part of a truck's month on one flow. */
export interface TruckFlowShare {
  flowId: string;
  /** Share of the truck's working time, 0…1. */
  share: number;
  tonnes: number;
  cycleMin: number;
}

/** One truck in one month. */
export interface TruckMonth {
  status: TruckMonthStatus;
  /** Excavator machine; null on a site with no machine placed (or when not working). */
  loaderId: string | null;
  /** Site (loading place); null when not working. */
  place: string | null;
  flows: TruckFlowShare[];
  /** Share of its working time the truck is busy, 0…1. */
  utilisation: number;
  tonnes: number;
  /** Works with another loader than in the last month it worked. */
  moved: boolean;
}

/** One loader in one month. */
export interface LoaderMonth {
  month: number;
  /** Excavator machine; null = the site's "unplaced" loader. */
  loaderId: string | null;
  place: string;
  trucks: number;
  tonnes: number;
  /** Share of the machine's time it loads; null for the unplaced loader. */
  load: number | null;
}

export interface PlanShortage {
  month: number;
  flowId: string;
  tonnes: number;
}

export interface TruckPlanResult {
  /** Fleet truck id → 12 months. */
  trucks: Record<string, TruckMonth[]>;
  loaders: LoaderMonth[];
  shortages: PlanShortage[];
  /** Solver status per month ('Optimal', 'Time limit reached', 'Empty', or an error). */
  monthStatus: string[];
}

interface Loader {
  key: string;
  unitId: string | null;
  place: string;
  /** Model ids loading here; undefined = average over the allowed models. */
  models: string[] | undefined;
  /** Working minutes in the month; null = no limit. */
  minutes: number | null;
}

/** Where a truck worked last. */
interface Last {
  key: string;
  place: string;
}

interface Slot {
  truck: FleetTruck;
  factor: number;
  last: Last | undefined;
}

interface Group {
  type: TruckType;
  /** Most ready first. */
  trucks: Slot[];
  /** Readiness (КТГ·КИО) the model counts for each truck of the group: the lowest. */
  factor: number;
  /** Trucks that last worked with a loader (key) / at a site. */
  lastLoader: Map<string, number>;
  lastPlace: Map<string, number>;
}

interface Option {
  flow: HaulFlow;
  c: CycleBreakdown;
  /** t per truck-month at the group's readiness. */
  cap: number;
  /** Excavator minutes per tonne. */
  tau: number;
  backup: boolean;
}

interface Pair {
  g: number;
  e: number;
  options: Option[];
}

const idle = (status: TruckMonthStatus): TruckMonth => ({
  status,
  loaderId: null,
  place: null,
  flows: [],
  utilisation: 0,
  tonnes: 0,
  moved: false,
});

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

function loadersOf(input: CalcInput, flows: readonly HaulFlow[], m: number, hours: number) {
  const loaders: Loader[] = [];
  for (const u of input.excavatorUnits) {
    const place = u.place[m];
    const factor = (u.ktg[m] ?? 0) * (u.kio[m] ?? 0);
    if (place === null || place === undefined || u.modelId === null || factor <= 0) continue;
    loaders.push({
      key: u.id,
      unitId: u.id,
      place,
      models: [u.modelId],
      minutes: 60 * hours * factor,
    });
  }
  for (const place of new Set(flows.map((f) => f.place))) {
    if (placedModels(input.excavatorUnits, place, m) !== undefined) continue;
    loaders.push({ key: `@${place}`, unitId: null, place, models: undefined, minutes: null });
  }
  return loaders;
}

/** Trucks in service grouped by type and readiness; the others get their month's status here. */
function groupsOf(
  input: CalcInput,
  m: number,
  last: ReadonlyMap<string, Last>,
  out: Map<string, TruckMonth[]>,
): Group[] {
  const types = new Map(input.types.map((k) => [k.id, k]));
  const groups = new Map<string, Group>();
  for (const truck of input.fleet) {
    const row = out.get(truck.id);
    if (!row) continue;
    const type = truck.typeId !== null ? types.get(truck.typeId) : undefined;
    if (!type) {
      row[m] = idle('noType');
      continue;
    }
    const factor = (truck.ktg[m] ?? 0) * (truck.kio[m] ?? 0);
    if (factor <= 0) {
      row[m] = idle('down');
      continue;
    }
    row[m] = idle('reserve');
    const key = `${type.id}|${Math.floor(factor / FACTOR_STEP)}`;
    const g = groups.get(key) ?? {
      type,
      trucks: [],
      factor,
      lastLoader: new Map<string, number>(),
      lastPlace: new Map<string, number>(),
    };
    const prev = last.get(truck.id);
    g.trucks.push({ truck, factor, last: prev });
    g.factor = Math.min(g.factor, factor);
    if (prev) {
      bump(g.lastLoader, prev.key);
      bump(g.lastPlace, prev.place);
    }
    groups.set(key, g);
  }
  const list = [...groups.values()];
  for (const g of list) g.trucks.sort((a, b) => b.factor - a.factor);
  return list;
}

function solveMonth(
  highs: HighsLike,
  input: CalcInput,
  m: number,
  last: Map<string, Last>,
  out: Map<string, TruckMonth[]>,
  result: TruckPlanResult,
): string {
  const hours = input.settings.hoursPerDay * daysInMonth(input.plan.year, m);
  const flows = input.plan.flows.filter((f) => f.included && (f.tonnes[m] ?? 0) > 0);
  const loaders = loadersOf(input, flows, m, hours);
  const groups = groupsOf(input, m, last, out);
  if (flows.length === 0) return 'Empty';

  const flowsAt = new Map<string, HaulFlow[]>();
  for (const f of flows) flowsAt.set(f.place, [...(flowsAt.get(f.place) ?? []), f]);
  const flowIndex = new Map(flows.map((f, i) => [f.id, i]));
  const placeIndex = new Map([...flowsAt.keys()].map((p, i) => [p, i]));

  const pairs: Pair[] = [];
  groups.forEach((g, gi) => {
    loaders.forEach((e, ei) => {
      const options: Option[] = [];
      for (const flow of flowsAt.get(e.place) ?? []) {
        const priority = workPriority(g.type, flow.category);
        if (priority === null) continue;
        const c = cycle(
          g.type,
          input.excavators,
          input.settings,
          flow.distanceKm[m] ?? 0,
          e.models,
        );
        if (!c) continue;
        options.push({
          flow,
          c,
          cap: c.tph * hours * g.factor,
          tau: (c.loadMin + g.type.spotLoadMin) / c.loadT,
          backup: priority === 'backup',
        });
      }
      if (options.length > 0) pairs.push({ g: gi, e: ei, options });
    });
  });

  const lp = new LpBuilder();
  const n = (p: Pair) => `n_${p.g}_${p.e}`;
  const q = (p: Pair, o: Option) => `q_${p.g}_${p.e}_${flowIndex.get(o.flow.id) ?? 0}`;
  const s = (fi: number) => `s_${fi}`;
  const o = (ei: number) => `o_${ei}`;

  const cover = flows.map(() => [] as Array<readonly [number, string]>);
  const best = flows.map(() => 0);
  const loaderTime = loaders.map(() => [] as Array<readonly [number, string]>);
  const groupTrucks = groups.map(() => [] as Array<readonly [number, string]>);
  /** n variables of a group at a site (for h[g,p]). */
  const atPlace = new Map<string, Array<readonly [number, string]>>();

  for (const p of pairs) {
    const g = groups[p.g];
    const e = loaders[p.e];
    if (!g || !e) continue;
    const nv = n(p);
    lp.addInteger(nv);
    lp.addObjective(nv, 1);
    groupTrucks[p.g]?.push([1, nv]);
    const pk = `${p.g}_${placeIndex.get(e.place) ?? 0}`;
    atPlace.set(pk, [...(atPlace.get(pk) ?? []), [1, nv]]);
    const stayed = g.lastLoader.get(e.key) ?? 0;
    if (stayed > 0) {
      const kv = `k_${p.g}_${p.e}`;
      lp.addUpperBound(kv, stayed);
      lp.addObjective(kv, -STAY_LOADER);
      lp.addConstraint(
        [
          [1, kv],
          [-1, nv],
        ],
        '<=',
        0,
        'stay',
      );
    }
    const split: Array<readonly [number, string]> = [[-1, nv]];
    for (const opt of p.options) {
      const fi = flowIndex.get(opt.flow.id) ?? 0;
      const W = opt.flow.tonnes[m] ?? 0;
      const qv = q(p, opt);
      lp.addObjective(qv, WORK_COST + (opt.backup ? BACKUP_WEIGHT : 0));
      split.push([1, qv]);
      cover[fi]?.push([opt.cap / W, qv]);
      best[fi] = Math.max(best[fi] ?? 0, opt.cap);
      if (e.minutes !== null) loaderTime[p.e]?.push([(opt.cap * opt.tau) / e.minutes, qv]);
    }
    lp.addConstraint(split, '<=', 0, 'split');
  }
  groups.forEach((g, gi) => {
    lp.addConstraint(groupTrucks[gi] ?? [], '<=', g.trucks.length, 'grp');
    for (const [place, count] of g.lastPlace) {
      const pi = placeIndex.get(place);
      const terms = pi === undefined ? undefined : atPlace.get(`${gi}_${pi}`);
      if (!terms) continue;
      const hv = `h_${gi}_${pi ?? 0}`;
      lp.addUpperBound(hv, count);
      lp.addObjective(hv, -STAY_PLACE);
      lp.addConstraint([[1, hv], ...terms.map(([c, v]) => [-c, v] as const)], '<=', 0, 'site');
    }
  });
  flows.forEach((f, fi) => {
    const W = f.tonnes[m] ?? 0;
    const b = best[fi] ?? 0;
    lp.addUpperBound(s(fi), 1);
    lp.addObjective(s(fi), SHORTAGE_WEIGHT * (b > 0 ? W / b : 1));
    lp.addConstraint([...(cover[fi] ?? []), [1, s(fi)]], '>=', 1, 'flow');
  });
  loaders.forEach((_, ei) => {
    const terms = loaderTime[ei] ?? [];
    if (terms.length === 0) return;
    lp.addObjective(o(ei), OVERLOAD_WEIGHT);
    lp.addConstraint([...terms, [-1, o(ei)]], '<=', 1, 'exc');
  });

  const res = highs.solve(lp.toString(), {
    time_limit: TIME_LIMIT_SEC,
    mip_rel_gap: MIP_GAP,
    output_flag: false,
  });
  const val = (name: string) => primalOf(res.Columns[name]);
  const solved =
    res.Status === 'Optimal' ||
    (res.Status === 'Time limit reached' && primalOf(Object.values(res.Columns)[0]) !== undefined);
  if (!solved) {
    for (const f of flows) {
      result.shortages.push({ month: m, flowId: f.id, tonnes: f.tonnes[m] ?? 0 });
    }
    return res.Status;
  }

  flows.forEach((f, fi) => {
    const W = f.tonnes[m] ?? 0;
    const short = Math.max(0, val(s(fi)) ?? 0) * W;
    if (short > 1e-3 * W) result.shortages.push({ month: m, flowId: f.id, tonnes: short });
  });

  // Give out the trucks: same loader first, then same site, then the most ready.
  const counts = pairs.map((p) => Math.max(0, Math.round(val(n(p)) ?? 0)));
  const given = pairs.map(() => [] as Slot[]);
  const taken = new Set<string>();
  const passes: Array<(slot: Slot, e: Loader) => boolean> = [
    (slot, e) => slot.last?.key === e.key,
    (slot, e) => slot.last?.place === e.place,
    () => true,
  ];
  for (const pass of passes) {
    pairs.forEach((p, pi) => {
      const g = groups[p.g];
      const e = loaders[p.e];
      const list = given[pi];
      if (!g || !e || !list) return;
      for (const slot of g.trucks) {
        if (list.length >= (counts[pi] ?? 0)) break;
        if (taken.has(slot.truck.id) || !pass(slot, e)) continue;
        taken.add(slot.truck.id);
        list.push(slot);
      }
    });
  }

  const loaderSum = loaders.map(() => ({ trucks: 0, tonnes: 0, minutes: 0 }));
  pairs.forEach((p, pi) => {
    const e = loaders[p.e];
    const sum = loaderSum[p.e];
    const slots = (given[pi] ?? []).sort((a, b) => b.factor - a.factor);
    if (!e || !sum || slots.length === 0) return;
    // Tonnes the model planned on each flow; each truck takes them at its own readiness.
    const used = p.options.map((opt) => Math.max(0, val(q(p, opt)) ?? 0));
    const total = used.reduce((a, v) => a + v, 0);
    const scale = total > slots.length ? slots.length / total : 1;
    const left = p.options
      .map((opt, i) => ({ opt, tonnes: (used[i] ?? 0) * scale * opt.cap }))
      .filter((x) => x.tonnes > 1e-6 * x.opt.cap);
    for (const slot of slots) {
      const shares: TruckFlowShare[] = [];
      let free = 1;
      for (const x of left) {
        if (free <= 1e-6) break;
        const full = x.opt.c.tph * hours * slot.factor;
        const tonnes = Math.min(x.tonnes, free * full);
        if (tonnes <= 1e-6 * full) continue;
        const share = tonnes / full;
        x.tonnes -= tonnes;
        free -= share;
        shares.push({ flowId: x.opt.flow.id, share, tonnes, cycleMin: x.opt.c.cycleMin });
        sum.minutes += tonnes * x.opt.tau;
      }
      const tonnes = shares.reduce((a, x) => a + x.tonnes, 0);
      const row = out.get(slot.truck.id);
      if (row) {
        row[m] = {
          status: 'work',
          loaderId: e.unitId,
          place: e.place,
          flows: shares,
          utilisation: Math.max(0, 1 - free),
          tonnes,
          moved: slot.last !== undefined && slot.last.key !== e.key,
        };
      }
      last.set(slot.truck.id, { key: e.key, place: e.place });
      sum.trucks++;
      sum.tonnes += tonnes;
    }
  });
  loaders.forEach((e, ei) => {
    const sum = loaderSum[ei];
    if (!sum) return;
    if (sum.trucks === 0 && !flowsAt.has(e.place)) return;
    result.loaders.push({
      month: m,
      loaderId: e.unitId,
      place: e.place,
      trucks: sum.trucks,
      tonnes: sum.tonnes,
      load: e.minutes !== null && e.minutes > 0 ? sum.minutes / e.minutes : null,
    });
  });
  return res.Status;
}

/** The work plan of every truck for the 12 months of the year plan. */
export function solveTruckPlan(highs: HighsLike, input: CalcInput): TruckPlanResult {
  const out = new Map(
    input.fleet.map((tr) => [tr.id, Array.from({ length: MONTHS }, () => idle('reserve'))]),
  );
  const result: TruckPlanResult = { trucks: {}, loaders: [], shortages: [], monthStatus: [] };
  const last = new Map<string, Last>();
  for (let m = 0; m < MONTHS; m++) {
    result.monthStatus.push(solveMonth(highs, input, m, last, out, result));
  }
  result.trucks = Object.fromEntries(out);
  return result;
}
