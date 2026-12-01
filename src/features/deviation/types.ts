import type { IsoDate } from '../../types/domain';

/** Destination groups of the deviation table. */
export type DeviationCategory = 'crusher' | 'osp' | 'overburden';
export const DEVIATION_CATEGORIES: readonly DeviationCategory[] = ['crusher', 'osp', 'overburden'];

/** Separate tables (tabs / Excel sheets): ore (to the crusher and the OSP stockpiles), overburden. */
/** `dumps`: haulage of old dumps — blocks named WD… («Перевозка старых отвалов»). */
export type DeviationSection = 'ore' | 'overburden' | 'dumps';
export const DEVIATION_SECTIONS: readonly DeviationSection[] = ['ore', 'overburden', 'dumps'];
export const SECTION_CATEGORIES: Record<DeviationSection, readonly DeviationCategory[]> = {
  ore: ['crusher', 'osp'],
  overburden: ['overburden'],
  dumps: ['overburden'],
};

/** Work order (Наряд), weekly plan (План) and actual (Факт), tonnes. */
export interface Triple {
  order: number;
  plan: number;
  fact: number;
}

export interface DeviationRow {
  key: string;
  kind: 'block' | 'subtotal' | 'total';
  /** Table the row belongs to; only that section's categories are shown. */
  section: DeviationSection;
  /** Null on the grand total. */
  date: IsoDate | null;
  /** Block name in the actual file's style ("SS1890-48", "OSP8"); empty on total rows. */
  block: string;
  values: Record<DeviationCategory, Triple>;
  /** False when the date has no actual data yet: Факт and Вып. are shown empty. */
  hasFact: boolean;
  /**
   * References for Вып. when they differ from `values` (grand total: only the order and plan of
   * dates that already have actual data, so future days don't count as a shortfall).
   */
  execRef?: Record<DeviationCategory, Triple>;
}

/** Deviation rows of each section's table. */
export type DeviationTables = Record<DeviationSection, DeviationRow[]>;

/** One block-date tonnage from the weekly plan file. */
export interface PlanEntry {
  date: IsoDate;
  /** Matching key, e.g. "ss1890-48" or "osp8". */
  key: string;
  /** Name as written in the plan file. */
  name: string;
  category: DeviationCategory;
  tonnes: number;
}

export interface ParsedPlan {
  /** Plan period: the date columns of the plan sheets, ascending. */
  dates: IsoDate[];
  entries: PlanEntry[];
}
