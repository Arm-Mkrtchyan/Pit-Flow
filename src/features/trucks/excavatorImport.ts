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
 * there, else it is left without a model.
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
    return { ...u, modelId: name !== undefined ? (byName.get(key(name)) ?? null) : null };
  });
}
