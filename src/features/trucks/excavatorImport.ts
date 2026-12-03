import type { Excavator, ExcavatorUnit } from '../../types/domain';
import { MONTHS, slug, uniqueId } from './defaults';
import { matchExcavator } from './matchType';
import type { CoefRow } from './parseFleet';

export interface ImportedUnits {
  units: ExcavatorUnit[];
  /** Rows without a matching model (drill rigs, loaders), e.g. "DM45 ×2". */
  skipped: string[];
}

/**
 * Machines from the excavator КТГ sheet. Every row that matches a model becomes a machine with
 * its monthly КТГ and КИО, named by model and garage number. The places already set keep their
 * machines model by model, in order (the first Cat 993 keeps the first Cat 993's places, …).
 */
export function unitsFromSheet(
  rows: readonly CoefRow[],
  models: readonly Excavator[],
  current: readonly ExcavatorUnit[],
): ImportedUnits {
  const byModel = new Map<string, ExcavatorUnit[]>();
  for (const u of current) {
    if (u.modelId !== null) byModel.set(u.modelId, [...(byModel.get(u.modelId) ?? []), u]);
  }
  const used = new Map<string, number>();
  const taken = new Set<string>();
  const units: ExcavatorUnit[] = [];
  const skipped = new Map<string, number>();
  for (const r of rows) {
    const modelId = matchExcavator(r, models);
    const model = models.find((e) => e.id === modelId);
    if (!modelId || !model) {
      const name = r.model || r.group;
      skipped.set(name, (skipped.get(name) ?? 0) + 1);
      continue;
    }
    const i = used.get(modelId) ?? 0;
    used.set(modelId, i + 1);
    const name = r.garageNo ? `${model.name} №${r.garageNo}` : `${model.name} (${i + 1})`;
    const id = uniqueId(slug(name), taken);
    taken.add(id);
    const previous = byModel.get(modelId)?.[i];
    units.push({
      id,
      modelId,
      name,
      place: previous?.place ?? Array.from({ length: MONTHS }, () => null),
      ktg: r.ktg,
      kio: r.kio,
    });
  }
  return {
    units,
    skipped: [...skipped].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)),
  };
}

/**
 * Machines after a new model list: each keeps its model when one of the same name is still
 * there; one without a model is matched by its own name («WA1200 №1» → WA1200); else none.
 */
export function remapUnits(
  units: readonly ExcavatorUnit[],
  oldModels: readonly Excavator[],
  newModels: readonly Excavator[],
): ExcavatorUnit[] {
  const key = (n: string) => n.toLowerCase().replace(/[^a-z0-9а-яё]/gi, '');
  const byName = new Map(newModels.map((e) => [key(e.name), e.id]));
  const oldName = new Map(oldModels.map((e) => [e.id, e.name]));
  return units.map((u) => {
    const name = u.modelId !== null ? oldName.get(u.modelId) : undefined;
    const modelId = name !== undefined ? (byName.get(key(name)) ?? null) : null;
    // A machine without a model (its model was removed) is matched again by its own name.
    return {
      ...u,
      modelId: modelId ?? matchExcavator({ group: '', model: u.name }, newModels),
    };
  });
}

/**
 * Machines after loading a productivity file: the listed machines stay (matched to the new models
 * by name), and every model that has none gets the machines of its quantity in the file, e.g. a
 * newly added WA1200 with quantity 1.
 */
export function mergeUnits(
  current: readonly ExcavatorUnit[],
  oldModels: readonly Excavator[],
  newModels: readonly Excavator[],
  fromQuantities: readonly ExcavatorUnit[],
): ExcavatorUnit[] {
  const kept = remapUnits(current, oldModels, newModels);
  const covered = new Set(kept.map((u) => u.modelId));
  const taken = new Set(kept.map((u) => u.id));
  const added = fromQuantities
    .filter((u) => u.modelId !== null && !covered.has(u.modelId))
    .map((u) => {
      const id = uniqueId(u.id, taken);
      taken.add(id);
      return { ...u, id };
    });
  return [...kept, ...added];
}
