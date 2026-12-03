import { Alert, Space, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { t, unit } from '../../shared/i18n/t';
import { fmtInt, fmtOneDecimal, fmtTonnes } from '../../shared/format';
import { MONTHS } from './defaults';
import { ceilTrucks, monthNames } from './labels';
import type { PlaceMonth, TruckCalcResult } from './results';

interface PlaceRow {
  place: string;
  months: PlaceMonth[];
}

const months = Array.from({ length: MONTHS }, (_, m) => m);

/** A month at a place is short when it has tonnes and fewer machines than needed. */
const placeShort = (c: PlaceMonth): boolean =>
  c.tonnes > 0 && (c.placed === 0 || c.capacity < c.tonnes - 1e-6);

/** Excavators needed vs placed per loading place and month. */
export function ExcavatorCheck({ result }: { result: TruckCalcResult }) {
  const names = monthNames();
  const rows: PlaceRow[] = Object.entries(result.byPlace)
    .filter(([, ms]) => ms.some((c) => c.tonnes > 0 || c.placed > 0))
    .map(([place, ms]) => ({ place, months: ms }));
  const shortCells = rows.reduce((a, r) => a + r.months.filter(placeShort).length, 0);
  // Before any machine is placed the check has nothing to say: every place would be short.
  const anyPlaced = rows.some((r) => r.months.some((c) => c.placed > 0));

  const columns: ColumnsType<PlaceRow> = [
    {
      title: t('trucks.flows.col.place'),
      key: 'place',
      fixed: 'left',
      width: 220,
      render: (_, r) => <Typography.Text strong>{r.place}</Typography.Text>,
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      align: 'center' as const,
      width: 90,
      render: (_: unknown, r: PlaceRow) => {
        const c = r.months[m];
        if (!c || (c.tonnes <= 0 && c.placed === 0)) {
          return <Typography.Text type="secondary">—</Typography.Text>;
        }
        const need = c.required === null ? null : ceilTrucks(c.required);
        const short = placeShort(c);
        return (
          <Tooltip
            title={
              <div>
                <div>
                  {t('trucks.excCheck.tonnes', { tonnes: fmtTonnes(c.tonnes), unit: unit('t') })}
                </div>
                <div>
                  {t('trucks.excCheck.capacity', {
                    tonnes: fmtTonnes(c.capacity),
                    unit: unit('t'),
                  })}
                </div>
                {c.capacity > 0 && (
                  <div>
                    {t('trucks.excCheck.load', {
                      percent: fmtOneDecimal((c.tonnes / c.capacity) * 100),
                    })}
                  </div>
                )}
                {c.required !== null && (
                  <div>{t('trucks.excCheck.required', { count: fmtOneDecimal(c.required) })}</div>
                )}
              </div>
            }
          >
            <Space size={4}>
              <Typography.Text strong type={short ? 'danger' : undefined}>
                {need === null ? '?' : fmtInt(need)}
              </Typography.Text>
              <Typography.Text type="secondary">/ {fmtInt(c.placed)}</Typography.Text>
              {short && need !== null && need > c.placed && (
                <Tag color="error" style={{ marginInlineEnd: 0 }}>
                  +{fmtInt(need - c.placed)}
                </Tag>
              )}
            </Space>
          </Tooltip>
        );
      },
    })),
  ];

  return (
    <Space direction="vertical" size="small" style={{ width: '100%' }}>
      <Typography.Title level={5} style={{ marginBottom: 0 }}>
        {t('trucks.excCheck.title')}
      </Typography.Title>
      <Typography.Text type="secondary">{t('trucks.excCheck.legend')}</Typography.Text>
      {!anyPlaced ? (
        <Alert type="info" showIcon message={t('trucks.excCheck.nonePlaced')} />
      ) : shortCells > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={t('trucks.excCheck.short', { count: shortCells })}
        />
      ) : (
        rows.length > 0 && <Alert type="success" showIcon message={t('trucks.excCheck.ok')} />
      )}
      {anyPlaced && (
        <Table<PlaceRow>
          size="small"
          bordered
          rowKey="place"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={rows}
          columns={columns}
        />
      )}
    </Space>
  );
}
