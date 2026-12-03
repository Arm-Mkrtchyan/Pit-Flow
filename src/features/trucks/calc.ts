import type {
  Excavator,
  ExcavatorUnit,
  FleetTruck,
  TruckPlan,
  TruckSettings,
  TruckType,
} from '../../types/domain';
import { MONTHS, workPriority } from './defaults';

/*
 * Truck productivity (pure). For truck type k on flow f in month m:
 *   ρL = ρ / swell                                loose density (ρ in-situ, setting), t/m³
 *   Q  = payload                                  load per trip, t (body = payload ÷ ρL)
 *   n_e = ⌈Q / (bucket_e · fill · ρL)⌉            bucket passes with excavator e
 *   L  = mean over e of n_e · cycle_e / 60      loading time, min; e = the machines placed at the
 *        flow's loading place that month (in service, of a model allowed for k), counted once per
 *        machine; when no machine is placed there, every allowed model once
 *   C  = L + 2 · d / v · 60 + spotLoad + spotDump + dump   cycle, min
 *   P  = Q · 60 / C                               t per calendar hour
 * One truck in a month: P · hoursPerDay · days · КТГ · КИО (КТГ first, then КИО).
 */

export const daysInMonth = (year: number, month: number): number =>
  new Date(year, month + 1, 0).getDate();

export interface CycleBreakdown {
  /** Load per trip, t. */
  loadT: number;
  /** Mean number of bucket passes. */
  passes: number;
  loadMin: number;
  travelMin: number;
  fixedMin: number;
  cycleMin: number;
  /** t per calendar hour, before КТГ and КИО. */
  tph: number;
}

/** Excavators of a type that can actually load it (allowed, with a cycle time and a bucket). */
export function usableExcavators(type: TruckType, excavators: readonly Excavator[]): Excavator[] {
  const allowed = new Set(type.excavatorIds);
  return excavators.filter(
    (e) => allowed.has(e.id) && e.bucketM3 > 0 && (type.cycleSec[e.id] ?? 0) > 0,
  );
}

/**
 * Truck cycle on a haul of `distanceKm`. `placed` = model ids of the machines loading the flow
 * (one per machine, repeats allowed); omitted = the average over every allowed model.
 */
export function cycle(
  type: TruckType,
  excavators: readonly Excavator[],
  settings: TruckSettings,
  distanceKm: number,
  placed?: readonly string[],
): CycleBreakdown | null {
  const allowed = usableExcavators(type, excavators);
  const byId = new Map(allowed.map((e) => [e.id, e]));
  const usable = placed
    ? placed.flatMap((id) => {
        const e = byId.get(id);
        return e ? [e] : [];
      })
    : allowed;
  const density = settings.densityInSitu;
  if (usable.length === 0 || type.payloadT <= 0 || type.speedKmh <= 0 || density <= 0) return null;
  const loose = density / Math.max(settings.swellFactor, 1e-6);
  // The body holds the payload loose (its volume is derived from it), so a trip carries the payload.
  const loadT = type.payloadT;
  let passesSum = 0;
  let loadSum = 0;
  for (const e of usable) {
    const n = Math.max(1, Math.ceil(loadT / (e.bucketM3 * settings.fillFactor * loose) - 1e-9));
    passesSum += n;
    loadSum += (n * (type.cycleSec[e.id] ?? 0)) / 60;
  }
  const loadMin = loadSum / usable.length;
  const travelMin = ((2 * Math.max(distanceKm, 0)) / type.speedKmh) * 60;
  const fixedMin = type.spotLoadMin + type.spotDumpMin + type.dumpMin;
  const cycleMin = loadMin + travelMin + fixedMin;
  if (cycleMin <= 0) return null;
  return {
    loadT,
    passes: passesSum / usable.length,
    loadMin,
    travelMin,
    fixedMin,
    cycleMin,
    tph: (loadT * 60) / cycleMin,
  };
}

/**
 * Tonnes per calendar hour of one machine of an excavator model, before its КТГ and КИО: one truck
 * every (loading time + spotting at loading), i.e. payload · 60 ÷ (n · cycle / 60 + spotLoad),
 * averaged over the truck types it may load. Null when it loads no type.
 */
export function excavatorRate(
  model: Excavator,
  types: readonly TruckType[],
  excavators: readonly Excavator[],
  settings: TruckSettings,
): number | null {
  const rates = types.flatMap((k) => {
    if (k.uses.length + k.backupUses.length === 0) return [];
    const c = cycle(k, excavators, settings, 0, [model.id]);
    const minutes = c ? c.loadMin + k.spotLoadMin : 0;
    return c && minutes > 0 ? [(c.loadT * 60) / minutes] : [];
  });
  return rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
}

/** In-service trucks of a type in a month (КТГ > 0) and their mean КТГ·КИО. */
export interface Readiness {
  available: number;
  /** Mean of КТГ·КИО over the in-service trucks; 0 when none. */
  factor: number;
  ktg: number;
  kio: number;
}

export function readiness(fleet: readonly FleetTruck[], typeId: string, month: number): Readiness {
  let n = 0;
  let sum = 0;
  let ktg = 0;
  let kio = 0;
  for (const tr of fleet) {
    if (tr.typeId !== typeId) continue;
    const a = tr.ktg[month] ?? 0;
    const b = tr.kio[month] ?? 0;
    if (a <= 0) continue;
    n++;
    sum += a * b;
    ktg += a;
    kio += b;
  }
  return n > 0
    ? { available: n, factor: sum / n, ktg: ktg / n, kio: kio / n }
    : { available: 0, factor: 0, ktg: 0, kio: 0 };
}

/**
 * Model ids of the machines loading at `place` in `month`: placed there and in service (КТГ > 0),
 * one entry per machine. Undefined when no machine is placed there at all (then the loading time
 * is the average over the allowed models); an empty list when the machines there are all out of
 * service (nothing can be loaded).
 */
export function placedModels(
  units: readonly ExcavatorUnit[],
  place: string,
  month: number,
): string[] | undefined {
  const here = units.filter((u) => u.place[month] === place);
  if (here.length === 0) return undefined;
  return here.flatMap((u) => (u.modelId !== null && (u.ktg[month] ?? 0) > 0 ? [u.modelId] : []));
}

/** Everything the LP needs for one month, plus the numbers shown next to the result. */
export interface MonthInput {
  month: number;
  days: number;
  flows: Array<{ id: string; tonnes: number }>;
  types: Array<{ id: string; available: number }>;
  /** Monthly tonnes one truck of the type moves on the flow (with КТГ·КИО). */
  capacity: Record<string, Record<string, number>>;
  /** Same, for a truck of the type at its usual readiness, to size a shortage. */
  sizingCapacity: Record<string, Record<string, number>>;
  /** Types for which a flow is backup work (used only when main types are not enough). */
  backup: Record<string, string[]>;
  /** Spread the load over the fleet instead of using the fewest trucks. */
  proportional: boolean;
}

export interface CalcInput {
  plan: TruckPlan;
  fleet: readonly FleetTruck[];
  types: readonly TruckType[];
  excavators: readonly Excavator[];
  excavatorUnits: readonly ExcavatorUnit[];
  settings: TruckSettings;
}

/** Mean readiness factor of a type over the months it has trucks in service; null without any. */
function typicalFactor(fleet: readonly FleetTruck[], typeId: string): number | null {
  const f = Array.from({ length: MONTHS }, (_, m) => readiness(fleet, typeId, m).factor).filter(
    (v) => v > 0,
  );
  return f.length > 0 ? f.reduce((a, b) => a + b, 0) / f.length : null;
}

export function buildMonthInputs(input: CalcInput): MonthInput[] {
  const { plan, fleet, types, excavators, excavatorUnits, settings } = input;
  const flows = plan.flows.filter((f) => f.included);
  const typical = new Map(types.map((k) => [k.id, typicalFactor(fleet, k.id)]));
  return Array.from({ length: MONTHS }, (_, m) => {
    const days = daysInMonth(plan.year, m);
    const hours = settings.hoursPerDay * days;
    const ready = new Map(types.map((k) => [k.id, readiness(fleet, k.id, m)]));
    const capacity: MonthInput['capacity'] = {};
    const sizingCapacity: MonthInput['sizingCapacity'] = {};
    const backup: MonthInput['backup'] = {};
    const monthFlows: MonthInput['flows'] = [];
    for (const f of flows) {
      const tonnes = f.tonnes[m] ?? 0;
      if (tonnes <= 0) continue;
      monthFlows.push({ id: f.id, tonnes });
      const cap: Record<string, number> = {};
      const sizing: Record<string, number> = {};
      capacity[f.id] = cap;
      sizingCapacity[f.id] = sizing;
      // Base capacity (before КТГ·КИО) of every allowed type that can load and haul the flow.
      const base = new Map<string, number>();
      const backupTypes = new Set<string>();
      const placed = placedModels(excavatorUnits, f.place, m);
      for (const k of types) {
        const priority = workPriority(k, f.category);
        if (priority === null) continue;
        const c = cycle(k, excavators, settings, f.distanceKm[m] ?? 0, placed);
        if (!c) continue;
        base.set(k.id, c.tph * hours);
        if (priority === 'backup') backupTypes.add(k.id);
      }
      backup[f.id] = [...backupTypes];
      for (const [id, b] of base) {
        const r = ready.get(id);
        if (r && r.factor > 0) cap[id] = b * r.factor;
      }
      // A shortage is sized in trucks of a main type the fleet has, at its usual readiness; else a
      // backup type the fleet has; only when no allowed type has any truck, in trucks of any
      // allowed type at full readiness.
      const owned = [...base].filter(([id]) => typical.get(id) !== null);
      const ownedMain = owned.filter(([id]) => !backupTypes.has(id));
      const sizeBy = ownedMain.length > 0 ? ownedMain : owned.length > 0 ? owned : [...base];
      for (const [id, b] of sizeBy) {
        const r = ready.get(id);
        sizing[id] = b * (r && r.factor > 0 ? r.factor : (typical.get(id) ?? 1));
      }
    }
    return {
      month: m,
      days,
      flows: monthFlows,
      types: types.map((k) => ({ id: k.id, available: ready.get(k.id)?.available ?? 0 })),
      capacity,
      sizingCapacity,
      backup,
      proportional: settings.spreadLoad,
    };
  });
}
