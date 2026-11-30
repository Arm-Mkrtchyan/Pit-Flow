import { useMemo } from 'react';
import { Descriptions, Drawer, Empty, Table, Tag, Typography } from 'antd';
import { t, unit } from '../../shared/i18n/t';
import { fmtByUnit, fmtDeviation, fmtGrade, fmtSignedInt, fmtTonnes } from '../../shared/format';
import { useAppStore } from '../../store';
import { effectiveBlock } from '../../shared/utils/effectiveBlock';
import type { Allocation, IsoDate, RowDescriptor, RowUnit } from '../../types/domain';
import { fromIso } from '../calendar';
import { STATUS_SYMBOL, statusText } from './statusText';
import { useStatusColors } from './useStatusColors';
import { INFO_ROWS } from './resultRows';
import { ROW_DESCRIPTORS } from './rowDescriptors';
import { useScheduleResults } from './useScheduleResults';

/** Signed difference in the row's unit (grades in % points, i.e. the same % unit). */
function signed(v: number, u: RowUnit): string {
  if (u === 't') return fmtSignedInt(v);
  const abs = fmtByUnit(Math.abs(v), u);
  // No sign when the difference rounds to zero at the shown precision.
  if (Number(abs.replace(/,/g, '')) === 0) return abs;
  return `${v > 0 ? '+' : '-'}${abs}`;
}

interface Props {
  date: IsoDate | null;
  onClose: () => void;
}

/** One day's ordered allocation (parents before children) and achieved values with reasons. */
export function DayAllocationDrawer({ date, onClose }: Props) {
  const schedule = useAppStore((s) => s.solution.schedule);
  const blocks = useAppStore((s) => s.blocks);
  const results = useScheduleResults();
  const colors = useStatusColors();
  const inputs = useAppStore((s) => s.userInputs);
  const byId = useMemo(
    () => new Map(blocks.map((b) => [b.id, effectiveBlock(b, inputs[b.id])])),
    [blocks, inputs],
  );

  const day = date ? schedule?.days.find((d) => d.date === date) : undefined;
  const result = date ? results?.get(date) : undefined;

  return (
    <Drawer
      open={date !== null}
      onClose={onClose}
      width={760}
      title={date ? t('drawer.title', { date: fromIso(date).format('dddd, DD.MM.YYYY') }) : ''}
    >
      {!day || !result ? (
        <Empty />
      ) : (
        <>
          <Typography.Title level={5} style={{ marginTop: 0 }}>
            {t('result.section')}
          </Typography.Title>
          <Table<RowDescriptor>
            size="small"
            bordered
            rowKey="key"
            pagination={false}
            dataSource={[...ROW_DESCRIPTORS]}
            onRow={(desc) => ({ style: { background: colors[result.rows[desc.key].status] } })}
            columns={[
              {
                title: t('drawer.row'),
                render: (_, desc) => `${t(desc.labelKey)} (${unit(desc.unit)})`,
              },
              {
                title: t('drawer.targetCol'),
                align: 'right',
                render: (_, desc) => (
                  <span>
                    {desc.kind === 'limit' && (
                      <Typography.Text type="secondary">≤ </Typography.Text>
                    )}
                    {fmtByUnit(result.rows[desc.key].target, desc.unit)}
                  </span>
                ),
              },
              {
                title: t('drawer.bandCol'),
                align: 'right',
                render: (_, desc) => {
                  const r = result.rows[desc.key];
                  if (desc.kind === 'limit' || !r.band) return '—';
                  return `${fmtByUnit(r.band[0], desc.unit)} – ${fmtByUnit(r.band[1], desc.unit)}`;
                },
              },
              {
                title: t('drawer.achievedCol'),
                align: 'right',
                render: (_, desc) => (
                  <strong>{fmtByUnit(result.rows[desc.key].value, desc.unit)}</strong>
                ),
              },
              {
                title: t('drawer.diffCol'),
                align: 'right',
                // Against a cap a difference says nothing: only for targets.
                render: (_, desc) => {
                  const r = result.rows[desc.key];
                  return r.value === null || desc.kind === 'limit'
                    ? '—'
                    : signed(r.value - r.target, desc.unit);
                },
              },
              {
                title: t('drawer.devCol'),
                align: 'right',
                // Relative to the target; n/a for limits and zero targets.
                render: (_, desc) => {
                  const r = result.rows[desc.key];
                  return r.deviation === null ? t('status.na') : fmtDeviation(r.deviation);
                },
              },
              {
                title: t('drawer.statusCol'),
                render: (_, desc) => {
                  const st = result.rows[desc.key].status;
                  return (
                    <span>
                      <span aria-hidden="true" style={{ fontWeight: 700 }}>
                        {STATUS_SYMBOL[st]}
                      </span>{' '}
                      {statusText(desc, st)}
                    </span>
                  );
                },
              },
            ]}
          />
          {ROW_DESCRIPTORS.some((d) => result.rows[d.key].reason) && (
            <div style={{ marginTop: 12 }}>
              <Typography.Text strong>{t('drawer.possibleCauses')}</Typography.Text>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 4 }}>
                {t('drawer.causesHint')}
              </Typography.Paragraph>
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {ROW_DESCRIPTORS.filter((d) => result.rows[d.key].reason).map((d) => (
                  <li key={d.key}>
                    <Typography.Text strong>{t(d.labelKey)}:</Typography.Text>{' '}
                    {result.rows[d.key].reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Descriptions size="small" column={3} style={{ marginTop: 12 }}>
            {INFO_ROWS.map((info) => (
              <Descriptions.Item key={info.key} label={`${t(info.labelKey)} (${unit(info.unit)})`}>
                {fmtByUnit(result.info[info.key], info.unit)}
              </Descriptions.Item>
            ))}
          </Descriptions>

          <Typography.Title level={5} style={{ marginTop: 20 }}>
            {t('drawer.allocation')}
          </Typography.Title>
          <Typography.Paragraph type="secondary">{t('drawer.orderHint')}</Typography.Paragraph>
          <Table<Allocation>
            size="small"
            rowKey="blockId"
            pagination={false}
            dataSource={day.allocations}
            columns={[
              { title: '#', width: 40, render: (_, __, i) => i + 1 },
              {
                title: t('export.block'),
                dataIndex: 'blockId',
                render: (id: string, a) => (
                  <span>
                    {id} {a.cls === 'waste' && <Tag bordered={false}>{t('class.waste')}</Tag>}
                  </span>
                ),
              },
              {
                title: `${t('drawer.tonnes')} (${unit('t')})`,
                dataIndex: 'tonnes',
                align: 'right',
                render: (v: number) => fmtTonnes(v),
              },
              {
                title: `${t('field.cu')} ${unit('%')}`,
                align: 'right',
                render: (_, a) => fmtGrade(byId.get(a.blockId)?.cu),
              },
              {
                title: `${t('field.mo')} ${unit('%')}`,
                align: 'right',
                render: (_, a) => fmtGrade(byId.get(a.blockId)?.mo),
              },
              {
                title: `${t('drawer.endBalance')} (${unit('t')})`,
                dataIndex: 'endBalance',
                align: 'right',
                render: (v: number) => fmtTonnes(v),
              },
            ]}
            summary={() => (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={2}>
                  {t('drawer.total')}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right">
                  {fmtTonnes(result.oreTonnes + result.wasteTonnes)}
                </Table.Summary.Cell>
                <Table.Summary.Cell index={3} colSpan={3} />
              </Table.Summary.Row>
            )}
          />
        </>
      )}
    </Drawer>
  );
}
