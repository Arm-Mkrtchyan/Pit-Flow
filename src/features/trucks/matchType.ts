import type { Excavator, FleetTruck, TruckType } from '../../types/domain';

/*
 * Match a truck of the fleet list to a truck type by brand and model number, e.g.
 * «САТ 777» / 777G → Cat 777, «БелАЗ 7513D» / 7513D → Belaz 7513D, 7513 → Belaz 75131,
 * «KOMATSU 785» / HD785 → Komatsu HD785, «LGMG RTH100» → RTH 100.
 */

const BRANDS: Array<[string, RegExp]> = [
  ['cat', /(^|[^a-zа-я])[cс][aа][tт]([^a-zа-я]|$)|caterpillar/i],
  ['komatsu', /komatsu|комацу/i],
  ['belaz', /belaz|белаз/i],
  ['lgmg', /rth|lgmg/i],
];

interface Features {
  brands: Set<string>;
  number: string;
  prefix: string;
  suffix: string;
}

function features(text: string): Features {
  const s = text.toLowerCase();
  const brands = new Set(BRANDS.filter(([, re]) => re.test(s)).map(([b]) => b));
  let best: RegExpExecArray | null = null;
  for (const m of s.matchAll(/([a-z]*)(\d+)([a-z]*)/g)) {
    if (!best || (m[2] ?? '').length > (best[2] ?? '').length) best = m as RegExpExecArray;
  }
  return {
    brands,
    number: best?.[2] ?? '',
    prefix: best?.[1] ?? '',
    suffix: best?.[3] ?? '',
  };
}

function score(truck: Features, type: Features): number {
  if (!truck.number || !type.number) return 0;
  let s = 0;
  if (truck.number === type.number) s += 10;
  else if (type.number.startsWith(truck.number) || truck.number.startsWith(type.number)) s += 6;
  else return 0;
  if (type.suffix) s += truck.suffix === type.suffix ? 3 : -5;
  if (type.prefix && truck.prefix === type.prefix) s += 3;
  for (const b of truck.brands) if (type.brands.has(b)) s += 5;
  for (const b of type.brands) if (truck.brands.size > 0 && !truck.brands.has(b)) s -= 5;
  return s;
}

/** Best matching type id for a truck, or null when nothing fits. */
export function matchType(
  truck: Pick<FleetTruck, 'group' | 'model'>,
  types: readonly TruckType[],
): string | null {
  const f = features(truck.model);
  const brands = features(truck.group).brands;
  const tf: Features = { ...f, brands: new Set([...f.brands, ...brands]) };
  let best: { id: string; s: number } | null = null;
  for (const type of types) {
    const s = score(tf, features(type.name));
    if (s >= 6 && (!best || s > best.s)) best = { id: type.id, s };
  }
  return best?.id ?? null;
}

/** Match every truck without a valid type; trucks with a valid type keep it. */
export function matchFleet(
  fleet: readonly FleetTruck[],
  types: readonly TruckType[],
): FleetTruck[] {
  const ids = new Set(types.map((t) => t.id));
  return fleet.map((tr) =>
    tr.typeId !== null && ids.has(tr.typeId) ? tr : { ...tr, typeId: matchType(tr, types) },
  );
}

/** ЭКГ (electric rope shovel) is written in Cyrillic in the КТГ file and as «EKG» in the model list. */
const EKG = /экг|ekg/i;

/**
 * Best matching excavator model for a row of the excavator КТГ sheet, e.g. «САТ 993» / 993 →
 * Cat 993, CAT6040 → Cat 6040, PC1250 → PC1250, «ЭКГ 8И» → EKG; null for anything else (drill
 * rigs, a loader without a model).
 */
export function matchExcavator(
  row: { group: string; model: string },
  models: readonly Excavator[],
): string | null {
  const label = `${row.group} ${row.model}`;
  if (EKG.test(label)) return models.find((e) => EKG.test(e.name))?.id ?? null;
  const f = features(row.model);
  const tf: Features = { ...f, brands: new Set([...f.brands, ...features(row.group).brands]) };
  if (!tf.number) {
    const g = features(row.group);
    Object.assign(tf, { number: g.number, prefix: g.prefix, suffix: g.suffix });
  }
  let best: { id: string; s: number } | null = null;
  for (const e of models) {
    // Exact model number only: a prefix match would take DM60 (a drill rig) for Cat 6040.
    const ef = features(e.name);
    if (EKG.test(e.name) || ef.number !== tf.number) continue;
    const s = score(tf, ef);
    if (s >= 6 && (!best || s > best.s)) best = { id: e.id, s };
  }
  return best?.id ?? null;
}
