import type { Excavator, ExcavatorUnit, TruckType } from '../../types/domain';
import { defaultTypeRules, slug, uniqueId, unitsFromQuantities } from './defaults';
import { findCol, num, readWorkbook, text, type Rows } from './workbook';

/**
 * Productivity workbook (e.g. Truck_Productivity_Metrics.xlsx). Two tables, found by their
 * headers, not by position:
 * 1. «Dump Truck Type | Size t | Size m3 | <excavator> …» — payload and the excavator
 *    cycle time (s) for each truck type and excavator. The body volume column is not read: it is
 *    derived from the payload (see bodyVolumeM3).
 * 2. «Dump Truck Type | Spotting Time Load | Spotting Time Dump | Dump Time | … | Average Speed |
 *    Quant | Excavator Bucket Size | Volume m3» — times in minutes, speed in km/h; on the right,
 *    one excavator model per row with its quantity (one machine is created per unit) and bucket
 *    volume (m³).
 */

export class ProductivityFormatError extends Error {
  constructor() {
    super('Productivity tables not found');
  }
}

export interface ParsedProductivity {
  types: TruckType[];
  excavators: Excavator[];
  /** One machine per unit of the «Quant» column. */
  units: ExcavatorUnit[];
}

const TYPE_HEAD = /dump\s*truck\s*type|тип\s*самосвал|самосвал|модель/i;

interface Table1 {
  head: number;
  nameCol: number;
  payloadCol: number;
  bodyCol: number;
  excavatorCols: Array<{ col: number; name: string }>;
}

function findTable1(rows: Rows): Table1 | null {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const nameCol = findCol(row, TYPE_HEAD);
    if (nameCol < 0) continue;
    const payloadCol = findCol(row, /size\s*,?\s*t\b|грузоподъ/i, nameCol + 1);
    const bodyCol = findCol(row, /size\s*,?\s*m\s*[3³]|объ[её]м\s*кузова/i, nameCol + 1);
    if (payloadCol < 0 || bodyCol < 0) continue;
    const excavatorCols: Table1['excavatorCols'] = [];
    for (let c = Math.max(payloadCol, bodyCol) + 1; c < (row?.length ?? 0); c++) {
      const name = text(row?.[c]);
      if (name) excavatorCols.push({ col: c, name });
    }
    return { head: r, nameCol, payloadCol, bodyCol, excavatorCols };
  }
  return null;
}

interface Table2 {
  head: number;
  nameCol: number;
  spotLoad: number;
  spotDump: number;
  dump: number;
  speed: number;
  quant: number;
  bucketName: number;
  bucketVolume: number;
}

function findTable2(rows: Rows): Table2 | null {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const nameCol = findCol(row, TYPE_HEAD);
    if (nameCol < 0) continue;
    const spotLoad = findCol(row, /spotting.*load|маневр.*погруз|установк.*погруз/i);
    const spotDump = findCol(row, /spotting.*dump|маневр.*разгруз|установк.*разгруз/i);
    const dump = findCol(row, /^dump\s*time|^разгрузк/i);
    const speed = findCol(row, /speed|скорост/i);
    if (spotLoad < 0 || spotDump < 0 || dump < 0 || speed < 0) continue;
    return {
      head: r,
      nameCol,
      spotLoad,
      spotDump,
      dump,
      speed,
      quant: findCol(row, /quant|кол-?во|количеств/i),
      bucketName: findCol(row, /bucket|ковш|экскаватор/i),
      bucketVolume: findCol(row, /^volume|объ[её]м/i),
    };
  }
  return null;
}

export async function parseProductivityWorkbook(buffer: ArrayBuffer): Promise<ParsedProductivity> {
  for (const sheet of await readWorkbook(buffer)) {
    const parsed = parseProductivityRows(sheet.rows);
    if (parsed) return parsed;
  }
  throw new ProductivityFormatError();
}

export function parseProductivityRows(rows: Rows): ParsedProductivity | null {
  const t1 = findTable1(rows);
  const t2 = findTable2(rows);
  if (!t1 || !t2) return null;

  // Excavators: the bucket table, plus any excavator column of the cycle table it lacks.
  const excavators: Excavator[] = [];
  const ids = new Set<string>();
  const byKey = new Map<string, Excavator>();
  const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9а-яё]/gi, '');
  const quantities = new Map<string, number>();
  const addExcavator = (name: string, bucketM3: number, quantity: number) => {
    const existing = byKey.get(key(name));
    if (existing) return existing;
    const e: Excavator = { id: uniqueId(slug(name), ids), name, bucketM3 };
    ids.add(e.id);
    quantities.set(e.id, quantity);
    byKey.set(key(name), e);
    excavators.push(e);
    return e;
  };
  if (t2.bucketName >= 0) {
    for (let r = t2.head + 1; r < rows.length; r++) {
      const name = text(rows[r]?.[t2.bucketName]);
      if (!name) break;
      const volume = t2.bucketVolume >= 0 ? (num(rows[r]?.[t2.bucketVolume]) ?? 0) : 0;
      const quant = t2.quant >= 0 ? (num(rows[r]?.[t2.quant]) ?? 0) : 0;
      addExcavator(name, volume, quant);
    }
  }
  const colExcavator = t1.excavatorCols.map((c) => ({ ...c, e: addExcavator(c.name, 0, 0) }));

  // Times and speed per truck name.
  const params = new Map<string, number[]>();
  for (let r = t2.head + 1; r < rows.length; r++) {
    const name = text(rows[r]?.[t2.nameCol]);
    if (!name) break;
    const row = rows[r];
    params.set(key(name), [
      num(row?.[t2.spotLoad]) ?? 0,
      num(row?.[t2.spotDump]) ?? 0,
      num(row?.[t2.dump]) ?? 0,
      num(row?.[t2.speed]) ?? 0,
    ]);
  }

  const types: TruckType[] = [];
  const typeIds = new Set<string>();
  for (let r = t1.head + 1; r < rows.length; r++) {
    const row = rows[r];
    const name = text(row?.[t1.nameCol]);
    if (!name) break;
    const payloadT = num(row?.[t1.payloadCol]) ?? 0;
    const cycleSec: Record<string, number> = {};
    for (const c of colExcavator) {
      const v = num(row?.[c.col]);
      if (v !== undefined && v > 0) cycleSec[c.e.id] = v;
    }
    const [spotLoadMin = 0, spotDumpMin = 0, dumpMin = 0, speedKmh = 0] =
      params.get(key(name)) ?? [];
    const id = uniqueId(slug(name), typeIds);
    typeIds.add(id);
    types.push({
      id,
      name,
      payloadT,
      spotLoadMin,
      spotDumpMin,
      dumpMin,
      speedKmh,
      cycleSec,
      ...defaultTypeRules(payloadT, excavators),
    });
  }
  if (types.length === 0) return null;
  return {
    types,
    excavators,
    units: unitsFromQuantities(excavators, (e) => quantities.get(e.id) ?? 0),
  };
}
