import { useMemo } from 'react';
import { Button, Collapse, Drawer, Empty, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { t, unit } from '../../shared/i18n/t';
import { fmtTonnes } from '../../shared/format';
import { useAppStore } from '../../store';
import type { AcceptedEntry, BlockId } from '../../types/domain';
import { fromIso } from '../calendar';
import { downloadBlob } from '../export';
import { useUndoLast } from './useUndoLast';

const fmtDate = (d: string) => fromIso(d).format('DD.MM.YYYY');

interface DetailRow {
  id: BlockId;
  before: number;
  taken: number;
}

const rowsOf = (h: AcceptedEntry): DetailRow[] =>
  Object.keys(h.taken)
    .sort()
    .map((id) => ({ id, before: h.before[id] ?? 0, taken: h.taken[id] ?? 0 }));

/** One entry as CSV (UTF-8 with BOM, comma-delimited, dot decimals). */
function exportEntry(h: AcceptedEntry) {
  const plan = h.kind !== 'actuals';
  const head = [t('export.block'), `${t('accept.before')}, t`, `${t('accept.taken')}, t`];
  if (plan) head.push(`${t('accept.after')}, t`);
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [head.map(quote).join(',')];
  for (const r of rowsOf(h)) {
    const cells = [r.id, String(r.before), String(r.taken)];
    if (plan) cells.push(String(Math.max(r.before - r.taken, 0)));
    lines.push(cells.map(quote).join(','));
  }
  const name = `${plan ? 'pitflow-accepted' : 'pitflow-actuals'}_${h.range[0]}_${h.range[1]}.csv`;
  downloadBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }), name);
}

/**
 * History of accepted schedules and actuals imports, newest first, with the per-block change.
 * Only the newest entry can be undone (the store keeps a stack); undo restores the balances.
 */
export function HistoryDrawer() {
  const open = useAppStore((s) => s.historyOpen);
  const setOpen = useAppStore((s) => s.setHistoryOpen);
  const history = useAppStore((s) => s.history);
  const undo = useUndoLast();

  const items = useMemo(
    () =>
      history.map((h, i) => {
        const rows = rowsOf(h);
        const tonnes = rows.reduce((s, r) => s + r.taken, 0);
        const plan = h.kind !== 'actuals';
        return {
          key: h.id,
          label: (
            <Space wrap size={[8, 0]}>
              <Tag color={plan ? 'gold' : 'blue'} bordered={false}>
                {t(plan ? 'history.kind.plan' : 'history.kind.actuals')}
              </Tag>
              <Typography.Text strong>
                {fmtDate(h.range[0])} – {fmtDate(h.range[1])}
              </Typography.Text>
              <Typography.Text type="secondary">
                {t('history.detail', {
                  when: dayjs(h.acceptedAt).format('DD.MM.YYYY HH:mm'),
                  tonnes: fmtTonnes(tonnes),
                  blocks: rows.length,
                })}
              </Typography.Text>
              {i === 0 && (
                <Tag bordered={false} color="default">
                  {t('history.latest')}
                </Tag>
              )}
            </Space>
          ),
          children: (
            <>
              <Space style={{ marginBottom: 8 }} wrap>
                <Button size="small" onClick={() => exportEntry(h)}>
                  {t('history.export')}
                </Button>
                {i === 0 && (
                  <Popconfirm
                    title={undo.title}
                    description={undo.description}
                    okText={undo.buttonText}
                    cancelText={t('common.cancel')}
                    onConfirm={undo.onUndo}
                  >
                    <Button size="small" danger>
                      {undo.buttonText}
                    </Button>
                  </Popconfirm>
                )}
                {i > 0 && (
                  <Typography.Text type="secondary">{t('history.onlyLatest')}</Typography.Text>
                )}
              </Space>
              <Table<DetailRow>
                size="small"
                rowKey="id"
                pagination={rows.length > 30 ? { pageSize: 30, size: 'small' } : false}
                dataSource={rows}
                columns={[
                  { title: t('export.block'), dataIndex: 'id' },
                  {
                    title: `${t('accept.before')} (${unit('t')})`,
                    dataIndex: 'before',
                    align: 'right',
                    render: (v: number) => fmtTonnes(v),
                  },
                  {
                    title: `${t(plan ? 'accept.taken' : 'history.actualTaken')} (${unit('t')})`,
                    dataIndex: 'taken',
                    align: 'right',
                    render: (v: number) => `−${fmtTonnes(v)}`,
                  },
                  // Actuals entries also recalculate stock and grades: "after" is not before − taken.
                  ...(plan
                    ? [
                        {
                          title: `${t('accept.after')} (${unit('t')})`,
                          key: 'after',
                          align: 'right' as const,
                          render: (_: unknown, r: DetailRow) =>
                            fmtTonnes(Math.max(r.before - r.taken, 0)),
                        },
                      ]
                    : []),
                ]}
              />
            </>
          ),
        };
      }),
    [history, undo],
  );

  return (
    <Drawer
      open={open}
      onClose={() => setOpen(false)}
      width="min(720px, 96vw)"
      title={t('history.title')}
    >
      <Typography.Paragraph type="secondary">{t('history.hint')}</Typography.Paragraph>
      {items.length === 0 ? (
        <Empty description={t('history.empty')} />
      ) : (
        <Collapse items={items} defaultActiveKey={[items[0]?.key ?? '']} />
      )}
    </Drawer>
  );
}
