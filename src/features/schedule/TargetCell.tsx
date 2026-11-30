import { memo, useEffect, useRef, useState } from 'react';
import { Input, Tooltip, type InputRef } from 'antd';
import { t } from '../../shared/i18n/t';
import { fmtByUnit } from '../../shared/format';
import type { IsoDate, RowDescriptor } from '../../types/domain';
import { parseCellValue, roundTo, type CellState, type EditMove } from './grid';
import styles from './ScheduleTable.module.css';

interface Props {
  desc: RowDescriptor;
  date: IsoDate;
  value: number;
  overridden: boolean;
  state: CellState;
  /** Initial text when editing started by typing a character. */
  initial: string | null;
  /** value === undefined: cancelled. `move`: where the selection goes after the edit. */
  onDone: (
    desc: RowDescriptor,
    date: IsoDate,
    value: number | null | undefined,
    move: EditMove,
  ) => void;
}

/**
 * Per-day target. Shows the value; while its grid cell is being edited, an input replaces it
 * (Enter commits and moves down, Tab right, Esc cancels, blur commits in place). The store
 * clamps to the row's min/max; the value is rounded to the row's precision.
 */
export const TargetCell = memo(function TargetCell({
  desc,
  date,
  value,
  overridden,
  state,
  initial,
  onDone,
}: Props) {
  const display = fmtByUnit(value, desc.unit);
  if (state === 'editing') {
    return (
      <TargetEditor desc={desc} date={date} start={initial ?? String(value)} onDone={onDone} />
    );
  }
  const text = <span className={overridden ? styles.overridden : undefined}>{display}</span>;
  return overridden ? (
    <Tooltip
      mouseEnterDelay={0.6}
      title={t('schedule.overridden', { value: fmtByUnit(desc.default, desc.unit) })}
    >
      {text}
    </Tooltip>
  ) : (
    text
  );
});

function TargetEditor({
  desc,
  date,
  start,
  onDone,
}: {
  desc: RowDescriptor;
  date: IsoDate;
  start: string;
  onDone: Props['onDone'];
}) {
  const [text, setText] = useState(start);
  const textRef = useRef(start);
  const [invalid, setInvalid] = useState(false);
  const ref = useRef<InputRef>(null);
  const finished = useRef(false);

  useEffect(() => {
    const input = ref.current?.input;
    if (!input) return;
    input.focus();
    // Started by typing: caret after the typed character; started by Enter/F2: select all.
    if (start.length <= 1) input.setSelectionRange(start.length, start.length);
    else input.select();
  }, [start]);

  const commit = (move: EditMove): boolean => {
    const v = parseCellValue(textRef.current, desc);
    if (v !== undefined && Number.isNaN(v)) {
      setInvalid(true);
      return false;
    }
    finished.current = true;
    onDone(desc, date, v === undefined ? null : roundTo(v, desc.precision), move);
    return true;
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // Clicking another cell ends editing by unmounting this editor before its blur arrives:
  // commit what was typed (a value that does not parse is dropped). Deferred, because React
  // StrictMode (dev) unmounts and remounts effects once — the remount cancels the commit.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && !finished.current) commitRef.current(null);
      });
    };
  }, []);

  return (
    <Input
      ref={ref}
      size="small"
      variant="borderless"
      className={styles.editor}
      status={invalid ? 'error' : undefined}
      value={text}
      inputMode="decimal"
      aria-invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        textRef.current = e.target.value;
        setInvalid(false);
      }}
      onKeyDown={(e) => {
        // The grid container must not see keys typed into the editor.
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commit('down');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          commit(e.shiftKey ? 'left' : 'right');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finished.current = true;
          onDone(desc, date, undefined, 'stay');
        }
      }}
      onCopy={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onBlur={() => {
        if (finished.current) return;
        if (!commit(null)) {
          finished.current = true;
          onDone(desc, date, undefined, null);
        }
      }}
    />
  );
}
