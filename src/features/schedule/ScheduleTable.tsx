import { lazy, Suspense, useCallback, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import {
  App,
  Button,
  Checkbox,
  Empty,
  Modal,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { t, unit } from '../../shared/i18n/t';
import { fmtByUnit, fmtTonnes } from '../../shared/format';
import { STICKY_HEADER, WIDE_QUERY } from '../../shared/layout';
import { useMediaQuery } from '../../shared/ui/useMediaQuery';
import { useAppStore } from '../../store';
import type { BlockClass, BlockId, IsoDate, RowDescriptor, RowUnit } from '../../types/domain';
import { enumerateDays, fromIso } from '../calendar';
import { ApplyAllPopover } from './ApplyAllPopover';
import { DayAllocationDrawer } from './DayAllocationDrawer';
import { DayExceptionModal, type DayExceptionTarget } from './DayExceptionModal';
import { GridCell } from './GridCell';
import { useGrid, type EditMove, type GridRow, type PasteProblem } from './grid';
import { ResultCell } from './ResultCell';
import { INFO_ROWS } from './resultRows';
import { ROW_DESCRIPTORS } from './rowDescriptors';
import { ScheduleSummary } from './ScheduleSummary';
import { summarize } from './summary';
import { TargetCell } from './TargetCell';
import { resolveTarget } from './targets';
import { useGridKeyboard } from './useGridKeyboard';
import { useIsStale } from './useIsStale';
import { useScheduleResults } from './useScheduleResults';
import { statusText } from './statusText';
import { useStatusColors } from './useStatusColors';
import styles from './ScheduleTable.module.css';

const ScheduleCharts = lazy(() => import('./ScheduleCharts'));

const DAY_COL_WIDTH = 104;
const LABEL_WIDTH = 230;
const TOTAL_WIDTH = 120;
const INFO_KEYS = INFO_ROWS.map((r) => r.key);

type TableRow =
  | { kind: 'target'; key: string; desc: RowDescriptor; grid: number }
  | { kind: 'section'; key: string; label: string; action?: 'alloc' }
  | { kind: 'result'; key: string; desc: RowDescriptor; grid: number }
  | {
      kind: 'info';
      key: string;
      infoKey: string;
      labelKey: (typeof INFO_ROWS)[number]['labelKey'];
      unit: RowUnit;
      grid: number;
    }
  | { kind: 'alloc'; key: string; blockId: BlockId; cls: BlockClass };

/** The table element is the ARIA grid; cells keep their own focus (GridCell). */
function GridTable(props: HTMLAttributes<HTMLTableElement>) {
  return <table {...props} role="grid" aria-label={t('layout.schedule')} />;
}
const TABLE_COMPONENTS = { table: GridTable };

export function ScheduleTable() {
  const { message } = App.useApp();
  const range = useAppStore((s) => s.plan.range);
  const targets = useAppStore((s) => s.plan.targets);
  const schedule = useAppStore((s) => s.solution.schedule);
  const setTarget = useAppStore((s) => s.setTarget);
  const applyToAll = useAppStore((s) => s.applyToAll);
  const canUndo = useAppStore((s) => s.targetHistory.past.length > 0);
  const canRedo = useAppStore((s) => s.targetHistory.future.length > 0);
  const undo = useAppStore((s) => s.undoTargets);
  const redo = useAppStore((s) => s.redoTargets);
  const layout = useAppStore((s) => s.layout);
  const setLayout = useAppStore((s) => s.setLayout);
  const userInputs = useAppStore((s) => s.userInputs);
  const results = useScheduleResults();
  const stale = useIsStale();
  const colors = useStatusColors();
  const wide = useMediaQuery(WIDE_QUERY);
  const [showAlloc, setShowAlloc] = useState(true);
  const [showInfo, setShowInfo] = useState(true);
  const [showCharts, setShowCharts] = useState(false);
  const [drawerDate, setDrawerDate] = useState<IsoDate | null>(null);
  const [exception, setException] = useState<DayExceptionTarget | null>(null);
  const [pasteProblems, setPasteProblems] = useState<PasteProblem[] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const days = useMemo(() => enumerateDays(range), [range]);

  // Per block: allocation by date (tonnes + end balance).
  const allocByBlock = useMemo(() => {
    const m = new Map<
      BlockId,
      { cls: BlockClass; byDate: Map<IsoDate, { tonnes: number; end: number }> }
    >();
    for (const d of schedule?.days ?? []) {
      for (const a of d.allocations) {
        const entry = m.get(a.blockId) ?? { cls: a.cls, byDate: new Map() };
        entry.byDate.set(d.date, { tonnes: a.tonnes, end: a.endBalance });
        m.set(a.blockId, entry);
      }
    }
    return m;
  }, [schedule]);

  const summary = useMemo(
    () => (results ? summarize(results, ROW_DESCRIPTORS, INFO_KEYS) : null),
    [results],
  );

  // Grid rows (selection / keyboard / clipboard): targets, then results and info rows.
  const gridRows = useMemo<GridRow[]>(() => {
    const out: GridRow[] = ROW_DESCRIPTORS.map((desc) => ({
      label: t(desc.labelKey),
      desc,
      value: (date) => resolveTarget(desc, targets, date),
    }));
    if (!results) return out;
    for (const desc of ROW_DESCRIPTORS) {
      out.push({
        label: t('result.achieved', { row: t(desc.labelKey) }),
        desc: null,
        value: (date) => results.get(date)?.rows[desc.key].value ?? null,
      });
    }
    if (showInfo) {
      for (const r of INFO_ROWS) {
        out.push({
          label: t(r.labelKey),
          desc: null,
          value: (date) => results.get(date)?.info[r.key] ?? null,
        });
      }
    }
    return out;
  }, [targets, results, showInfo]);

  const rows = useMemo<TableRow[]>(() => {
    let g = 0;
    const out: TableRow[] = ROW_DESCRIPTORS.map((desc) => ({
      kind: 'target',
      key: `t-${desc.key}`,
      desc,
      grid: g++,
    }));
    if (!results) return out;
    out.push({ kind: 'section', key: 's-results', label: t('result.section') });
    ROW_DESCRIPTORS.forEach((desc) =>
      out.push({ kind: 'result', key: `r-${desc.key}`, desc, grid: g++ }),
    );
    if (showInfo) {
      INFO_ROWS.forEach((r) =>
        out.push({
          kind: 'info',
          key: r.key,
          infoKey: r.key,
          labelKey: r.labelKey,
          unit: r.unit,
          grid: g++,
        }),
      );
    }
    const blocks = [...allocByBlock.entries()].sort(([, a], [, b]) =>
      a.cls === b.cls ? 0 : a.cls === 'ore' ? -1 : 1,
    );
    out.push({
      kind: 'section',
      key: 's-alloc',
      label: t('result.allocation', { count: blocks.length }),
      action: 'alloc',
    });
    if (showAlloc) {
      blocks.forEach(([blockId, v]) =>
        out.push({ kind: 'alloc', key: `a-${blockId}`, blockId, cls: v.cls }),
      );
    }
    return out;
  }, [results, allocByBlock, showAlloc, showInfo]);

  const onPasted = useCallback(
    (count: number) => void message.success(t('paste.done', { count })),
    [message],
  );
  const { onKeyDown, onCopy, onPaste, onEditDone } = useGridKeyboard({
    rows: gridRows,
    days,
    containerRef,
    onPasteProblems: setPasteProblems,
    onPasted,
  });

  const onTargetDone = useCallback(
    (desc: RowDescriptor, date: IsoDate, value: number | null | undefined, move: EditMove) => {
      if (value !== undefined) setTarget(desc.key, date, value);
      onEditDone(move);
    },
    [setTarget, onEditDone],
  );

  const columns = useMemo<ColumnsType<TableRow>>(() => {
    const label: ColumnsType<TableRow>[number] = {
      key: 'label',
      title: t('schedule.targets'),
      fixed: 'left',
      width: LABEL_WIDTH,
      onCell: (row) =>
        row.kind === 'section'
          ? { className: styles.section }
          : ({ role: 'rowheader' } as HTMLAttributes<HTMLElement>),
      render: (_, row) => {
        switch (row.kind) {
          case 'target':
            return (
              <div className={styles.label}>
                <span>
                  <Typography.Text strong>{t(row.desc.labelKey)}</Typography.Text>{' '}
                  <Typography.Text type="secondary">({unit(row.desc.unit)})</Typography.Text>{' '}
                  {row.desc.kind === 'limit' && <Tag bordered={false}>{t('row.kind.limit')}</Tag>}
                </span>
                <ApplyAllPopover desc={row.desc} onApply={(v) => applyToAll(row.desc.key, v)} />
              </div>
            );
          case 'section':
            return row.action === 'alloc' ? (
              <Button
                size="small"
                type="text"
                onClick={() => setShowAlloc((v) => !v)}
                aria-expanded={showAlloc}
              >
                {showAlloc ? '▾' : '▸'} {row.label}
              </Button>
            ) : (
              row.label
            );
          case 'result':
            return (
              <span>
                {t('result.achieved', { row: t(row.desc.labelKey) })}{' '}
                <Typography.Text type="secondary">({unit(row.desc.unit)})</Typography.Text>
              </span>
            );
          case 'info':
            return (
              <Typography.Text type="secondary">
                {t(row.labelKey)} ({unit(row.unit)})
              </Typography.Text>
            );
          case 'alloc':
            return (
              <span>
                {row.blockId}{' '}
                {row.cls === 'waste' && (
                  <Tag bordered={false} style={{ marginInlineEnd: 0 }}>
                    {t('class.waste')}
                  </Tag>
                )}
              </span>
            );
        }
      },
    };

    const dayCols: ColumnsType<TableRow> = days.map((date, c) => {
      const d = fromIso(date);
      const weekend = d.day() === 0 || d.day() === 6;
      const dateLabel = d.format('DD.MM.YYYY');
      const result = results?.get(date);
      const hasDay = result !== undefined;
      return {
        key: date,
        width: DAY_COL_WIDTH,
        align: 'right' as const,
        // The header cell itself is the button (not an element in the title): antd also renders
        // titles into a hidden measure row, where a focusable element would be tabbable twice.
        title: (
          <div className={`${styles.dayHeader} ${weekend ? styles.weekend : ''}`}>
            <span>{d.format('DD.MM')}</span>
            <small>{d.format('ddd')}</small>
          </div>
        ),
        onHeaderCell: () =>
          hasDay
            ? ({
                className: styles.dayButton,
                role: 'button',
                tabIndex: 0,
                'aria-label': t('drawer.open', { date: dateLabel }),
                onClick: () => setDrawerDate(date),
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDrawerDate(date);
                  }
                },
              } as HTMLAttributes<HTMLElement>)
            : {},
        onCell: (row: TableRow) => {
          if (row.kind === 'section') return { className: styles.section };
          if (row.kind === 'result' && result) {
            return {
              className: styles.gridTd,
              role: 'presentation',
              style: { background: colors[result.rows[row.desc.key].status] },
            } as HTMLAttributes<HTMLElement>;
          }
          if (row.kind === 'target' || row.kind === 'result' || row.kind === 'info') {
            return {
              className: styles.gridTd,
              role: 'presentation',
            } as HTMLAttributes<HTMLElement>;
          }
          if (row.kind === 'alloc') {
            const open = () =>
              setException({
                blockId: row.blockId,
                date,
                planned: allocByBlock.get(row.blockId)?.byDate.get(date)?.tonnes ?? 0,
              });
            return {
              className: styles.allocCell,
              role: 'button',
              tabIndex: 0,
              'aria-label': t('dayException.open', { id: row.blockId, date: dateLabel }),
              onClick: open,
              onKeyDown: (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  open();
                }
              },
            };
          }
          return {};
        },
        render: (_: unknown, row: TableRow) => {
          switch (row.kind) {
            case 'target': {
              const value = resolveTarget(row.desc, targets, date);
              return (
                <GridCell
                  r={row.grid}
                  c={c}
                  label={`${t('schedule.cellLabel', { row: t(row.desc.labelKey), date: dateLabel })}: ${fmtByUnit(value, row.desc.unit)}`}
                >
                  {(state) => (
                    <TargetCell
                      desc={row.desc}
                      date={date}
                      value={value}
                      overridden={targets[row.desc.key][date] !== undefined}
                      state={state}
                      initial={
                        state === 'editing' ? (useGrid.getState().editing?.initial ?? null) : null
                      }
                      onDone={onTargetDone}
                    />
                  )}
                </GridCell>
              );
            }
            case 'result': {
              const r = result?.rows[row.desc.key];
              return (
                <GridCell
                  r={row.grid}
                  c={c}
                  label={`${t('result.achieved', { row: t(row.desc.labelKey) })}, ${dateLabel}: ${r ? `${fmtByUnit(r.value, row.desc.unit)}, ${statusText(row.desc, r.status)}` : '—'}`}
                >
                  {() => (r ? <ResultCell result={r} desc={row.desc} /> : null)}
                </GridCell>
              );
            }
            case 'info': {
              const v = result?.info[row.infoKey] ?? null;
              return (
                <GridCell
                  r={row.grid}
                  c={c}
                  label={`${t(row.labelKey)}, ${dateLabel}: ${fmtByUnit(v, row.unit)}`}
                >
                  {() => (
                    <Typography.Text type="secondary">{fmtByUnit(v, row.unit)}</Typography.Text>
                  )}
                </GridCell>
              );
            }
            case 'alloc': {
              const a = allocByBlock.get(row.blockId)?.byDate.get(date);
              const o = userInputs[row.blockId]?.dayOverrides?.[date];
              const mark = o?.off ? (
                <Tag color="default" bordered={false} className={styles.exceptionTag}>
                  {t('dayException.offShort')}
                </Tag>
              ) : o?.max !== undefined ? (
                <Tag color="orange" bordered={false} className={styles.exceptionTag}>
                  ≤ {fmtTonnes(o.max)}
                </Tag>
              ) : null;
              return a || mark ? (
                <div className={styles.alloc}>
                  {a && <span>{fmtTonnes(a.tonnes)}</span>}
                  {a && <small>{t('result.balance', { value: fmtTonnes(a.end) })}</small>}
                  {mark}
                </div>
              ) : null;
            }
            case 'section':
              return null;
          }
        },
      };
    });

    // Range total: tonnes summed, grades ore-tonnage-weighted (same rules as the day values).
    const total: ColumnsType<TableRow>[number] = {
      key: 'total',
      title: (
        <Tooltip title={t('schedule.totalHint')}>
          <span className={styles.totalHeader}>{t('schedule.total')}</span>
        </Tooltip>
      ),
      fixed: 'right',
      width: TOTAL_WIDTH,
      align: 'right',
      onCell: (row) => ({ className: row.kind === 'section' ? styles.section : styles.totalCell }),
      render: (_, row) => {
        switch (row.kind) {
          case 'target':
            return row.desc.basis === 'tonnage'
              ? fmtTonnes(days.reduce((s, d) => s + resolveTarget(row.desc, targets, d), 0))
              : null;
          case 'result':
            return summary ? fmtByUnit(summary.rows[row.desc.key], row.desc.unit) : null;
          case 'info':
            return summary ? (
              <Typography.Text type="secondary">
                {fmtByUnit(summary.info[row.infoKey] ?? null, row.unit)}
              </Typography.Text>
            ) : null;
          case 'alloc': {
            let sum = 0;
            for (const a of allocByBlock.get(row.blockId)?.byDate.values() ?? []) sum += a.tonnes;
            return fmtTonnes(sum);
          }
          case 'section':
            return null;
        }
      },
    };
    return [label, ...dayCols, total];
  }, [
    days,
    targets,
    results,
    summary,
    allocByBlock,
    colors,
    onTargetDone,
    applyToAll,
    showAlloc,
    userInputs,
  ]);

  if (days.length === 0) return <Empty description={t('schedule.empty')} />;

  const focused = layout.leftCollapsed && layout.rightCollapsed;

  return (
    <>
      {summary && (
        <ScheduleSummary
          summary={summary}
          descriptors={ROW_DESCRIPTORS}
          days={days.length}
          blocksUsed={allocByBlock.size}
          stale={stale}
        />
      )}
      <Space wrap size={8} className={styles.gridToolbar}>
        <Space.Compact>
          <Tooltip title={t('grid.undo')}>
            <Button size="small" disabled={!canUndo} onClick={undo} aria-label={t('grid.undo')}>
              ↶
            </Button>
          </Tooltip>
          <Tooltip title={t('grid.redo')}>
            <Button size="small" disabled={!canRedo} onClick={redo} aria-label={t('grid.redo')}>
              ↷
            </Button>
          </Tooltip>
        </Space.Compact>
        {results && (
          <Checkbox checked={showInfo} onChange={(e) => setShowInfo(e.target.checked)}>
            {t('grid.infoRows')}
          </Checkbox>
        )}
        {results && (
          <Button size="small" aria-pressed={showCharts} onClick={() => setShowCharts((v) => !v)}>
            {showCharts ? t('chart.hide') : t('chart.show')}
          </Button>
        )}
        {wide && (
          <Button
            size="small"
            aria-pressed={focused}
            onClick={() => setLayout({ leftCollapsed: !focused, rightCollapsed: !focused })}
          >
            {focused ? t('grid.unfocus') : t('grid.focus')}
          </Button>
        )}
        <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{t('grid.help')}</span>}>
          <Typography.Text type="secondary" className={styles.helpLink} tabIndex={0}>
            {t('grid.helpLabel')}
          </Typography.Text>
        </Tooltip>
      </Space>
      <div
        ref={containerRef}
        className={styles.gridContainer}
        onKeyDown={onKeyDown}
        onCopy={onCopy}
        onPaste={onPaste}
      >
        <Table<TableRow>
          size="small"
          bordered
          rowKey="key"
          pagination={false}
          dataSource={rows}
          columns={columns}
          components={TABLE_COMPONENTS}
          onRow={() => ({ role: 'row' }) as HTMLAttributes<HTMLElement>}
          scroll={{ x: LABEL_WIDTH + days.length * DAY_COL_WIDTH + TOTAL_WIDTH }}
          sticky={STICKY_HEADER}
        />
      </div>
      {results && showCharts && (
        <Suspense fallback={<Spin style={{ display: 'block', margin: 24 }} />}>
          <ScheduleCharts days={days} results={results} />
        </Suspense>
      )}
      <DayAllocationDrawer date={drawerDate} onClose={() => setDrawerDate(null)} />
      <DayExceptionModal target={exception} onClose={() => setException(null)} />
      <PasteProblemsModal problems={pasteProblems} onClose={() => setPasteProblems(null)} />
    </>
  );
}

const MAX_LISTED = 12;

function PasteProblemsModal({
  problems,
  onClose,
}: {
  problems: PasteProblem[] | null;
  onClose: () => void;
}) {
  const fmtDate = (d: IsoDate) => fromIso(d).format('DD.MM.YYYY');
  const text = (p: PasteProblem) => {
    switch (p.kind) {
      case 'outside':
        return t('paste.outside');
      case 'readonly':
        return t('paste.readonly', { row: p.row, date: fmtDate(p.date) });
      case 'nan':
        return t('paste.nan', { row: p.row, date: fmtDate(p.date), text: p.text });
      case 'range':
        return t('paste.range', {
          row: p.row,
          date: fmtDate(p.date),
          value: p.value,
          min: p.min,
          max: p.max,
        });
    }
  };
  return (
    <Modal
      open={problems !== null}
      title={t('paste.title')}
      onCancel={onClose}
      onOk={onClose}
      cancelButtonProps={{ style: { display: 'none' } }}
    >
      <Typography.Paragraph>{t('paste.intro')}</Typography.Paragraph>
      <ul className={styles.problemList}>
        {problems?.slice(0, MAX_LISTED).map((p, i) => (
          <li key={i}>{text(p)}</li>
        ))}
      </ul>
      {problems && problems.length > MAX_LISTED && (
        <Typography.Text type="secondary">
          {t('paste.more', { count: problems.length - MAX_LISTED })}
        </Typography.Text>
      )}
    </Modal>
  );
}
