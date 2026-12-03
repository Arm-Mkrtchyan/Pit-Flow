import type {
  Excavator,
  ExcavatorUnit,
  MonthValues,
  TruckSettings,
  TruckType,
  TrucksState,
  TruckUse,
} from '../../types/domain';

export const MONTHS = 12;

export const DEFAULT_TRUCK_SETTINGS: TruckSettings = {
  fillFactor: 0.9,
  swellFactor: 1.3,
  densityInSitu: 2.65,
  hoursPerDay: 24,
  spreadLoad: false,
};

/** Name shown for the built-in placement plan (fixtures/Excavator_Placement_2027.pptx). */
export const BUILTIN_PLACEMENT_NAME =
  'План распределения погрузочной техники по участкам на 2027 год.pptx';

export const defaultTrucks = (): TrucksState => ({
  plan: null,
  fleet: [],
  types: [],
  excavators: [],
  excavatorUnits: [],
  placementPlan: null,
  settings: { ...DEFAULT_TRUCK_SETTINGS },
  sources: { plan: null, fleet: null, productivity: null, placement: null },
});

export const zeros = (): MonthValues => Array.from({ length: MONTHS }, () => 0);

/** Stable id from a display name: "Cat 777" → "cat-777". */
export const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/^-|-$/g, '') || 'item';

/** An id not yet in `taken`, based on `base`. */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Payload up to which a truck type hauls ore by default, t: the 92 t and 100 t trucks. */
export const SMALL_TRUCK_MAX_T = 100;
/** Payload up to which ore is the only main work by default, t: the 92 t trucks. */
const ORE_ONLY_MAX_T = 92;
/** Excavators too large for small trucks by default. */
const LARGE_EXCAVATOR = /6040|pc\s*-?\s*4000/i;

/**
 * Default work and excavators of a type, by payload (as set up by the planners):
 * - up to 92 t: main work ore; backup overburden, old dumps and road works;
 * - up to 100 t: main work ore and overburden; backup old dumps and road works;
 * - larger: main work overburden, old dumps and road works; no backup (no ore).
 * Trucks up to 100 t are loaded by every excavator except Cat 6040 and PC4000; larger trucks by
 * every excavator.
 */
export function defaultTypeRules(
  payloadT: number,
  excavators: readonly Excavator[],
): Pick<TruckType, 'uses' | 'backupUses' | 'excavatorIds'> {
  const small = payloadT <= SMALL_TRUCK_MAX_T;
  const rules: Pick<TruckType, 'uses' | 'backupUses'> =
    payloadT <= ORE_ONLY_MAX_T
      ? { uses: ['ore'], backupUses: ['overburden', 'oldDumps', 'roads'] }
      : small
        ? { uses: ['ore', 'overburden'], backupUses: ['oldDumps', 'roads'] }
        : { uses: ['overburden', 'oldDumps', 'roads'], backupUses: [] };
  const excavatorIds = excavators
    .filter((e) => !small || !LARGE_EXCAVATOR.test(e.name))
    .map((e) => e.id);
  return { ...rules, excavatorIds };
}

/**
 * Body volume of a truck, m³: the volume its payload takes up loose,
 * payload ÷ (in-situ density ÷ swell factor).
 */
export const bodyVolumeM3 = (payloadT: number, settings: TruckSettings): number =>
  settings.densityInSitu > 0 ? (payloadT * settings.swellFactor) / settings.densityInSitu : 0;

/** Settings with every missing or invalid value replaced by its default. */
export function validSettings(settings: Partial<TruckSettings> | undefined): TruckSettings {
  type NumberKey = Exclude<keyof TruckSettings, 'spreadLoad'>;
  const pick = (key: NumberKey, max = Infinity) => {
    const v = settings?.[key];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max
      ? v
      : DEFAULT_TRUCK_SETTINGS[key];
  };
  return {
    fillFactor: pick('fillFactor'),
    swellFactor: pick('swellFactor'),
    densityInSitu: pick('densityInSitu'),
    hoursPerDay: pick('hoursPerDay', 24),
    spreadLoad: settings?.spreadLoad === true,
  };
}

/** Priority of a work for a type: main, backup, or not allowed (null). */
export function workPriority(type: TruckType, use: TruckUse): 'main' | 'backup' | null {
  if (type.uses.includes(use)) return 'main';
  if (type.backupUses.includes(use)) return 'backup';
  return null;
}

/** Default readiness of an excavator until its КТГ and КИО are known. */
export const DEFAULT_EXCAVATOR_COEF = 1;

/** A new excavator machine of a model: not placed, КТГ and КИО at the default. */
export function newExcavatorUnit(
  model: Pick<Excavator, 'id' | 'name'> | null,
  name: string,
  taken: ReadonlySet<string>,
): ExcavatorUnit {
  return {
    id: uniqueId(slug(name), taken),
    modelId: model?.id ?? null,
    name,
    place: Array.from({ length: MONTHS }, () => null),
    ktg: Array.from({ length: MONTHS }, () => DEFAULT_EXCAVATOR_COEF),
    kio: Array.from({ length: MONTHS }, () => DEFAULT_EXCAVATOR_COEF),
  };
}

/** Machines for model quantities: "Cat 993 №1" … "Cat 993 №6". */
export function unitsFromQuantities(
  models: readonly Excavator[],
  quantity: (model: Excavator) => number,
): ExcavatorUnit[] {
  const taken = new Set<string>();
  const units: ExcavatorUnit[] = [];
  for (const e of models) {
    const n = Math.max(0, Math.round(quantity(e)));
    for (let i = 1; i <= n; i++) {
      const u = newExcavatorUnit(e, `${e.name} №${i}`, taken);
      taken.add(u.id);
      units.push(u);
    }
  }
  return units;
}

/**
 * Loading place of a plan flow from its name: «из Южного участка» → «Южный участок», «Из склада
 * LG на ККД» → «Склад LG», «Перевозка временного отвала (SB)» → «Отвал SB». A name that names no
 * known place is its own place; the planner can change it.
 */
export function placeOf(name: string): string {
  const n = name.toLowerCase();
  if (/северо-?\s*запад/.test(n)) return 'Северо-западный отвал';
  if (/южн/.test(n)) return 'Южный участок';
  if (/северн/.test(n)) return 'Северный участок';
  if (/западн/.test(n)) return 'Западный участок';
  if (/спитакджур/.test(n)) return 'Отвал Спитакджур';
  if (/\bsb\b/.test(n)) return 'Отвал SB';
  const depot = /^склад\s+([a-zа-яё0-9]+)/i.exec(name.trim());
  if (depot?.[1]) return `Склад ${depot[1]}`;
  const store = /из\s+склада\s+([a-zа-яё0-9]+)/i.exec(name);
  if (store?.[1] && store[1].toLowerCase() !== 'на') return `Склад ${store[1]}`;
  return name.trim();
}

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
