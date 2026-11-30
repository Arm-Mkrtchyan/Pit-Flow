import { memo, type ReactNode } from 'react';
import { cellState, useGrid, type CellState } from './grid';
import styles from './ScheduleTable.module.css';

interface Props {
  r: number;
  c: number;
  label: string;
  children: (state: CellState) => ReactNode;
}

let dragging = false;
if (typeof window !== 'undefined') {
  window.addEventListener('mouseup', () => {
    dragging = false;
  });
}

const CLASS: Record<CellState, string | undefined> = {
  none: undefined,
  entry: undefined,
  selected: styles.gridSelected,
  active: styles.gridActive,
  editing: styles.gridActive,
};

/**
 * One selectable grid cell (roving focus: only the active cell — or the first cell before any
 * selection — is in the tab order). Click selects, Shift+click or drag extends, double click
 * edits. Keys are handled by the grid container (useGridKeyboard).
 */
export const GridCell = memo(function GridCell({ r, c, label, children }: Props) {
  const state = useGrid((s) => cellState(s, r, c));
  const select = useGrid((s) => s.select);
  const edit = useGrid((s) => s.edit);
  return (
    <div
      className={`${styles.gridCell} ${CLASS[state] ?? ''}`}
      data-cell={`${r}:${c}`}
      role="gridcell"
      aria-label={label}
      aria-selected={state === 'selected' || state === 'active' || state === 'editing'}
      tabIndex={state === 'active' || state === 'entry' ? 0 : -1}
      onMouseDown={(e) => {
        if (state === 'editing' || e.button !== 0) return;
        select({ r, c }, e.shiftKey);
        dragging = true;
      }}
      onMouseEnter={() => {
        if (dragging) select({ r, c }, true);
      }}
      onFocus={(e) => {
        // Tabbing into the grid selects the focused cell (not focus moving inside the cell).
        if (e.target !== e.currentTarget) return;
        const now = cellState(useGrid.getState(), r, c);
        if (now === 'entry' || now === 'none') select({ r, c });
      }}
      onDoubleClick={() => edit(null)}
    >
      {children(state)}
    </div>
  );
});
