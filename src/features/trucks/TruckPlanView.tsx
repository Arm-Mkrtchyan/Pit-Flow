import { useMemo } from 'react';
import { Alert, Col, Empty, Row, Space, Statistic, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { FleetTruck } from '../../types/domain';
import { t, unit } from '../../shared/i18n/t';
import { fmtInt, fmtOneDecimal, fmtTonnes } from '../../shared/format';
import type { CalcInput } from './calc';
import { MONTHS } from './defaults';
import { monthName, monthNames } from './labels';
import { flowPlaces } from './places';
import type { LoaderMonth, TruckMonth, TruckPlanResult } from './truckPlan';
import type { TruckPlanState } from './useTruckCalc';

const months = Array.from({ length: MONTHS }, (_, m) => m);
const PLACE_COLORS = [
  'blue',
  'green',
  'orange',
  'purple',
  'cyan',
  'magenta',
  'gold',
  'geekblue',
  'lime',
  'volcano',
  'red',
];
const pct = (v: number) => fmtInt(v * 100);

interface TruckRow {
  key: string;
  truck: FleetTruck;
  typeName: string;
  months: TruckMonth[];
}

interface LoaderRow {
  key: string;
  name: string;
  cells: Array<LoaderMonth | undefined>;
}

/** Result by truck: the excavator and site of every truck in every month. */
export function TruckPlanView({ input, state }: { input: CalcInput; state: TruckPlanState }) {
  const { plan, running, error } = state;
  if (error) return <Alert type="error" showIcon message={t('trucks.plan.error', { error })} />;
  if (!plan) {
    return <Empty description={running ? t('trucks.plan.calculating') : t('trucks.calculating')} />;
  }
  return <PlanBody input={input} plan={plan} running={running} />;
}

function PlanBody({
  input,
  plan,
  running,
}: {
  input: CalcInput;
  plan: TruckPlanResult;
  running: boolean;
}) {
  const names = monthNames();
  const unitName = useMemo(
    () => new Map(input.excavatorUnits.map((u) => [u.id, u.name])),
    [input.excavatorUnits],
  );
  const flowName = useMemo(
    () => new Map(input.plan.flows.map((f) => [f.id, f.name])),
    [input.plan.flows],
  );
  const placeColor = useMemo(() => {
    const places = flowPlaces(input.plan.flows);
    return (place: string) => {
      const i = places.indexOf(place);
      return PLACE_COLORS[(i < 0 ? places.length : i) % PLACE_COLORS.length];
    };
  }, [input.plan.flows]);

  const rows = useMemo<TruckRow[]>(() => {
    const typeName = new Map(input.types.map((k) => [k.id, k.name]));
    const order = new Map(input.types.map((k, i) => [k.id, i]));
    return input.fleet
      .map((truck) => ({
        key: truck.id,
        truck,
        typeName: (truck.typeId !== null ? typeName.get(truck.typeId) : undefined) ?? '—',
        months: plan.trucks[truck.id] ?? [],
      }))
      .sort(
        (a, b) =>
          (order.get(a.truck.typeId ?? '') ?? 1e9) - (order.get(b.truck.typeId ?? '') ?? 1e9),
      );
  }, [input.fleet, input.types, plan]);

  const loaderRows = useMemo<LoaderRow[]>(() => {
    const byKey = new Map<string, LoaderRow>();
    for (const c of plan.loaders) {
      const key = c.loaderId ?? `@${c.place}`;
      const row = byKey.get(key) ?? {
        key,
        name:
          c.loaderId !== null
            ? (unitName.get(c.loaderId) ?? c.loaderId)
            : t('trucks.plan.loaders.unplaced', { place: c.place }),
        cells: months.map(() => undefined),
      };
      row.cells[c.month] = c;
      byKey.set(key, row);
    }
    const unitOrder = new Map(input.excavatorUnits.map((u, i) => [u.id, i]));
    return [...byKey.values()].sort(
      (a, b) => (unitOrder.get(a.key) ?? 1e9) - (unitOrder.get(b.key) ?? 1e9),
    );
  }, [plan.loaders, unitName, input.excavatorUnits]);

  const working = months.map((m) => rows.filter((r) => r.months[m]?.status === 'work').length);
  const peak = Math.max(0, ...working);
  const busy = rows.flatMap((r) => r.months.filter((c) => c.status === 'work'));
  const meanUtil =
    busy.length > 0 ? busy.reduce((a, c) => a + c.utilisation, 0) / busy.length : null;
  const moves = busy.filter((c) => c.moved).length;
  const shortMonths = new Set(plan.shortages.map((s) => s.month)).size;
  const overloaded = plan.loaders.filter((c) => c.load !== null && c.load > 1 + 1e-3);
  const timeLimit = plan.monthStatus.flatMap((s, m) => (s === 'Time limit reached' ? [m] : []));
  const failed = plan.monthStatus.flatMap((s, m) =>
    s === 'Optimal' || s === 'Empty' || s === 'Time limit reached' ? [] : [m],
  );
  const monthList = (ms: number[]) => ms.map((m) => monthName(m)).join(', ');

  const loaderLabel = (c: TruckMonth) =>
    c.loaderId !== null ? (unitName.get(c.loaderId) ?? c.loaderId) : t('trucks.plan.unplaced');

  const cellTip = (c: TruckMonth) => {
    if (c.status === 'reserve') return t('trucks.plan.tip.reserve');
    if (c.status === 'down') return t('trucks.plan.tip.down');
    if (c.status === 'noType') return t('trucks.plan.tip.noType');
    return (
      <Space direction="vertical" size={0}>
        <span>{t('trucks.plan.tip.place', { place: c.place ?? '' })}</span>
        <span>
          {c.loaderId !== null
            ? t('trucks.plan.tip.loader', { name: loaderLabel(c) })
            : t('trucks.plan.tip.loaderNone')}
        </span>
        {c.flows.map((f) => (
          <span key={f.flowId}>
            {t('trucks.plan.tip.flow', {
              flow: flowName.get(f.flowId) ?? f.flowId,
              share: pct(f.share),
              tonnes: fmtTonnes(f.tonnes),
              t: unit('t'),
              cycle: fmtOneDecimal(f.cycleMin),
              min: unit('min'),
            })}
          </span>
        ))}
        <span>{t('trucks.plan.tip.util', { util: pct(c.utilisation) })}</span>
        {c.moved && <span>{t('trucks.plan.moved')}</span>}
      </Space>
    );
  };

  const typeFilters = [...new Set(rows.map((r) => r.typeName))].map((n) => ({
    text: n,
    value: n,
  }));

  const columns: ColumnsType<TruckRow> = [
    {
      title: t('trucks.plan.col.truck'),
      key: 'truck',
      fixed: 'left',
      width: 130,
      sorter: (a, b) =>
        a.truck.garageNo.localeCompare(b.truck.garageNo, undefined, { numeric: true }),
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>
            {r.truck.garageNo || r.truck.serial || r.truck.id}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {r.typeName}
          </Typography.Text>
        </Space>
      ),
      filters: typeFilters,
      onFilter: (value, r) => r.typeName === value,
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      width: 128,
      render: (_: unknown, r: TruckRow) => {
        const c = r.months[m];
        if (!c) return null;
        let body;
        if (c.status === 'work') {
          body = (
            <Space direction="vertical" size={0} style={{ lineHeight: 1.25 }}>
              <span style={{ whiteSpace: 'nowrap' }}>
                {c.moved && <Typography.Text type="warning">↻ </Typography.Text>}
                <Tag
                  color={placeColor(c.place ?? '')}
                  bordered={false}
                  style={{ marginInlineEnd: 0 }}
                >
                  {loaderLabel(c)}
                </Tag>
              </span>
              <Typography.Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                {c.place} · {pct(c.utilisation)} %
              </Typography.Text>
            </Space>
          );
        } else {
          body = (
            <Typography.Text type={c.status === 'down' ? 'danger' : 'secondary'} italic>
              {t(`trucks.plan.${c.status}`)}
            </Typography.Text>
          );
        }
        return <Tooltip title={cellTip(c)}>{body}</Tooltip>;
      },
    })),
    {
      title: t('trucks.plan.col.months'),
      key: 'n',
      align: 'center',
      width: 80,
      render: (_, r) => r.months.filter((c) => c.status === 'work').length,
    },
  ];

  const loaderColumns: ColumnsType<LoaderRow> = [
    {
      title: t('trucks.plan.loaders.col'),
      key: 'name',
      fixed: 'left',
      width: 200,
      render: (_, r) => <Typography.Text strong>{r.name}</Typography.Text>,
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      align: 'center' as const,
      width: 90,
      render: (_: unknown, r: LoaderRow) => {
        const c = r.cells[m];
        if (!c) return <Typography.Text type="secondary">—</Typography.Text>;
        const over = c.load !== null && c.load > 1 + 1e-3;
        return (
          <Tooltip
            title={
              <span style={{ whiteSpace: 'pre-line' }}>
                {t('trucks.plan.loaders.tip', {
                  place: c.place,
                  trucks: c.trucks,
                  tonnes: fmtTonnes(c.tonnes),
                  t: unit('t'),
                  load: c.load === null ? '—' : `${pct(c.load)} %`,
                })}
              </span>
            }
          >
            <span style={{ whiteSpace: 'nowrap' }}>
              <Typography.Text strong={c.trucks > 0}>{c.trucks}</Typography.Text>
              {c.load !== null && (
                <Typography.Text type={over ? 'danger' : 'secondary'}>
                  {' · '}
                  {pct(c.load)} %
                </Typography.Text>
              )}
            </span>
          </Tooltip>
        );
      },
    })),
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Text type="secondary">{t('trucks.plan.intro')}</Typography.Text>
      {failed.length > 0 && (
        <Alert
          type="error"
          showIcon
          message={t('trucks.plan.failed', { months: monthList(failed) })}
        />
      )}
      {timeLimit.length > 0 && (
        <Alert
          type="info"
          showIcon
          message={t('trucks.plan.timeLimit', { months: monthList(timeLimit) })}
        />
      )}
      {overloaded.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message={t('trucks.plan.overload', { count: overloaded.length })}
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Statistic title={t('trucks.plan.kpi.peak')} value={peak} loading={running} />
        </Col>
        <Col xs={12} md={6}>
          <Statistic
            title={t('trucks.plan.kpi.util')}
            value={meanUtil === null ? '—' : `${pct(meanUtil)} %`}
            loading={running}
          />
        </Col>
        <Col xs={12} md={6}>
          <Statistic title={t('trucks.plan.kpi.moves')} value={moves} loading={running} />
        </Col>
        <Col xs={12} md={6}>
          <Statistic
            title={t('trucks.plan.kpi.shortMonths')}
            value={shortMonths}
            loading={running}
            valueStyle={shortMonths > 0 ? { color: 'var(--ant-color-error, #cf1322)' } : undefined}
          />
        </Col>
      </Row>

      <Typography.Text type="secondary">{t('trucks.plan.legend')}</Typography.Text>
      <Table<TruckRow>
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 'max-content', y: 640 }}
        dataSource={rows}
        columns={columns}
      />

      <Typography.Title level={5} style={{ marginBottom: 0 }}>
        {t('trucks.plan.loaders.title')}
      </Typography.Title>
      <Typography.Text type="secondary">{t('trucks.plan.loaders.legend')}</Typography.Text>
      <Table<LoaderRow>
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={loaderRows}
        columns={loaderColumns}
      />

      <Typography.Title level={5} style={{ marginBottom: 0 }}>
        {t('trucks.plan.shortage.title')}
      </Typography.Title>
      {plan.shortages.length === 0 ? (
        <Alert type="success" showIcon message={t('trucks.plan.shortage.none')} />
      ) : (
        <Table
          size="small"
          bordered
          pagination={false}
          rowKey={(s) => `${s.month}-${s.flowId}`}
          dataSource={plan.shortages}
          columns={[
            {
              title: t('trucks.detail.month'),
              key: 'm',
              width: 110,
              render: (_, s) => monthName(s.month),
            },
            {
              title: t('trucks.detail.flow'),
              key: 'f',
              render: (_, s) => flowName.get(s.flowId) ?? s.flowId,
            },
            {
              title: `${t('trucks.shortage.col.tonnes')}, ${unit('t')}`,
              key: 't',
              align: 'right',
              width: 130,
              render: (_, s) => fmtTonnes(s.tonnes),
            },
          ]}
        />
      )}
    </Space>
  );
}
