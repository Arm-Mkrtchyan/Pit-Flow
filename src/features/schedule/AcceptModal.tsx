import { useMemo, useState } from 'react';
import { Alert, App, Descriptions, Modal, Table, Tag, Typography } from 'antd';
import { t, unit } from '../../shared/i18n/t';
import { fmtTonnes } from '../../shared/format';
import { planAcceptance, useAppStore, type AcceptanceRow } from '../../store';
import { fromIso } from '../calendar';
import { useIsStale } from './useIsStale';

interface Props {
  open: boolean;
  onClose: () => void;
}

const fmtDate = (d: string) => fromIso(d).format('DD.MM.YYYY');

/**
 * Preview of accepting the schedule: remaining stock per block before, extracted, after, and
 * totals — computed by planAcceptance, the same function the acceptance itself uses.
 */
export function AcceptModal({ open, onClose }: Props) {
  const { message } = App.useApp();
  const schedule = useAppStore((s) => s.solution.schedule);
  const inputs = useAppStore((s) => s.userInputs);
  const accept = useAppStore((s) => s.acceptSchedule);
  const stale = useIsStale();
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => planAcceptance(schedule, inputs), [schedule, inputs]);

  const onOk = () => {
    if (busy) return;
    setBusy(true);
    const r = accept();
    setBusy(false);
    if (r.ok) {
      void message.success(t('accept.done', { blocks: Object.keys(r.entry.taken).length }));
      onClose();
    } else void message.error(t(`accept.error.${r.reason}`));
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={onOk}
      okText={t('accept.confirmButton')}
      cancelText={t('common.cancel')}
      okButtonProps={{ disabled: !plan.ok || stale || busy, loading: busy }}
      title={t('accept.confirmTitle')}
      width={720}
      destroyOnHidden
    >
      {!plan.ok ? (
        <Alert type="error" showIcon message={t(`accept.error.${plan.reason}`)} />
      ) : stale ? (
        <Alert type="warning" showIcon message={t('accept.staleHint')} />
      ) : (
        <>
          <Descriptions size="small" column={3} style={{ marginBottom: 12 }}>
            <Descriptions.Item label={t('accept.period')}>
              {fmtDate(plan.range[0])} – {fmtDate(plan.range[1])}
            </Descriptions.Item>
            <Descriptions.Item label={t('accept.blocks')}>{plan.rows.length}</Descriptions.Item>
            <Descriptions.Item label={t('accept.extracted')}>
              {fmtTonnes(plan.totals.taken)} {unit('t')}
            </Descriptions.Item>
          </Descriptions>
          <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('accept.effect')} />
          {plan.rows.some((r) => r.clamped) && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message={t('accept.clamped', {
                blocks: plan.rows
                  .filter((r) => r.clamped)
                  .map((r) => r.id)
                  .join(', '),
              })}
            />
          )}
          {plan.missing.length > 0 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message={t('accept.missing', { blocks: plan.missing.join(', ') })}
            />
          )}
          <Table<AcceptanceRow>
            size="small"
            rowKey="id"
            pagination={false}
            scroll={{ y: 320 }}
            dataSource={plan.rows}
            columns={[
              { title: t('export.block'), dataIndex: 'id' },
              {
                title: `${t('accept.before')} (${unit('t')})`,
                dataIndex: 'before',
                align: 'right',
                render: (v: number) => fmtTonnes(v),
              },
              {
                title: `${t('accept.taken')} (${unit('t')})`,
                dataIndex: 'taken',
                align: 'right',
                render: (v: number) => `−${fmtTonnes(v)}`,
              },
              {
                title: `${t('accept.after')} (${unit('t')})`,
                align: 'right',
                render: (_, r) => (
                  <span>
                    {r.after <= 0 && (
                      <Tag bordered={false} style={{ marginInlineEnd: 4 }}>
                        {t('blocks.status.exhausted')}
                      </Tag>
                    )}
                    <strong>{fmtTonnes(r.after)}</strong>
                  </span>
                ),
              },
            ]}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}>
                    <Typography.Text strong>{t('drawer.total')}</Typography.Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={1} align="right">
                    {fmtTonnes(plan.totals.before)}
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={2} align="right">
                    −{fmtTonnes(plan.totals.taken)}
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">
                    <strong>{fmtTonnes(plan.totals.after)}</strong>
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </>
      )}
    </Modal>
  );
}
