import type { TruckUse } from '../../types/domain';
import {
  buildMonthInputs,
  cycle,
  daysInMonth,
  excavatorRate,
  placedModels,
  readiness,
  usableExcavators,
  type CalcInput,
} from './calc';
import { MONTHS } from './defaults';
import type { MonthSolution } from './fleetModel';

/** One type in one month. */
export interface TypeMonth {
  /** Trucks needed (fractional). */
  required: number;
  /** Trucks in service (КТГ > 0). */
  available: number;
  /** Mean КТГ and КИО of the trucks in service. */
  ktg: number;
  kio: number;
}

/** Trucks of one type on one flow in one month. */
export interface FlowAssignment {
  flowId: string;
  typeId: string;
  month: number;
  trucks: number;
  tonnes: number;
  tph: number;
  cycleMin: number;
  /** The flow is backup work for this type. */
  backup: boolean;
}

export interface FlowShortage {
  flowId: string;
  month: number;
  tonnes: number;
  /** Best allowed type to cover it; null when no type is allowed on the flow. */
  typeId: string | null;
  /** Extra trucks of that type (rounded up); null without a type. */
  extraTrucks: number | null;
}

/** Excavators at one loading place in one month. */
export interface PlaceMonth {
  /** Tonnes of the included flows loaded here. */
  tonnes: number;
  /** Machines placed here and in service (КТГ > 0). */
  placed: number;
  /** Monthly capacity of those machines, t (with КТГ·КИО). */
  capacity: number;
  /**
   * Machines needed: tonnes ÷ capacity of one machine (of those here, else of all in service);
   * null when it cannot be sized (no machine in service anywhere).
   */
  required: number | null;
}

export interface TruckCalcResult {
  /** typeId → 12 months. */
  byType: Record<string, TypeMonth[]>;
  assignments: FlowAssignment[];
  shortages: FlowShortage[];
  /** Loading place → 12 months; places of included flows and places with machines. */
  byPlace: Record<string, PlaceMonth[]>;
  /** Included flows with tonnes but no machine placed at their place, with the months. */
  unplaced: Array<{ flowId: string; months: number[] }>;
}

/** Join the LP solutions with the productivity numbers shown on the page. */
export function assembleResult(
  input: CalcInput,
  solutions: readonly MonthSolution[],
): TruckCalcResult {
  const { plan, fleet, types, excavators, excavatorUnits, settings } = input;
  const months = buildMonthInputs(input);
  const flows = new Map(plan.flows.map((f) => [f.id, f]));
  const byType: TruckCalcResult['byType'] = {};
  for (const k of types) {
    byType[k.id] = Array.from({ length: MONTHS }, (_, m) => {
      const r = readiness(fleet, k.id, m);
      return { required: 0, available: r.available, ktg: r.ktg, kio: r.kio };
    });
  }
  const assignments: FlowAssignment[] = [];
  const shortages: FlowShortage[] = [];
  const typeById = new Map(types.map((k) => [k.id, k]));

  for (const sol of solutions) {
    const m = sol.month;
    for (const [flowId, row] of Object.entries(sol.trucks)) {
      const flow = flows.get(flowId);
      if (!flow) continue;
      for (const [typeId, trucks] of Object.entries(row)) {
        const k = typeById.get(typeId);
        const cell = byType[typeId]?.[m];
        if (!k || !cell) continue;
        cell.required += trucks;
        const c = cycle(
          k,
          excavators,
          settings,
          flow.distanceKm[m] ?? 0,
          placedModels(excavatorUnits, flow.place, m),
        );
        const cap = months[m]?.capacity[flowId]?.[typeId] ?? 0;
        assignments.push({
          flowId,
          typeId,
          month: m,
          trucks,
          tonnes: Math.min(trucks * cap, flow.tonnes[m] ?? 0),
          tph: c?.tph ?? 0,
          cycleMin: c?.cycleMin ?? 0,
          backup: k.backupUses.includes(flow.category) && !k.uses.includes(flow.category),
        });
      }
    }
    for (const [flowId, tonnes] of Object.entries(sol.shortage)) {
      const sizing = months[m]?.sizingCapacity[flowId] ?? {};
      let best: [string, number] | null = null;
      for (const [typeId, cap] of Object.entries(sizing)) {
        if (cap > 0 && (!best || cap > best[1])) best = [typeId, cap];
      }
      shortages.push({
        flowId,
        month: m,
        tonnes,
        typeId: best?.[0] ?? null,
        extraTrucks: best ? Math.ceil(tonnes / best[1] - 1e-6) : null,
      });
    }
  }
  return { byType, assignments, shortages, ...excavatorCheck(input) };
}

/** Excavator capacity per loading place and month, against the tonnes loaded there. */
function excavatorCheck(input: CalcInput): Pick<TruckCalcResult, 'byPlace' | 'unplaced'> {
  const { plan, types, excavators, excavatorUnits: units, settings } = input;
  const flows = plan.flows.filter((f) => f.included);
  const rate = new Map(
    excavators.map((e) => [e.id, excavatorRate(e, types, excavators, settings) ?? 0]),
  );
  /** Monthly tonnes of one machine in month m (0 when out of service or without a model). */
  const unitCapacity = (u: (typeof units)[number], m: number) => {
    const hours = settings.hoursPerDay * daysInMonth(plan.year, m);
    const r = u.modelId !== null ? (rate.get(u.modelId) ?? 0) : 0;
    return r * hours * (u.ktg[m] ?? 0) * (u.kio[m] ?? 0);
  };
  const places = new Set<string>(flows.map((f) => f.place));
  for (const u of units) for (const p of u.place) if (p !== null) places.add(p);

  const byPlace: TruckCalcResult['byPlace'] = {};
  for (const place of places) {
    byPlace[place] = Array.from({ length: MONTHS }, (_, m) => {
      const tonnes = flows
        .filter((f) => f.place === place)
        .reduce((a, f) => a + (f.tonnes[m] ?? 0), 0);
      const caps = units
        .filter((u) => u.place[m] === place)
        .map((u) => unitCapacity(u, m))
        .filter((c) => c > 0);
      const capacity = caps.reduce((a, b) => a + b, 0);
      const everywhere = units.map((u) => unitCapacity(u, m)).filter((c) => c > 0);
      const one =
        caps.length > 0
          ? capacity / caps.length
          : everywhere.length > 0
            ? everywhere.reduce((a, b) => a + b, 0) / everywhere.length
            : 0;
      return { tonnes, placed: caps.length, capacity, required: one > 0 ? tonnes / one : null };
    });
  }
  const unplaced = flows.flatMap((f) => {
    const months = Array.from({ length: MONTHS }, (_, m) => m).filter(
      (m) => (f.tonnes[m] ?? 0) > 0 && placedModels(units, f.place, m) === undefined,
    );
    return months.length > 0 ? [{ flowId: f.id, months }] : [];
  });
  return { byPlace, unplaced };
}

/** Problems with the inputs that the page shows as warnings. */
export interface InputIssues {
  untypedTrucks: number;
  /** Included flow categories with no type allowed on them. */
  uncoveredUses: TruckUse[];
  /** Types without a usable excavator (no loading time). */
  typesWithoutExcavator: string[];
}

export function inputIssues(input: CalcInput): InputIssues {
  const { plan, fleet, types, excavators } = input;
  const typeIds = new Set(types.map((k) => k.id));
  const used = new Set(plan.flows.filter((f) => f.included).map((f) => f.category));
  return {
    untypedTrucks: fleet.filter((tr) => tr.typeId === null || !typeIds.has(tr.typeId)).length,
    uncoveredUses: [...used].filter(
      (u) => !types.some((k) => k.uses.includes(u) || k.backupUses.includes(u)),
    ),
    typesWithoutExcavator: types
      .filter((k) => usableExcavators(k, excavators).length === 0)
      .map((k) => k.name),
  };
}
