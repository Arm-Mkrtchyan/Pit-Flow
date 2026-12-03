import type { StateCreator } from 'zustand';
import type {
  Excavator,
  ExcavatorUnit,
  FleetTruck,
  HaulFlow,
  PlacementEntry,
  PlacementPlan,
  TruckPlan,
  TruckSettings,
  TruckType,
  TrucksState,
} from '../../types/domain';
import {
  MONTHS,
  clamp01,
  defaultTrucks,
  defaultTypeRules,
  newExcavatorUnit,
  slug,
  uniqueId,
  zeros,
} from '../../features/trucks/defaults';
import { mergeUnits } from '../../features/trucks/excavatorImport';
import { matchFleet } from '../../features/trucks/matchType';
import { applyPlacement, movedInPlan } from '../../features/trucks/placement';
import type { RootState } from '../types';

export interface TrucksSlice {
  trucks: TrucksState;
  importTruckPlan: (plan: TruckPlan, fileName: string) => void;
  importFleet: (fleet: FleetTruck[], fileName: string) => void;
  importProductivity: (
    types: TruckType[],
    excavators: Excavator[],
    units: ExcavatorUnit[],
    fileName: string,
  ) => void;
  addFleetTruck: (typeId: string | null) => void;
  duplicateFleetTruck: (id: string) => void;
  removeFleetTruck: (id: string) => void;
  updateFleetTruck: (id: string, patch: Partial<Omit<FleetTruck, 'id'>>) => void;
  /** Set КТГ or КИО of one month, or of every month when `month` is null. */
  setFleetCoef: (id: string, field: 'ktg' | 'kio', month: number | null, value: number) => void;
  addTruckType: () => void;
  removeTruckType: (id: string) => void;
  updateTruckType: (id: string, patch: Partial<Omit<TruckType, 'id'>>) => void;
  setCycleSec: (typeId: string, excavatorId: string, seconds: number) => void;
  addExcavator: () => void;
  removeExcavator: (id: string) => void;
  updateExcavator: (id: string, patch: Partial<Omit<Excavator, 'id'>>) => void;
  /** Replace the excavator machines (from the excavator КТГ sheet); placed by the plan if any. */
  importExcavatorUnits: (units: ExcavatorUnit[]) => void;
  /** Set the placement plan and place every machine by it. */
  setPlacementPlan: (plan: PlacementPlan, fileName: string) => void;
  /** Place every machine by the placement plan again (undoes changes made by hand). */
  applyPlacementPlan: () => void;
  /** Replace the machines the plan has at one place in one month, then place every machine. */
  setPlacementCell: (month: number, place: string, entries: PlacementEntry[]) => void;
  addExcavatorUnit: (modelId: string | null) => void;
  duplicateExcavatorUnit: (id: string) => void;
  removeExcavatorUnit: (id: string) => void;
  updateExcavatorUnit: (id: string, patch: Partial<Omit<ExcavatorUnit, 'id'>>) => void;
  /** Place a machine for one month, or for every month when `month` is null. */
  setUnitPlace: (id: string, month: number | null, place: string | null) => void;
  /** Set КТГ or КИО of a machine for one month, or for every month when `month` is null. */
  setUnitCoef: (id: string, field: 'ktg' | 'kio', month: number | null, value: number) => void;
  updateFlow: (id: string, patch: Partial<Omit<HaulFlow, 'id'>>) => void;
  setFlowValue: (id: string, field: 'tonnes' | 'distanceKm', month: number, value: number) => void;
  setTruckSettings: (patch: Partial<TruckSettings>) => void;
  resetTrucks: () => void;
}

/** The machines placed by the plan, when there is one. */
const placed = (s: TrucksState): TrucksState =>
  s.placementPlan
    ? {
        ...s,
        excavatorUnits: applyPlacement(s.placementPlan, s.excavatorUnits, s.excavators).units,
      }
    : s;

const setAt = (values: readonly number[], month: number | null, value: number): number[] =>
  Array.from({ length: MONTHS }, (_, m) =>
    month === null || m === month ? value : (values[m] ?? 0),
  );

export const createTrucksSlice: StateCreator<RootState, [], [], TrucksSlice> = (set) => {
  const update = (fn: (s: TrucksState) => TrucksState) => set((st) => ({ trucks: fn(st.trucks) }));
  const mapById = <T extends { id: string }>(list: T[], id: string, fn: (item: T) => T): T[] =>
    list.map((item) => (item.id === id ? fn(item) : item));

  return {
    trucks: defaultTrucks(),

    importTruckPlan: (plan, fileName) =>
      update((s) => ({ ...s, plan, sources: { ...s.sources, plan: fileName } })),
    importFleet: (fleet, fileName) =>
      update((s) => ({
        ...s,
        fleet: matchFleet(fleet, s.types),
        sources: { ...s.sources, fleet: fileName },
      })),
    importProductivity: (types, excavators, units, fileName) =>
      update((s) =>
        placed({
          ...s,
          types,
          excavators,
          // Machines already listed (e.g. from the КТГ file) stay, matched to the new models by
          // name; a model without any machine gets the quantity in the file.
          excavatorUnits: mergeUnits(s.excavatorUnits, s.excavators, excavators, units),
          // New type ids: match every truck again.
          fleet: matchFleet(
            s.fleet.map((tr) => ({ ...tr, typeId: null })),
            types,
          ),
          sources: { ...s.sources, productivity: fileName },
        }),
      ),

    addFleetTruck: (typeId) =>
      update((s) => {
        const type = s.types.find((k) => k.id === typeId);
        const id = uniqueId(`truck-${s.fleet.length + 1}`, new Set(s.fleet.map((tr) => tr.id)));
        const truck: FleetTruck = {
          id,
          typeId: type?.id ?? null,
          group: type?.name ?? '',
          model: type?.name ?? '',
          serial: '',
          garageNo: '',
          year: null,
          ktg: zeros().map(() => 0.8),
          kio: zeros().map(() => 0.87),
        };
        return { ...s, fleet: [...s.fleet, truck] };
      }),
    duplicateFleetTruck: (id) =>
      update((s) => {
        const i = s.fleet.findIndex((tr) => tr.id === id);
        const src = s.fleet[i];
        if (!src) return s;
        const copy = {
          ...src,
          id: uniqueId(`${src.id}-copy`, new Set(s.fleet.map((tr) => tr.id))),
        };
        return { ...s, fleet: [...s.fleet.slice(0, i + 1), copy, ...s.fleet.slice(i + 1)] };
      }),
    removeFleetTruck: (id) =>
      update((s) => ({ ...s, fleet: s.fleet.filter((tr) => tr.id !== id) })),
    updateFleetTruck: (id, patch) =>
      update((s) => ({ ...s, fleet: mapById(s.fleet, id, (tr) => ({ ...tr, ...patch })) })),
    setFleetCoef: (id, field, month, value) =>
      update((s) => ({
        ...s,
        fleet: mapById(s.fleet, id, (tr) => ({
          ...tr,
          [field]: setAt(tr[field], month, clamp01(value)),
        })),
      })),

    addTruckType: () =>
      update((s) => {
        const id = uniqueId('new-type', new Set(s.types.map((k) => k.id)));
        const payloadT = 130;
        const type: TruckType = {
          id,
          name: `${id}`,
          payloadT,
          spotLoadMin: 0.7,
          spotDumpMin: 0.7,
          dumpMin: 0.65,
          speedKmh: 21,
          cycleSec: {},
          ...defaultTypeRules(payloadT, s.excavators),
        };
        return { ...s, types: [...s.types, type] };
      }),
    removeTruckType: (id) =>
      update((s) => ({
        ...s,
        types: s.types.filter((k) => k.id !== id),
        fleet: s.fleet.map((tr) => (tr.typeId === id ? { ...tr, typeId: null } : tr)),
      })),
    updateTruckType: (id, patch) =>
      update((s) => ({ ...s, types: mapById(s.types, id, (k) => ({ ...k, ...patch })) })),
    setCycleSec: (typeId, excavatorId, seconds) =>
      update((s) => ({
        ...s,
        types: mapById(s.types, typeId, (k) => ({
          ...k,
          cycleSec: { ...k.cycleSec, [excavatorId]: Math.max(0, seconds) },
        })),
      })),

    addExcavator: () =>
      update((s) => {
        const id = uniqueId(slug('excavator'), new Set(s.excavators.map((e) => e.id)));
        return { ...s, excavators: [...s.excavators, { id, name: id, bucketM3: 10 }] };
      }),
    removeExcavator: (id) =>
      update((s) => ({
        ...s,
        excavators: s.excavators.filter((e) => e.id !== id),
        types: s.types.map((k) => {
          const cycleSec = Object.fromEntries(
            Object.entries(k.cycleSec).filter(([excavatorId]) => excavatorId !== id),
          );
          return { ...k, cycleSec, excavatorIds: k.excavatorIds.filter((e) => e !== id) };
        }),
        // Its machines stay (with their places), flagged as without a model.
        excavatorUnits: s.excavatorUnits.map((u) =>
          u.modelId === id ? { ...u, modelId: null } : u,
        ),
      })),
    updateExcavator: (id, patch) =>
      update((s) => ({ ...s, excavators: mapById(s.excavators, id, (e) => ({ ...e, ...patch })) })),

    importExcavatorUnits: (units) => update((s) => placed({ ...s, excavatorUnits: units })),
    setPlacementPlan: (plan, fileName) =>
      update((s) =>
        placed({ ...s, placementPlan: plan, sources: { ...s.sources, placement: fileName } }),
      ),
    applyPlacementPlan: () => update(placed),
    setPlacementCell: (month, place, entries) =>
      update((s) => {
        const plan = s.placementPlan;
        if (!plan) return s;
        const cell = entries
          .filter((e) => e.model.trim() !== '' && e.count > 0)
          .map((e) => ({ place, model: e.model.trim(), count: Math.round(e.count) }));
        const months = plan.months.map((list, m) => {
          if (m !== month) return list;
          // The place keeps its position among the month's entries.
          const at = list.findIndex((e) => e.place === place);
          const rest = list.filter((e) => e.place !== place);
          const i =
            at < 0 ? rest.length : list.slice(0, at).filter((e) => e.place !== place).length;
          return [...rest.slice(0, i), ...cell, ...rest.slice(i)];
        });
        return placed({ ...s, placementPlan: { ...plan, months, edited: true } });
      }),
    addExcavatorUnit: (modelId) =>
      update((s) => {
        const model = s.excavators.find((e) => e.id === modelId) ?? null;
        const n = s.excavatorUnits.filter((u) => u.modelId === modelId).length + 1;
        const unit = newExcavatorUnit(
          model,
          model ? `${model.name} №${n}` : `excavator-${s.excavatorUnits.length + 1}`,
          new Set(s.excavatorUnits.map((u) => u.id)),
        );
        return { ...s, excavatorUnits: [...s.excavatorUnits, unit] };
      }),
    duplicateExcavatorUnit: (id) =>
      update((s) => {
        const i = s.excavatorUnits.findIndex((u) => u.id === id);
        const src = s.excavatorUnits[i];
        if (!src) return s;
        const copy = {
          ...src,
          id: uniqueId(`${src.id}-copy`, new Set(s.excavatorUnits.map((u) => u.id))),
          name: `${src.name} (2)`,
        };
        const units = [...s.excavatorUnits.slice(0, i + 1), copy, ...s.excavatorUnits.slice(i + 1)];
        return { ...s, excavatorUnits: units };
      }),
    removeExcavatorUnit: (id) =>
      update((s) => ({ ...s, excavatorUnits: s.excavatorUnits.filter((u) => u.id !== id) })),
    updateExcavatorUnit: (id, patch) =>
      update((s) => ({
        ...s,
        excavatorUnits: mapById(s.excavatorUnits, id, (u) => ({ ...u, ...patch })),
      })),
    setUnitPlace: (id, month, place) =>
      update((s) => {
        const unit = s.excavatorUnits.find((u) => u.id === id);
        if (!unit) return s;
        // The plan follows: the machine's model moves with it in every month changed.
        let plan = s.placementPlan;
        if (plan) {
          for (let m = 0; m < MONTHS; m++) {
            if (month !== null && m !== month) continue;
            plan = movedInPlan(plan, s.excavators, unit.modelId, m, unit.place[m] ?? null, place);
          }
        }
        return {
          ...s,
          placementPlan: plan,
          excavatorUnits: mapById(s.excavatorUnits, id, (u) => ({
            ...u,
            place: Array.from({ length: MONTHS }, (_, m) =>
              month === null || m === month ? place : (u.place[m] ?? null),
            ),
          })),
        };
      }),
    setUnitCoef: (id, field, month, value) =>
      update((s) => ({
        ...s,
        excavatorUnits: mapById(s.excavatorUnits, id, (u) => ({
          ...u,
          [field]: setAt(u[field], month, clamp01(value)),
        })),
      })),

    updateFlow: (id, patch) =>
      update((s) =>
        s.plan
          ? {
              ...s,
              plan: { ...s.plan, flows: mapById(s.plan.flows, id, (f) => ({ ...f, ...patch })) },
            }
          : s,
      ),
    setFlowValue: (id, field, month, value) =>
      update((s) =>
        s.plan
          ? {
              ...s,
              plan: {
                ...s.plan,
                flows: mapById(s.plan.flows, id, (f) => ({
                  ...f,
                  [field]: setAt(f[field], month, Math.max(0, value)),
                })),
              },
            }
          : s,
      ),

    setTruckSettings: (patch) => update((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
    resetTrucks: () => update(() => defaultTrucks()),
  };
};
