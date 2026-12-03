import type { PlacementEntry, PlacementPlan } from '../../types/domain';
import { MONTHS, placeOf } from './defaults';

/*
 * Excavator placement plan from the presentation «План распределения погрузочной техники по
 * участкам»: one slide per month («… на Январь 2027 года»), each with a table picture (EMF) of two
 * columns, «Горная масса по участкам» (loading place, a merged cell over its machines) and
 * «Погрузочная техника» (one machine model per row, «2xPC 1250» for two machines).
 */

export class PlacementFormatError extends Error {
  constructor() {
    super('No monthly «Погрузочная техника» tables found in the presentation');
  }
}

const MONTH_STEMS = [
  /^январ/i,
  /^феврал/i,
  /^март/i,
  /^апрел/i,
  /^ма[йя]/i,
  /^июн/i,
  /^июл/i,
  /^август/i,
  /^сентябр/i,
  /^октябр/i,
  /^ноябр/i,
  /^декабр/i,
];

/** The part of SheetJS's bundled zip reader (CFB) used here. */
interface ZipContainer {
  FullPaths: string[];
  FileIndex: Array<{ content?: ArrayLike<number> | null }>;
}
interface ZipReader {
  read: (data: Uint8Array, opts: { type: 'array' }) => ZipContainer;
}

/** Files of a zip archive by path ("ppt/slides/slide1.xml"). */
async function unzip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const XLSX = await import('xlsx');
  // SheetJS types its bundled CFB library as `any`; ZipReader is the part of its API used here.
  const cfb = (XLSX.CFB as ZipReader).read(new Uint8Array(buffer), { type: 'array' });
  const files = new Map<string, Uint8Array>();
  cfb.FullPaths.forEach((path, i) => {
    const content = cfb.FileIndex[i]?.content;
    if (content && content.length > 0) {
      files.set(path.replace(/^[^/]*\//, ''), Uint8Array.from(content));
    }
  });
  return files;
}

const decodeXml = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** Text of each paragraph of a slide. */
function slideParagraphs(xml: string): string[] {
  const out: string[] = [];
  for (const p of xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)) {
    const text = [...(p[1] ?? '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
      .map((m) => decodeXml(m[1] ?? ''))
      .join('');
    if (text.trim()) out.push(text.replace(/\s+/g, ' ').trim());
  }
  return out;
}

/** Centre of every text box of a slide, by its text (paragraphs joined with a space). */
function slideLabels(xml: string): Array<{ text: string; x: number; y: number }> {
  const out: Array<{ text: string; x: number; y: number }> = [];
  for (const sp of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
    const body = sp[1] ?? '';
    const box = /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(body);
    const text = slideParagraphs(body).join(' ');
    if (!box || !text) continue;
    const [x, y, cx, cy] = box.slice(1).map(Number) as [number, number, number, number];
    out.push({ text, x: x + cx / 2, y: y + cy / 2 });
  }
  return out;
}

/** Month (0…11) and year of a title such as «… на Январь 2027 года»; null without a month. */
function monthOfTitle(paragraphs: readonly string[]): { month: number; year: number } | null {
  for (const p of paragraphs) {
    const m = /(?:^|\s)на\s+([А-Яа-яЁё]+)\s+(\d{4})/.exec(p);
    if (!m?.[1] || !m[2]) continue;
    const word = m[1];
    const month = MONTH_STEMS.findIndex((re) => re.test(word));
    if (month >= 0) return { month, year: Number(m[2]) };
  }
  return null;
}

interface EmfText {
  x: number;
  y: number;
  text: string;
}

const EMR_EXTTEXTOUTW = 84;

/** Text drawn by an EMF picture with its reference point (EMR_EXTTEXTOUTW records). */
function emfTexts(bytes: Uint8Array): EmfText[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-16le');
  const out: EmfText[] = [];
  let i = 0;
  while (i + 8 <= bytes.length) {
    const type = view.getUint32(i, true);
    const size = view.getUint32(i + 4, true);
    if (size < 8 || i + size > bytes.length) break;
    // Type, size, bounds (16), graphics mode, x/y scale (12), then EMRTEXT: reference x/y,
    // character count, offset of the string from the record start.
    if (type === EMR_EXTTEXTOUTW && size >= 52) {
      const x = view.getInt32(i + 36, true);
      const y = view.getInt32(i + 40, true);
      const chars = view.getUint32(i + 44, true);
      const offset = view.getUint32(i + 48, true);
      if (offset + 2 * chars <= size) {
        const text = decoder
          .decode(bytes.subarray(i + offset, i + offset + 2 * chars))
          .replace(/\s+/g, ' ')
          .trim();
        if (text) out.push({ x, y, text });
      }
    }
    i += size;
  }
  return out;
}

const NUMBER = /^[\d\s.,]+$/;
const MACHINE_HEADER = /погрузочн/i;
const MULTIPLE = /^(\d+)\s*[xх×*]\s*(.+)$/i;

/**
 * The «place → machines» table of a picture, or null when it has none. Machine rows are sorted by
 * height; a place label is centred on its merged cell, so each place takes the run of rows whose
 * middle is closest to its label.
 */
function placementTable(texts: readonly EmfText[]): PlacementEntry[] | null {
  const header = texts.find((t) => MACHINE_HEADER.test(t.text));
  if (!header) return null;
  const below = texts.filter((t) => t.y > header.y + 5 && !NUMBER.test(t.text) && t.text !== 'т');
  const rows = below.filter((t) => Math.abs(t.x - header.x) < 80).sort((a, b) => a.y - b.y);
  const places = below.filter((t) => t.x < header.x - 80).sort((a, b) => a.y - b.y);
  if (rows.length === 0 || places.length === 0) return null;

  const entries: PlacementEntry[] = [];
  let start = 0;
  places.forEach((label, p) => {
    if (start >= rows.length) return;
    let end = rows.length - 1;
    if (p < places.length - 1) {
      let best = Infinity;
      for (let e = start; e < rows.length; e++) {
        const first = rows[start];
        const last = rows[e];
        if (!first || !last) break;
        const d = Math.abs((first.y + last.y) / 2 - label.y);
        if (d < best) {
          best = d;
          end = e;
        }
      }
    }
    for (const row of rows.slice(start, end + 1)) {
      const multi = MULTIPLE.exec(row.text);
      entries.push({
        place: placeOf(label.text),
        model: (multi?.[2] ?? row.text).trim(),
        count: multi?.[1] ? Number(multi[1]) : 1,
      });
    }
    start = end + 1;
  });
  return entries;
}

/** Same place and model in one entry. */
function merge(entries: readonly PlacementEntry[]): PlacementEntry[] {
  const out: PlacementEntry[] = [];
  for (const e of entries) {
    const same = out.find((o) => o.place === e.place && o.model === e.model);
    if (same) same.count += e.count;
    else out.push({ ...e });
  }
  return out;
}

export interface ParsedPlacement {
  plan: PlacementPlan;
  /** Months that have a table in the file. */
  months: number;
}

/** Read the placement plan from the presentation (.pptx). */
export async function parsePlacementPptx(buffer: ArrayBuffer): Promise<ParsedPlacement> {
  const files = await unzip(buffer);
  const utf8 = new TextDecoder('utf-8');
  const months: Array<PlacementEntry[] | null> = Array.from({ length: MONTHS }, () => null);
  let year: number | null = null;
  // Slides without a month: candidates for the map with the loading places.
  const maps: Array<Array<{ text: string; x: number; y: number }>> = [];

  const slides = [...files.keys()]
    .map((path) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(path))
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  for (const m of slides) {
    const xml = files.get(m[0]);
    if (!xml) continue;
    const slide = utf8.decode(xml);
    const when = monthOfTitle(slideParagraphs(slide));
    if (!when) {
      maps.push(slideLabels(slide));
      continue;
    }
    if (months[when.month]) continue;
    const rels = files.get(`ppt/slides/_rels/slide${m[1]}.xml.rels`);
    if (!rels) continue;
    for (const target of utf8.decode(rels).matchAll(/Target="\.\.\/media\/([^"]+\.emf)"/gi)) {
      const emf = files.get(`ppt/media/${target[1] ?? ''}`);
      const table = emf ? placementTable(emfTexts(emf)) : null;
      if (table) {
        months[when.month] = merge(table);
        year ??= when.year;
        break;
      }
    }
  }

  const found = months.filter((e) => e !== null).length;
  if (found === 0) throw new PlacementFormatError();
  const plan: PlacementPlan = { year, months: months.map((e) => e ?? []) };
  const positions = mapPositions(maps, new Set(plan.months.flat().map((e) => e.place)));
  if (positions) plan.positions = positions;
  return { plan, months: found };
}

/**
 * Where the loading places are: the labels of the map slide naming the most places of the plan
 * (at least two), e.g. «Участки добычи ЗММК на 2027 года»; undefined without such a slide.
 */
function mapPositions(
  maps: ReadonlyArray<ReadonlyArray<{ text: string; x: number; y: number }>>,
  places: ReadonlySet<string>,
): PlacementPlan['positions'] {
  let best: Record<string, { x: number; y: number }> = {};
  for (const labels of maps) {
    const found: Record<string, { x: number; y: number }> = {};
    for (const l of labels) {
      const place = placeOf(l.text);
      if (places.has(place) && !found[place]) found[place] = { x: l.x, y: l.y };
    }
    if (Object.keys(found).length > Object.keys(best).length) best = found;
  }
  return Object.keys(best).length >= 2 ? best : undefined;
}
