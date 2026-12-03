import type { I18nKey } from '../shared/i18n/t';

/** `${elevation}-${group}-${material}`, optionally suffixed `-r<row>` for duplicates. */
export type BlockId = string;
/** 'YYYY-MM-DD' */
export type IsoDate = string;

/** Immutable block data from the imported file. Units: t, m³, %, g/t, t/m³. */
export interface Block {
  id: BlockId;
  elevation: number;
  group: number;
  material: string;
  volume?: number;
  weight: number;
  cu: number;
  mo: number;
  as?: number;
  pb?: number;
  /** Cu-equivalent, %. Required: eq < settings.oreCutoffEq ⇒ waste. */
  eq: number;
  density?: number;
  /** 1-based row in the source file, for warnings. */
  sourceRow: number;
  /** Raw Участок / site name from the file (e.g. location_cn1740_mf_17), if present. */
  site?: string;
  /** Normalised site key used to match actuals, e.g. "cn1740-17". */
  siteKey?: string;
  /** Planned mining period of this block (inclusive), from the block file. */
  miningStart?: IsoDate;
  miningEnd?: IsoDate;
}

export type BlockFieldKey =
  | 'elevation'
  | 'group'
  | 'material'
  | 'volume'
  | 'weight'
  | 'cu'
  | 'mo'
  | 'as'
  | 'pb'
  | 'eq'
  | 'density'
  | 'site'
  | 'miningStart'
  | 'miningEnd';

/** User-editable per-block state. */
export interface BlockUserInput {
  /** 0 ≤ remaining ≤ weight, tonnes. */
  remaining: number;
  /** Parent blocks (AND semantics). Single-select in UI for now. */
  dependsOn: BlockId[];
  /** Productivity limit: at most this many tonnes per day from the block. Missing = no limit. */
  dailyMax?: number;
  /**
   * Planner exceptions per date (set from the schedule table): the block is not worked that
   * date (`off`), or at most `max` t that date. A switched-off date does not break continuity.
   */
  dayOverrides?: Record<IsoDate, DayOverride>;
  /** Grades of the remaining material, recalculated from actual extraction (mass balance). */
  grades?: Partial<Record<GradeField, number>>;
  /** Actual extraction applied to this block (from the actuals Excel). */
  actuals?: { before: IsoDate; tonnes: number; overrun: number };
}

/** Exception for one block on one date. */
export interface DayOverride {
  off?: boolean;
  /** Upper limit for that date, t. */
  max?: number;
}

export type GradeField = 'cu' | 'mo' | 'as' | 'pb' | 'eq';

/** Derived, never persisted. */
export type BlockClass = 'ore' | 'waste';

export type RowKind = 'target' | 'limit';
export type RowKey = 'tonnage' | 'cu' | 'mo' | 'wasteMax';
export type RowUnit = 't' | '%' | 'g/t';

export interface RowDescriptor {
  key: RowKey;
  labelKey: I18nKey;
  unit: RowUnit;
  /** target = two-sided soft band; limit = upper bound. */
  kind: RowKind;
  /** Grade rows are linearised against actual daily tonnage. */
  basis: 'tonnage' | 'grade';
  /** Which block pool the row sums over. */
  pool: BlockClass;
  /** Hard bound without slack (e.g. waste capacity). */
  hard?: boolean;
  blockField?: 'cu' | 'mo' | 'as' | 'pb' | 'eq';
  default: number;
  min: number;
  max: number;
  precision: number;
  step: number;
}

/** Per-day overrides only; a missing date falls back to the row default. */
export type DayTargets = Record<RowKey, Partial<Record<IsoDate, number>>>;

export interface RowSettings {
  /** Relative tolerance band, e.g. 0.10 = ±10 %. */
  tolerance: number;
  /** Penalty weight outside the band. */
  weightOut: number;
  /** Penalty weight for distance from the exact target. */
  weightIn: number;
}

export interface Settings {
  rows: Record<RowKey, RowSettings>;
  oreCutoffEq: number;
  wasteCostPerTonne: number;
  /** Extra penalty weight on early days (0 = none; 0.5 = day 1 counts 1.5× the last day). */
  earlyDayPreference: number;
  /**
   * Aim at the exact target (true) instead of treating the whole ±tolerance band as on target
   * (false). Colouring always uses the band.
   */
  aimExactTarget: boolean;
  releaseThreshold: number;
  /**
   * Continuity: a started block is worked every day until exhausted, taking at least this
   * many tonnes per working day (the finishing day may take less). 0 turns the rule off.
   */
  minDailyTonnes: number;
  /**
   * Default upper limit on the take from any one block per day, t/day. Combined with the block's
   * own limit and date exceptions (the lowest applies). 0 = no limit.
   */
  maxDailyPerBlock: number;
  releaseEpsilon: number;
  roundingStep: 1 | 10 | 100;
  timeLimitSec: number;
  mipRelGap: number;
  rollingHorizonAbove: number;
  amberThreshold: number;
  lastColumnMapping?: Record<string, BlockFieldKey>;
}

export interface Allocation {
  blockId: BlockId;
  cls: BlockClass;
  tonnes: number;
  endBalance: number;
}

export interface ScheduleDay {
  date: IsoDate;
  /** tonnes > 0 only, parent-before-child order. */
  allocations: Allocation[];
}

export type ScheduleStatus = 'optimal' | 'time_limit' | 'rolling_horizon' | 'error';

export interface Schedule {
  days: ScheduleDay[];
  status: ScheduleStatus;
  mipGap?: number;
  solveMs: number;
  inputHash: string;
  solvedAt: string;
}

export interface AcceptedEntry {
  id: string;
  /** 'accept' = accepted schedule; 'actuals' = actual extraction imported from Excel. */
  kind?: 'accept' | 'actuals';
  acceptedAt: string;
  range: [IsoDate, IsoDate];
  before: Record<BlockId, number>;
  taken: Record<BlockId, number>;
  /** Full user inputs before the change (actuals also change grades). */
  beforeInputs?: Record<BlockId, BlockUserInput>;
}

// ---------------------------------------------------------------------------------------------
// Drilling planning

/** One drilling block = one Участок (siteKey, e.g. "cn1740-17"), or a block ID without a site. */
export type DrillBlockKey = string;

/** Rig performance at one position (pit code, e.g. "cn"; "*" = any position). */
export interface DrillRigPosition {
  /** Blasted rock per drilled linear metre, m³/lm. */
  blastIndex: number;
  /** Drilling rate, linear metres per hour. */
  productivity: number;
}

/** Productivity of one rig model (from the productivity workbook). */
export interface DrillModel {
  id: string;
  name: string;
  /** Working hours per day; falls back to the drilling setting. */
  hoursPerDay?: number;
  byPosition: Record<string, DrillRigPosition>;
}

/** One working rig of the equipment list, e.g. "СБШ - 2", and the model it drills like. */
export interface DrillUnit {
  id: string;
  name: string;
  /** Productivity model; null when none matches (the rig then cannot be planned). */
  modelId: string | null;
}

/** A working rig joined with its model's productivity (derived, not persisted). */
export interface DrillRig {
  id: string;
  name: string;
  /** Model name; undefined when the rig has no productivity model. */
  model?: string;
  /** Working hours per day; falls back to the drilling setting. */
  hoursPerDay?: number;
  byPosition: Record<string, DrillRigPosition>;
}

/** One rig row of a drilling block (a block can have several rigs). */
export interface DrillAssignment {
  rowId: string;
  rigId: string | null;
  /** Day this rig starts drilling the block (at shift start). */
  start: IsoDate | null;
  /** Linear metres already drilled by this row, typed by the user. */
  drilledLm: number;
}

export interface DrillSettings {
  /** Minutes to charge one borehole after drilling ends. */
  loadMinutesPerHole: number;
  /** Minutes to assemble the explosive charge (blast network) after loading, before the blast. */
  installMinutes: number;
  /** Blast time of day, "HH:mm". */
  blastTime: string;
  /** Rigs start work at this time of day, "HH:mm". */
  shiftStart: string;
  /** Default working hours per day for rigs without their own value. */
  hoursPerDay: number;
}

/**
 * One blast location of the drilling page, from the production schedule file: all rows of one
 * Mining Location (every cell, material and period) summed up.
 */
export interface DrillSourceBlock {
  /** Matches the extraction site key where possible ("cn1740-24"); otherwise the lower-case name. */
  key: DrillBlockKey;
  /** Mining Location exactly as in the file, e.g. "location_cn1740_mf_24". */
  location: string;
  elevation: number;
  /** Σ Volume of the location's rows in the file, m³. */
  volume: number;
  /** Materials of the rows, in file order (MF, WD, DUMP …). */
  materials: string[];
  /** Days with scheduled mining, sorted ascending. */
  miningDays: IsoDate[];
}

export interface DrillingState {
  /** Block list of the drilling page; separate from the extraction block list. */
  blocks: DrillSourceBlock[];
  range: [IsoDate, IsoDate] | null;
  /** Productivity per rig model. */
  models: DrillModel[];
  /** Working rigs offered in the table. */
  rigs: DrillUnit[];
  assignments: Record<DrillBlockKey, DrillAssignment[]>;
  settings: DrillSettings;
}

// ---------------------------------------------------------------------------------------------
// Haul truck calculation («Расчёт самосвалов»)

/** Kind of haulage work a flow is and a truck type may do. */
export type TruckUse = 'ore' | 'overburden' | 'oldDumps' | 'roads';

export const TRUCK_USES: readonly TruckUse[] = ['ore', 'overburden', 'oldDumps', 'roads'];

/** Twelve monthly values, January first. */
export type MonthValues = number[];

/** Excavator (or loader) model that loads trucks. */
export interface Excavator {
  id: string;
  name: string;
  /** Bucket size, m³. */
  bucketM3: number;
}

/** Machines of one excavator model at one loading place, from the placement plan. */
export interface PlacementEntry {
  /** Loading place (a flow's `place`). */
  place: string;
  /** Model as written in the plan, e.g. "PC 1250"; matched to a model when applied. */
  model: string;
  count: number;
}

/** Excavator placement plan: the machines at each loading place, month by month. */
export interface PlacementPlan {
  year: number | null;
  /** 12 months; a month the file has no table for is empty. */
  months: PlacementEntry[][];
  /** Where each loading place is on the map slide (any unit); used to pick the closest machine. */
  positions?: Record<string, { x: number; y: number }>;
  /** Changed on the page after it was read from its file. */
  edited?: boolean;
}

/** One excavator machine: its model, where it works each month and its readiness. */
export interface ExcavatorUnit {
  id: string;
  /** Excavator model (bucket and cycle times); null when its model was removed. */
  modelId: string | null;
  /** Name or garage number, e.g. "Cat 993 №2". */
  name: string;
  /** Loading place (a flow's `place`) per month; null = not placed. */
  place: Array<string | null>;
  /** Technical readiness per month, 0…1. */
  ktg: MonthValues;
  /** Utilisation per month, 0…1. */
  kio: MonthValues;
}

/** Productivity parameters of one dump truck model. */
export interface TruckType {
  id: string;
  name: string;
  /** Rated payload, t. */
  payloadT: number;
  /** Spotting time at the loading point, min. */
  spotLoadMin: number;
  /** Spotting time at the dump, min. */
  spotDumpMin: number;
  /** Dumping time, min. */
  dumpMin: number;
  /** Average travel speed (loaded and empty), km/h. */
  speedKmh: number;
  /** Excavator cycle time when loading this truck, s, per excavator id. */
  cycleSec: Record<string, number>;
  /** Main work of this type: it is used for this work normally. */
  uses: TruckUse[];
  /**
   * Backup work: the type is used for it only when the types whose main work it is cannot cover
   * the volume, and only with trucks its main work does not need.
   */
  backupUses: TruckUse[];
  /** Excavators allowed to load this type. */
  excavatorIds: string[];
}

/** One dump truck of the fleet list with its monthly КТГ and КИО. */
export interface FleetTruck {
  id: string;
  /** Truck type (productivity model); null when no type matches. */
  typeId: string | null;
  /** Group header of the list, e.g. "САТ 777". */
  group: string;
  model: string;
  serial: string;
  garageNo: string;
  year: number | null;
  /** Coefficient of technical readiness per month, 0…1. */
  ktg: MonthValues;
  /** Coefficient of use per month, 0…1. */
  kio: MonthValues;
}

/** One haulage flow of the year plan («Погрузка и перевозка»). */
export interface HaulFlow {
  id: string;
  /** Section of the plan, e.g. "Руда на ККД". */
  section: string;
  name: string;
  /** Loading place, e.g. "Южный участок": excavators placed here load this flow. */
  place: string;
  category: TruckUse;
  /** Hauled by a contractor (not by own trucks). */
  contractor: boolean;
  /** Counted in the calculation. */
  included: boolean;
  /** Wet tonnes per month. */
  tonnes: MonthValues;
  /** One-way haul distance per month, km. */
  distanceKm: MonthValues;
}

export interface TruckPlan {
  year: number;
  flows: HaulFlow[];
}

export interface TruckSettings {
  /** Bucket fill factor, 0…1. */
  fillFactor: number;
  /** Swell factor (in-situ → loose volume), ≥ 1. */
  swellFactor: number;
  /** In-situ density of the rock, t/m³. */
  densityInSitu: number;
  /** Calendar hours per day of one truck before КТГ and КИО. */
  hoursPerDay: number;
  /**
   * How a flow is split between allowed types: false = fewest trucks (most ready trucks first),
   * true = load spread over the fleet so every type works at about the same utilisation.
   */
  spreadLoad: boolean;
}

export interface TrucksState {
  plan: TruckPlan | null;
  fleet: FleetTruck[];
  types: TruckType[];
  /** Excavator models. */
  excavators: Excavator[];
  /** Excavator machines. */
  excavatorUnits: ExcavatorUnit[];
  /** Where the excavator models work each month; places the machines when set or applied. */
  placementPlan: PlacementPlan | null;
  settings: TruckSettings;
  /** Names of the files the data came from (shown on the page). */
  sources: {
    plan: string | null;
    fleet: string | null;
    productivity: string | null;
    placement: string | null;
  };
}
