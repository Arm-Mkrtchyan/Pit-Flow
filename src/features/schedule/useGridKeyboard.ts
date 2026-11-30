import { useCallback, useEffect, type RefObject } from 'react';
import { useAppStore } from '../../store';
import type { IsoDate } from '../../types/domain';
import {
  parseTsv,
  planPaste,
  selectionRect,
  toTsv,
  useGrid,
  type Cell,
  type EditMove,
  type GridRow,
  type PasteProblem,
} from './grid';

const EDIT_START = /^[0-9.,-]$/;

/**
 * Keyboard and clipboard behaviour of the schedule grid container:
 * arrows (Shift extends, Ctrl/⌘ jumps to the edge), Home/End, Tab, Enter/F2 edit, typing a
 * digit starts editing, Delete resets overrides, Esc collapses the selection,
 * Ctrl/⌘+A selects all, Ctrl/⌘+Z / Shift+Ctrl/⌘+Z / Ctrl+Y undo and redo target edits,
 * copy as TSV, validated paste (all or nothing).
 */
export function useGridKeyboard({
  rows,
  days,
  containerRef,
  onPasteProblems,
  onPasted,
}: {
  rows: readonly GridRow[];
  days: readonly IsoDate[];
  containerRef: RefObject<HTMLElement>;
  onPasteProblems: (problems: PasteProblem[]) => void;
  onPasted: (count: number) => void;
}) {
  const setTargets = useAppStore((s) => s.setTargets);
  const undo = useAppStore((s) => s.undoTargets);
  const redo = useAppStore((s) => s.redoTargets);
  const lastR = rows.length - 1;
  const lastC = days.length - 1;

  // Keep the selection inside the grid when rows or days change; clear it on unmount.
  useEffect(() => {
    const { active, reset } = useGrid.getState();
    if (active && (active.r > lastR || active.c > lastC)) reset();
  }, [lastR, lastC]);
  useEffect(() => () => useGrid.getState().reset(), []);

  const focusCell = useCallback(
    (cell: Cell) => {
      const el = containerRef.current?.querySelector<HTMLElement>(
        `[data-cell="${cell.r}:${cell.c}"]`,
      );
      el?.focus();
    },
    [containerRef],
  );

  const moveTo = useCallback(
    (cell: Cell, extend = false) => {
      const next = {
        r: Math.min(Math.max(cell.r, 0), lastR),
        c: Math.min(Math.max(cell.c, 0), lastC),
      };
      useGrid.getState().select(next, extend);
      // Focus after React has re-rendered the roving tab index.
      requestAnimationFrame(() => focusCell(next));
    },
    [lastR, lastC, focusCell],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const g = useGrid.getState();
      if (!g.active || g.editing) return;
      const { r, c } = g.active;
      const mod = e.ctrlKey || e.metaKey;
      const row = rows[r];

      const go = (cell: Cell) => {
        e.preventDefault();
        moveTo(cell, e.shiftKey);
      };
      switch (e.key) {
        case 'ArrowUp':
          return go({ r: mod ? 0 : r - 1, c });
        case 'ArrowDown':
          return go({ r: mod ? lastR : r + 1, c });
        case 'ArrowLeft':
          return go({ r, c: mod ? 0 : c - 1 });
        case 'ArrowRight':
          return go({ r, c: mod ? lastC : c + 1 });
        case 'Home':
          return go({ r: mod ? 0 : r, c: 0 });
        case 'End':
          return go({ r: mod ? lastR : r, c: lastC });
        case 'Tab': {
          const nc = e.shiftKey ? c - 1 : c + 1;
          if (nc < 0 || nc > lastC) return; // leave the grid
          e.preventDefault();
          moveTo({ r, c: nc });
          return;
        }
        case 'Enter':
        case 'F2':
          if (row?.desc) {
            e.preventDefault();
            g.edit(null);
          } else if (e.key === 'Enter') {
            go({ r: r + 1, c });
          }
          return;
        case 'Escape':
          e.preventDefault();
          g.select(g.active);
          return;
        case 'Delete':
        case 'Backspace': {
          const rect = selectionRect(g);
          if (!rect) return;
          e.preventDefault();
          const changes = [];
          for (let i = rect.r0; i <= rect.r1; i++) {
            const d = rows[i]?.desc;
            if (!d) continue;
            for (let j = rect.c0; j <= rect.c1; j++) {
              const date = days[j];
              if (date !== undefined) changes.push({ row: d.key, date, value: null });
            }
          }
          if (changes.length > 0) setTargets(changes);
          return;
        }
      }
      if (mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (k === 'y') {
          e.preventDefault();
          redo();
        } else if (k === 'a') {
          e.preventDefault();
          useGrid.getState().select({ r: 0, c: 0 });
          moveTo({ r: lastR, c: lastC }, true);
        }
        return;
      }
      if (!e.altKey && row?.desc && EDIT_START.test(e.key)) {
        e.preventDefault();
        g.edit(e.key);
      }
    },
    [rows, days, lastR, lastC, moveTo, setTargets, undo, redo],
  );

  const onCopy = useCallback(
    (e: React.ClipboardEvent) => {
      const g = useGrid.getState();
      const rect = selectionRect(g);
      if (!rect || g.editing) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', toTsv(rows, days, rect));
    },
    [rows, days],
  );

  const onPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const g = useGrid.getState();
      const rect = selectionRect(g);
      if (!rect || g.editing) return;
      e.preventDefault();
      const { changes, problems } = planPaste(
        rows,
        days,
        rect,
        parseTsv(e.clipboardData.getData('text/plain')),
      );
      if (problems.length > 0) {
        onPasteProblems(problems);
        return;
      }
      if (changes.length > 0) {
        setTargets(changes);
        onPasted(changes.length);
      }
    },
    [rows, days, setTargets, onPasteProblems, onPasted],
  );

  /** After an edit (committed or cancelled): move the selection / restore focus. */
  const onEditDone = useCallback(
    (move: EditMove) => {
      const g = useGrid.getState();
      g.stopEditing();
      if (!g.active) return;
      const { r, c } = g.active;
      if (move === 'down') moveTo({ r: Math.min(r + 1, lastR), c });
      else if (move === 'right') moveTo({ r, c: Math.min(c + 1, lastC) });
      else if (move === 'left') moveTo({ r, c: Math.max(c - 1, 0) });
      else if (move === 'stay') requestAnimationFrame(() => focusCell({ r, c }));
    },
    [moveTo, focusCell, lastR, lastC],
  );

  return { onKeyDown, onCopy, onPaste, onEditDone };
}
