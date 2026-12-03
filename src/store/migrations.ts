import type { Block, DrillAssignment, DrillModel, DrillUnit } from '../types/domain';
import { defaultDrilling, defaultModels, defaultRigs } from '../features/drilling/defaults';
import { fromLegacyBlocks } from '../features/drilling/drillSource';
import { matchModel } from '../features/drilling/rigList';
import {
  BUILTIN_PLACEMENT_NAME,
  defaultTrucks,
  defaultTypeRules,
  placeOf,
  unitsFromQuantities,
} from '../features/trucks/defaults';
import type { Excavator } from '../types/domain';

/**
 * Persisted-state migrations. Bump PERSIST_VERSION whenever the persisted shape changes and
 * add a step `from → from + 1`. Steps run in order from the stored version to the current one.
 */
export const PERSIST_VERSION = 24;

type Step = (state: Record<string, unknown>) => Record<string, unknown>;

const STEPS: Record<number, Step> = {
  // v1 → v2: settings.aimExactTarget added (default off = aim anywhere inside the band).
  1: (s) => ({ ...s, settings: { ...(s.settings as object), aimExactTarget: false } }),
  // v2 → v3: UI language added. Existing users keep English, which they were using.
  2: (s) => ({ ...s, language: 'en' }),
  // v3 → v4: optional fields only (block site/siteKey, recalculated grades and actuals on
  // user inputs, history kind/beforeInputs). Existing data is valid as is.
  3: (s) => s,
  // v4 → v5: drilling planning (rigs, rig rows per block, settings). Blocks may carry optional
  // mining dates; existing blocks are valid without them.
  4: (s) => ({ ...s, drilling: defaultDrilling() }),
  // v5 → v6: the drilling page gets its own block list. Start it as a copy of the current
  // (until now shared) blocks, so rig rows set up on the drilling page keep their blocks.
  5: (s) => ({
    ...s,
    drilling: { ...(s.drilling as object), blocks: Array.isArray(s.blocks) ? s.blocks : [] },
  }),
  // v6 → v7: the drilling list holds locations from the production schedule instead of block
  // rows. Group the old rows by location (same keys, so rig rows stay attached).
  6: (s) => {
    const d = s.drilling as Record<string, unknown>;
    // Persisted v6 drilling blocks were validated as Block rows when they were stored.
    const old = Array.isArray(d.blocks) ? (d.blocks as Block[]) : [];
    return { ...s, drilling: { ...d, blocks: fromLegacyBlocks(old) } };
  },
  // v7 → v8: installation duration added (default 60 min). Load time default is
  // now 5 min; a value still at the old default 15 becomes 5, a value set by the user is kept.
  7: (s) => {
    const d = s.drilling as Record<string, unknown>;
    const settings = d.settings as Record<string, unknown>;
    const load = settings.loadMinutesPerHole === 15 ? 5 : settings.loadMinutesPerHole;
    return {
      ...s,
      drilling: { ...d, settings: { ...settings, loadMinutesPerHole: load, installMinutes: 60 } },
    };
  },
  // v8 → v9: the approved equipment list is the default. An empty list gets it; a list the user
  // uploaded is kept.
  8: (s) => {
    const d = s.drilling as Record<string, unknown>;
    const rigs = Array.isArray(d.rigs) && d.rigs.length > 0 ? d.rigs : defaultModels();
    return { ...s, drilling: { ...d, rigs } };
  },
  // v9 → v10: productivity per model and the working rig list are separate. The old list was
  // productivity data, so it becomes the models; the rigs are the default working list. Table
  // rows that pointed at a model are cleared (their rig is now chosen from the working list).
  9: (s) => {
    const d = s.drilling as Record<string, unknown>;
    // Persisted v9 rigs were validated with the model shape when they were stored.
    const models = Array.isArray(d.rigs) ? (d.rigs as DrillModel[]) : defaultModels();
    const rigs = defaultRigs(models);
    const ids = new Set(rigs.map((r) => r.id));
    const assignments = Object.fromEntries(
      Object.entries((d.assignments ?? {}) as Record<string, DrillAssignment[]>).map(
        ([k, rows]) => [
          k,
          rows.map((r) => (r.rigId !== null && !ids.has(r.rigId) ? { ...r, rigId: null } : r)),
        ],
      ),
    );
    return { ...s, drilling: { ...d, models, rigs, assignments } };
  },
  // v10 → v11: D65 uses the DM-60/L8 productivity. Rigs without a model are matched again by
  // name; a model the user chose is kept.
  10: (s) => {
    const d = s.drilling as Record<string, unknown>;
    // Persisted v10 models and rigs were validated when they were stored.
    const models = (d.models ?? []) as DrillModel[];
    const rigs = ((d.rigs ?? []) as DrillUnit[]).map((r) =>
      r.modelId === null ? { ...r, modelId: matchModel(r.name, models) } : r,
    );
    return { ...s, drilling: { ...d, rigs } };
  },
  // v11 → v12: optional daily productivity limit per block (userInputs[id].dailyMax). Existing
  // data is valid as is (no limit).
  11: (s) => s,
  // v12 → v13: block continuity (settings.minDailyTonnes, default 1000 t) and optional per-date
  // exceptions on user inputs (dayOverrides).
  12: (s) => ({ ...s, settings: { ...(s.settings as object), minDailyTonnes: 1000 } }),
  // v13 → v14: default daily limit per block (settings.maxDailyPerBlock, default 26 000 t); 0 = no limit.
  13: (s) => ({ ...s, settings: { ...(s.settings as object), maxDailyPerBlock: 26000 } }),
  // v14 → v15: UI preferences — colour theme (follow the system) and side-panel state.
  14: (s) => ({
    ...s,
    themePref: 'system',
    layout: { leftCollapsed: false, rightCollapsed: false },
  }),
  // v15 → v16: haul truck calculation (year plan flows, fleet with КТГ/КИО, truck types).
  15: (s) => ({ ...s, trucks: defaultTrucks() }),
  // v16 → v17: in-situ density setting (2.65 t/m³) replaces the plan densities; the truck body
  // volume is derived from payload, density and swell instead of stored. A swell factor still at
  // the old default 1.4 becomes 1.3; a value set by the user is kept.
  16: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    const settings = tr.settings as Record<string, unknown>;
    const plan = tr.plan as Record<string, unknown> | null;
    const types = (tr.types ?? []) as Array<Record<string, unknown>>;
    const strip = (o: Record<string, unknown>, keys: string[]) =>
      Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
    return {
      ...s,
      trucks: {
        ...tr,
        plan: plan ? strip(plan, ['densityOre', 'densityOverburden']) : null,
        types: types.map((k) => strip(k, ['bodyM3'])),
        settings: {
          ...settings,
          swellFactor: settings.swellFactor === 1.4 ? 1.3 : settings.swellFactor,
          densityInSitu: 2.65,
        },
      },
    };
  },
  // v17 → v18: ore is hauled only by trucks up to 100 t by default (they haul only ore); larger
  // trucks do the other work. Work and excavators of every truck type are reset to these rules.
  17: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    // Persisted v17 excavators were validated when they were stored.
    const excavators = (tr.excavators ?? []) as Excavator[];
    const types = (tr.types ?? []) as Array<Record<string, unknown>>;
    return {
      ...s,
      trucks: {
        ...tr,
        types: types.map((k) => ({
          ...k,
          ...defaultTypeRules(typeof k.payloadT === 'number' ? k.payloadT : 0, excavators),
        })),
      },
    };
  },
  // v18 → v19: backup work per truck type (used only when the main types are not enough); none yet.
  18: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    const types = (tr.types ?? []) as Array<Record<string, unknown>>;
    return { ...s, trucks: { ...tr, types: types.map((k) => ({ ...k, backupUses: [] })) } };
  },
  // v19 → v20: choice of how flows are split between truck types; default stays "fewest trucks".
  19: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    return {
      ...s,
      trucks: { ...tr, settings: { ...(tr.settings as object), spreadLoad: false } },
    };
  },
  // v20 → v21: excavator machines placed by loading place. Every flow gets its loading place from
  // its name; the model quantity becomes that many machines (not placed, КТГ = КИО = 1) and is no
  // longer stored on the model.
  20: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    const plan = tr.plan as { flows?: Array<Record<string, unknown>> } | null;
    // Persisted v20 excavators were validated (with their quantity) when they were stored.
    const models = (tr.excavators ?? []) as Array<Excavator & { quantity?: number }>;
    const excavators: Excavator[] = models.map(({ id, name, bucketM3 }) => ({
      id,
      name,
      bucketM3,
    }));
    return {
      ...s,
      trucks: {
        ...tr,
        plan: plan
          ? {
              ...plan,
              flows: (plan.flows ?? []).map((f) => ({
                ...f,
                place: placeOf(typeof f.name === 'string' ? f.name : ''),
              })),
            }
          : null,
        excavators,
        excavatorUnits: unitsFromQuantities(
          excavators,
          (e) => models.find((m) => m.id === e.id)?.quantity ?? 0,
        ),
      },
    };
  },
  // v21 → v22: excavator placement plan. None yet: the built-in plan is loaded on the next visit of
  // the page and places the machines.
  21: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    return {
      ...s,
      trucks: {
        ...tr,
        placementPlan: null,
        sources: { ...(tr.sources as object), placement: null },
      },
    };
  },
  // v22 → v23: the placement plan also keeps where each loading place is on the map. The built-in
  // plan is read again (on the next visit of the page); an uploaded plan stays, without positions.
  22: (s) => {
    const tr = s.trucks as Record<string, unknown>;
    const sources = tr.sources as { placement?: string | null };
    return sources.placement === BUILTIN_PLACEMENT_NAME
      ? { ...s, trucks: { ...tr, placementPlan: null, sources: { ...sources, placement: null } } }
      : s;
  },
  // v23 → v24: the placement plan can be edited on the page (optional `edited` flag); nothing to
  // change in stored data.
  23: (s) => s,
};

export function migrate(persisted: unknown, fromVersion: number): unknown {
  if (typeof persisted !== 'object' || persisted === null) return persisted;
  let state = persisted as Record<string, unknown>;
  for (let v = fromVersion; v < PERSIST_VERSION; v++) {
    const step = STEPS[v];
    if (!step) throw new Error(`No migration from persisted version ${v} to ${v + 1}`);
    state = step(state);
  }
  return state;
}
