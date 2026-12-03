import fileUrl from '../../../fixtures/Excavator_Placement_2027.pptx?url';
import { BUILTIN_PLACEMENT_NAME } from './defaults';
import { parsePlacementPptx, type ParsedPlacement } from './parsePlacement';

export { BUILTIN_PLACEMENT_NAME };

/** Load and parse the built-in placement plan. */
export async function loadBuiltinPlacement(): Promise<ParsedPlacement> {
  const res = await fetch(fileUrl);
  if (!res.ok) throw new Error(`${BUILTIN_PLACEMENT_NAME}: HTTP ${res.status}`);
  return parsePlacementPptx(await res.arrayBuffer());
}
