import type { TruckUse } from '../../types/domain';
import { buildMonthInputs, cycle, readiness, usableExcavators, type CalcInput } from './calc';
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

export interface TruckCalcResult {
  /** typeId → 12 months. */
  byType: Record<string, TypeMonth[]>;
  assignments: FlowAssignment[];
  shortages: FlowShortage[];
}

/** Join the LP solutions with the productivity numbers shown on the page. */
export function assembleResult(
  input: CalcInput,
  solutions: readonly MonthSolution[],
): TruckCalcResult {
  const { plan, fleet, types, excavators, settings } = input;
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
        const c = cycle(k, excavators, settings, flow.distanceKm[m] ?? 0);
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
  return { byType, assignments, shortages };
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
