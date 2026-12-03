import type { StateCreator } from 'zustand';
import type {
  Excavator,
  FleetTruck,
  HaulFlow,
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
  slug,
  uniqueId,
  zeros,
} from '../../features/trucks/defaults';
import { matchFleet } from '../../features/trucks/matchType';
import type { RootState } from '../types';

export interface TrucksSlice {
  trucks: TrucksState;
  importTruckPlan: (plan: TruckPlan, fileName: string) => void;
  importFleet: (fleet: FleetTruck[], fileName: string) => void;
  importProductivity: (types: TruckType[], excavators: Excavator[], fileName: string) => void;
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
  updateFlow: (id: string, patch: Partial<Omit<HaulFlow, 'id'>>) => void;
  setFlowValue: (id: string, field: 'tonnes' | 'distanceKm', month: number, value: number) => void;
  setTruckSettings: (patch: Partial<TruckSettings>) => void;
  resetTrucks: () => void;
}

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
    importProductivity: (types, excavators, fileName) =>
      update((s) => ({
        ...s,
        types,
        excavators,
        // New type ids: match every truck again.
        fleet: matchFleet(
          s.fleet.map((tr) => ({ ...tr, typeId: null })),
          types,
        ),
        sources: { ...s.sources, productivity: fileName },
      })),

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
        return { ...s, excavators: [...s.excavators, { id, name: id, bucketM3: 10, quantity: 1 }] };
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
      })),
    updateExcavator: (id, patch) =>
      update((s) => ({ ...s, excavators: mapById(s.excavators, id, (e) => ({ ...e, ...patch })) })),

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
