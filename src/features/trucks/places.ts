import type { ExcavatorUnit, HaulFlow } from '../../types/domain';

/** Loading places of the plan flows, in plan order, without repeats. */
export function flowPlaces(flows: readonly HaulFlow[]): string[] {
  return [...new Set(flows.map((f) => f.place).filter((p) => p !== ''))];
}

/**
 * Places a machine can be put in: the places of the flows the calculation counts first, then the
 * other flows' places, then places machines still point at that no flow has any more.
 */
export function placeChoices(
  flows: readonly HaulFlow[],
  units: readonly ExcavatorUnit[],
): { counted: string[]; other: string[]; unknown: string[] } {
  const counted = flowPlaces(flows.filter((f) => f.included));
  const all = flowPlaces(flows);
  const other = all.filter((p) => !counted.includes(p));
  const known = new Set(all);
  const unknown = [
    ...new Set(
      units.flatMap((u) => u.place).filter((p): p is string => p !== null && !known.has(p)),
    ),
  ];
  return { counted, other, unknown };
}
