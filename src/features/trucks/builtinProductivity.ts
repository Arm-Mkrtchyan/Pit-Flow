import fileUrl from '../../../fixtures/Truck_Productivity_Metrics.xlsx?url';
import { parseProductivityWorkbook, type ParsedProductivity } from './parseProductivity';

/** Name of the productivity file shipped with the app (fixtures/Truck_Productivity_Metrics.xlsx). */
export const BUILTIN_PRODUCTIVITY_NAME = 'Truck_Productivity_Metrics.xlsx';

/** Load and parse the built-in productivity workbook. */
export async function loadBuiltinProductivity(): Promise<ParsedProductivity> {
  const res = await fetch(fileUrl);
  if (!res.ok) throw new Error(`${BUILTIN_PRODUCTIVITY_NAME}: HTTP ${res.status}`);
  return parseProductivityWorkbook(await res.arrayBuffer());
}
