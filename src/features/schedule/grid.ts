import { create } from 'zustand';
import { parseNumber } from '../../shared/utils/numbers';
import type { IsoDate, RowDescriptor } from '../../types/domain';
import type { TargetChange } from '../../store/slices/plan';

/*
 * Spreadsheet-like selection over the schedule grid: target rows (editable) and result / info
 * rows (read-only, copyable). Cells are addressed by (row index, column index) in the order the
 * table shows them. Kept in a small store of its own so that moving the selection re-renders
 * only the cells whose state changes, not the whole table.
 */

export interface Cell {
  r: number;
  c: number;
}

export interface GridState {
  active: Cell | null;
  /** Other corner of the selected rectangle (= active for a single cell). */
  anchor: Cell | null;
  /** Editing the active cell; `initial` is the key that started typing (replaces the value). */
  editing: { initial: string | null } | null;
  select: (cell: Cell, extend?: boolean) => void;
  edit: (initial: string | null) => void;
  stopEditing: () => void;
  reset: () => void;
}

export const useGrid = create<GridState>()((set) => ({
  active: null,
  anchor: null,
  editing: null,
  select: (cell, extend = false) =>
    set((s) => ({
      active: cell,
      anchor: extend && s.anchor ? s.anchor : cell,
      editing: null,
    })),
  edit: (initial) => set((s) => (s.active ? { editing: { initial } } : {})),
  stopEditing: () => set({ editing: null }),
  reset: () => set({ active: null, anchor: null, editing: null }),
}));

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

export function selectionRect(s: Pick<GridState, 'active' | 'anchor'>): Rect | null {
  if (!s.active) return null;
  const a = s.anchor ?? s.active;
  return {
    r0: Math.min(a.r, s.active.r),
    r1: Math.max(a.r, s.active.r),
    c0: Math.min(a.c, s.active.c),
    c1: Math.max(a.c, s.active.c),
  };
}

/** Where the selection goes after an edit; null = focus left the grid (do not refocus). */
export type EditMove = 'down' | 'right' | 'left' | 'stay' | null;

export type CellState = 'none' | 'entry' | 'selected' | 'active' | 'editing';

/** State of one cell (primitive, so a cell re-renders only when its own state changes). */
export function cellState(s: GridState, r: number, c: number): CellState {
  if (!s.active) return r === 0 && c === 0 ? 'entry' : 'none';
  if (s.active.r === r && s.active.c === c) return s.editing ? 'editing' : 'active';
  const rect = selectionRect(s);
  return rect && r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1 ? 'selected' : 'none';
}

/** A row of the grid: editable target or read-only value row. */
export interface GridRow {
  label: string;
  /** Editable target row; null for read-only rows. */
  desc: RowDescriptor | null;
  /** Value shown in a column (number, or null for empty). */
  value: (date: IsoDate) => number | null;
}

/** Selected values as tab-separated text (dot decimals, no thousands separators). */
export function toTsv(rows: readonly GridRow[], days: readonly IsoDate[], rect: Rect): string {
  const lines: string[] = [];
  for (let r = rect.r0; r <= rect.r1; r++) {
    const row = rows[r];
    if (!row) continue;
    const cells: string[] = [];
    for (let c = rect.c0; c <= rect.c1; c++) {
      const date = days[c];
      const v = date === undefined ? null : row.value(date);
      cells.push(v === null || !Number.isFinite(v) ? '' : String(v));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/** Clipboard text → cells (rows of tab-separated values; a trailing line break is ignored). */
export function parseTsv(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return lines.map((l) => l.split('\t'));
}

export type PasteProblem =
  | { kind: 'readonly'; row: string; date: IsoDate }
  | { kind: 'outside' }
  | { kind: 'nan'; row: string; date: IsoDate; text: string }
  | { kind: 'range'; row: string; date: IsoDate; value: number; min: number; max: number };

export const roundTo = (v: number, precision: number) => {
  const f = 10 ** precision;
  return Math.round(v * f) / f;
};

/**
 * Number typed or pasted into a row. Like `parseNumber` (decimal comma accepted), except that in
 * whole-number rows (tonnes) "70,000" / "1,250,000" are thousands, as Excel copies them — not
 * 70.000. Empty → undefined, garbage → NaN.
 */
export function parseCellValue(text: string, desc: RowDescriptor): number | undefined {
  const s = text.trim();
  if (desc.precision === 0 && /^-?\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replace(/,/g, ''));
  return parseNumber(s);
}

/**
 * Validate pasted cells against the grid. Starts at the top-left of the selection; a single
 * pasted value fills the whole selection. Empty cells leave a value unchanged. Either all edits
 * are valid (`problems` empty) or nothing should be applied.
 */
export function planPaste(
  rows: readonly GridRow[],
  days: readonly IsoDate[],
  rect: Rect,
  data: string[][],
): { changes: TargetChange[]; problems: PasteProblem[] } {
  const single = data.length === 1 && data[0]?.length === 1;
  const height = single ? rect.r1 - rect.r0 + 1 : data.length;
  const width = single ? rect.c1 - rect.c0 + 1 : Math.max(...data.map((l) => l.length));
  const changes: TargetChange[] = [];
  const problems: PasteProblem[] = [];
  let outside = false;
  for (let i = 0; i < height; i++) {
    for (let j = 0; j < width; j++) {
      const text = (single ? data[0]?.[0] : data[i]?.[j]) ?? '';
      if (text.trim() === '') continue;
      const row = rows[rect.r0 + i];
      const date = days[rect.c0 + j];
      if (!row || date === undefined) {
        outside = true;
        continue;
      }
      if (!row.desc) {
        problems.push({ kind: 'readonly', row: row.label, date });
        continue;
      }
      const v = parseCellValue(text, row.desc);
      if (v === undefined || Number.isNaN(v)) {
        problems.push({ kind: 'nan', row: row.label, date, text: text.trim() });
        continue;
      }
      const { min, max, precision, key } = row.desc;
      if (v < min || v > max) {
        problems.push({ kind: 'range', row: row.label, date, value: v, min, max });
        continue;
      }
      changes.push({ row: key, date, value: roundTo(v, precision) });
    }
  }
  if (outside) problems.unshift({ kind: 'outside' });
  return { changes, problems };
}
