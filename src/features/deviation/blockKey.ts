import { parseLocation } from '../drilling';
import { parseActualName, siteKey } from '../../shared/utils/site';

/**
 * Block matching between the mining plans (weekly "ss1890_mf_48", "ss1890_53b_mf", "osp8";
 * monthly also "wn2235-5-wd") and the plan/actual workbook ("SS1890-48", "OSP8", "WN2235-5"):
 * all map to "ss1890-48" / "osp8" / "wn2235-5". LG stockpile ore ("Руда из склада LG" in the
 * plans, "LG1890", "LG1875-4" … in the actual workbook) is one row, "lg".
 */

/** Pure stockpile name: "osp8", "OSP 9". */
const STOCKPILE = /^osp\s*\d+$/i;
/** LG stockpile: "LG" as a word or a name prefix, not "LGW" (low-grade waste). */
const LG = /(^|[^a-zа-яё])lg(?!w)/i;
export const LG_KEY = 'lg';
export const isLg = (name: string): boolean => LG.test(name.trim());

export function planKey(name: string): string {
  if (isLg(name)) return LG_KEY;
  const s = name
    .trim()
    // "wn2235-5-wd" → "wn2235_5_wd"; "sb1860_3wd" → "sb1860_3_wd".
    .replace(/-/g, '_')
    .replace(/(\d)(wd|mf)\b/gi, '$1_$2');
  if (STOCKPILE.test(s)) return s.replace(/\s+/g, '').toLowerCase();
  const ref = parseLocation(s);
  return ref ? siteKey(ref) : s.toLowerCase();
}

export function actualKey(name: string): string {
  if (isLg(name)) return LG_KEY;
  const s = name.trim();
  if (STOCKPILE.test(s)) return s.replace(/\s+/g, '').toLowerCase();
  const ref = parseActualName(s);
  return ref ? siteKey(ref) : s.toLowerCase();
}

/** Display name in the plan/actual workbook's style: "ss1890-53b" → "SS1890-53b", "osp8" → "OSP8". */
export function displayName(key: string): string {
  return key.replace(/^[a-z]+/, (pit) => pit.toUpperCase());
}
