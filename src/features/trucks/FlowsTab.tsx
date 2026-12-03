import { Alert, InputNumber, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { HaulFlow, TruckUse } from '../../types/domain';
import { TRUCK_USES } from '../../types/domain';
import { t, unit } from '../../shared/i18n/t';
import { fmtNumber, fmtTonnes } from '../../shared/format';
import { useAppStore } from '../../store';
import { MONTHS } from './defaults';
import { USE_COLOR, monthNames, workLabel } from './labels';
import { PlaceInput } from './PlaceInput';
import { flowPlaces } from './places';

const months = Array.from({ length: MONTHS }, (_, m) => m);
const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);

/** Haulage flows of the year plan: work type, counted or not, monthly tonnes and distance. */
export function FlowsTab() {
  const plan = useAppStore((s) => s.trucks.plan);
  const updateFlow = useAppStore((s) => s.updateFlow);
  if (!plan) return null;
  const places = flowPlaces(plan.flows);
  const counted = sum(plan.flows.filter((f) => f.included).map((f) => sum(f.tonnes)));

  const columns: ColumnsType<HaulFlow> = [
    {
      title: t('trucks.detail.flow'),
      key: 'name',
      render: (_, f) => (
        <Space direction="vertical" size={0}>
          <Typography.Text type={f.included ? undefined : 'secondary'}>
            {f.name}{' '}
            {f.contractor && (
              <Tag style={{ marginInlineStart: 4 }}>{t('trucks.flows.contractor')}</Tag>
            )}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {f.section}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title={t('trucks.flows.place.help')}>
          <span>{t('trucks.flows.col.place')}</span>
        </Tooltip>
      ),
      key: 'place',
      width: 220,
      render: (_, f) => (
        <PlaceInput
          value={f.place}
          places={places}
          onChange={(place) => updateFlow(f.id, { place })}
        />
      ),
    },
    {
      title: t('trucks.flows.col.category'),
      key: 'category',
      width: 190,
      render: (_, f) => (
        <Select<TruckUse>
          size="small"
          style={{ width: 170 }}
          value={f.category}
          onChange={(category) => updateFlow(f.id, { category })}
          options={TRUCK_USES.map((u) => ({
            value: u,
            label: <Tag color={USE_COLOR[u]}>{workLabel(u)}</Tag>,
          }))}
        />
      ),
    },
    {
      title: t('trucks.flows.col.included'),
      key: 'included',
      width: 100,
      align: 'center',
      render: (_, f) => (
        <Switch
          size="small"
          checked={f.included}
          onChange={(included) => updateFlow(f.id, { included })}
        />
      ),
    },
    {
      title: `${t('trucks.total')}, ${unit('t')}`,
      key: 'total',
      align: 'right',
      width: 130,
      render: (_, f) => fmtTonnes(sum(f.tonnes)),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('trucks.flows.hint')} />
      <Typography.Text strong>
        {t('trucks.flows.totalIncluded', { tonnes: fmtTonnes(counted) })}
      </Typography.Text>
      <Table<HaulFlow>
        size="small"
        bordered
        rowKey="id"
        pagination={false}
        dataSource={plan.flows}
        columns={columns}
        expandable={{ expandedRowRender: (f) => <FlowMonths flow={f} /> }}
      />
    </Space>
  );
}

/** Editable tonnes and distance per month of one flow. */
function FlowMonths({ flow }: { flow: HaulFlow }) {
  const setFlowValue = useAppStore((s) => s.setFlowValue);
  const names = monthNames();
  const rows: Array<{ key: 'tonnes' | 'distanceKm'; label: string }> = [
    { key: 'tonnes', label: `${t('trucks.flows.tonnes')}, ${unit('t')}` },
    { key: 'distanceKm', label: `${t('trucks.flows.distance')}, ${unit('km')}` },
  ];
  return (
    <Table
      size="small"
      rowKey="key"
      pagination={false}
      scroll={{ x: 'max-content' }}
      dataSource={rows}
      columns={[
        { title: '', dataIndex: 'label', key: 'label', fixed: 'left', width: 140 },
        ...months.map((m) => ({
          title: names[m],
          key: `m${m}`,
          width: 100,
          render: (_: unknown, r: (typeof rows)[number]) => (
            <InputNumber
              size="small"
              min={0}
              controls={false}
              step={r.key === 'tonnes' ? 1000 : 0.1}
              value={flow[r.key][m]}
              formatter={(v) => (r.key === 'tonnes' ? fmtTonnes(Number(v)) : fmtNumber(Number(v)))}
              parser={(v) => Number((v ?? '').replace(/[,\s]/g, ''))}
              onChange={(v) => v !== null && setFlowValue(flow.id, r.key, m, v)}
              style={{ width: 92 }}
            />
          ),
        })),
      ]}
    />
  );
}
