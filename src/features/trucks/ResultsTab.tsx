import { useMemo } from 'react';
import {
  Alert,
  Checkbox,
  Col,
  Empty,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { TruckType, TruckUse } from '../../types/domain';
import { t, unit } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { fmtInt, fmtOneDecimal, fmtTonnes, fmtTwoDecimals } from '../../shared/format';
import type { CalcInput } from './calc';
import { MONTHS } from './defaults';
import { USE_COLOR, ceilTrucks, monthName, monthNames, workLabel } from './labels';
import { ExcavatorCheck } from './ExcavatorCheck';
import type { FlowShortage, InputIssues, TruckCalcResult, TypeMonth } from './results';

interface Props {
  input: CalcInput;
  result: TruckCalcResult | null;
  issues: InputIssues | null;
}

interface TypeRow {
  key: string;
  type: TruckType | null;
  months: TypeMonth[];
  /** Extra trucks of this type for flows the fleet does not cover. */
  extra: number[];
}

const months = Array.from({ length: MONTHS }, (_, m) => m);

/** Result: trucks required per type and month, details per flow, and what is not covered. */
export function ResultsTab({ input, result, issues }: Props) {
  const setTruckSettings = useAppStore((s) => s.setTruckSettings);
  const flowName = useMemo(
    () => new Map(input.plan.flows.map((f) => [f.id, f.name])),
    [input.plan.flows],
  );
  const flowUse = useMemo(
    () => new Map(input.plan.flows.map((f) => [f.id, f.category])),
    [input.plan.flows],
  );
  const typeName = useMemo(() => new Map(input.types.map((k) => [k.id, k.name])), [input.types]);

  const rows = useMemo<TypeRow[]>(() => {
    if (!result) return [];
    return input.types
      .map((type) => {
        const extra = months.map((m) =>
          result.shortages
            .filter((s) => s.month === m && s.typeId === type.id)
            .reduce((a, s) => a + (s.extraTrucks ?? 0), 0),
        );
        return { key: type.id, type, months: result.byType[type.id] ?? [], extra };
      })
      .filter(
        (r) =>
          r.months.some((c) => c.available > 0 || c.required > 0) || r.extra.some((e) => e > 0),
      );
  }, [input.types, result]);

  const totals = useMemo(
    () =>
      months.map((m) =>
        rows.reduce(
          (a, r) => ({
            required: a.required + ceilTrucks(r.months[m]?.required ?? 0) + (r.extra[m] ?? 0),
            available: a.available + (r.months[m]?.available ?? 0),
          }),
          { required: 0, available: 0 },
        ),
      ),
    [rows],
  );

  if (!result) return <Empty description={t('trucks.calculating')} />;

  const names = monthNames();
  const peak = Math.max(...totals.map((x) => x.required));
  const peakMonth = totals.findIndex((x) => x.required === peak);
  const shortMonths = new Set(result.shortages.map((s) => s.month)).size;

  const columns: ColumnsType<TypeRow> = [
    {
      title: t('trucks.col.type'),
      key: 'type',
      fixed: 'left',
      width: 150,
      render: (_, r) =>
        r.type ? (
          <Space direction="vertical" size={0}>
            <Typography.Text strong>{r.type.name}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              {r.type.uses.map(workLabel).join(' · ')}
              {r.type.backupUses.length > 0 &&
                ` · ${t('trucks.backup.short', { uses: r.type.backupUses.map(workLabel).join(', ') })}`}
            </Typography.Text>
          </Space>
        ) : (
          <Typography.Text strong>{t('trucks.total')}</Typography.Text>
        ),
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      align: 'center' as const,
      width: 84,
      render: (_: unknown, r: TypeRow) => {
        if (!r.type) {
          const tot = totals[m];
          return (
            <Typography.Text strong>
              {tot?.required ?? 0} / {tot?.available ?? 0}
            </Typography.Text>
          );
        }
        const c = r.months[m];
        const req = ceilTrucks(c?.required ?? 0);
        const extra = r.extra[m] ?? 0;
        return (
          <Tooltip
            title={t('trucks.cell.tip', {
              exact: fmtOneDecimal(c?.required ?? 0),
              available: c?.available ?? 0,
              ktg: fmtTwoDecimals(c?.ktg),
              kio: fmtTwoDecimals(c?.kio),
            })}
          >
            <span style={{ whiteSpace: 'nowrap' }}>
              <Typography.Text type={req === 0 ? 'secondary' : undefined} strong={req > 0}>
                {req}
              </Typography.Text>
              <Typography.Text type="secondary"> / {c?.available ?? 0}</Typography.Text>
              {extra > 0 && (
                <Tag color="red" style={{ marginInlineStart: 4, marginInlineEnd: 0 }}>
                  +{extra}
                </Tag>
              )}
            </span>
          </Tooltip>
        );
      },
    })),
    {
      title: t('trucks.col.year'),
      key: 'max',
      align: 'center',
      width: 90,
      render: (_, r) => {
        const values = r.type
          ? months.map((m) => ceilTrucks(r.months[m]?.required ?? 0) + (r.extra[m] ?? 0))
          : totals.map((x) => x.required);
        return <Typography.Text strong>{Math.max(...values)}</Typography.Text>;
      },
    },
  ];

  const shortageColumns: ColumnsType<FlowShortage> = [
    { title: t('trucks.detail.month'), key: 'm', width: 110, render: (_, s) => monthName(s.month) },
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
    {
      title: t('trucks.shortage.col.extra'),
      key: 'x',
      width: 220,
      render: (_, s) =>
        s.typeId !== null && s.extraTrucks !== null ? (
          <Tag color="red">
            {t('trucks.shortage.extra', {
              count: s.extraTrucks,
              type: typeName.get(s.typeId) ?? s.typeId,
            })}
          </Tag>
        ) : (
          <Typography.Text type="danger">{t('trucks.shortage.noType')}</Typography.Text>
        ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {issues && issues.untypedTrucks > 0 && (
        <Alert
          type="warning"
          showIcon
          message={t('trucks.warn.untyped', { count: issues.untypedTrucks })}
        />
      )}
      {issues && issues.uncoveredUses.length > 0 && (
        <Alert
          type="error"
          showIcon
          message={t('trucks.warn.uncovered', {
            uses: issues.uncoveredUses.map(workLabel).join(', '),
          })}
        />
      )}
      {issues && issues.typesWithoutExcavator.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message={t('trucks.warn.noExcavator', { types: issues.typesWithoutExcavator.join(', ') })}
        />
      )}
      <UnplacedAlert input={input} result={result} />

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Statistic title={t('trucks.kpi.peak')} value={peak} />
        </Col>
        <Col xs={12} md={6}>
          <Statistic
            title={t('trucks.kpi.peakMonth')}
            value={peakMonth >= 0 ? monthName(peakMonth) : '—'}
          />
        </Col>
        <Col xs={12} md={6}>
          <Statistic
            title={t('trucks.kpi.shortMonths')}
            value={shortMonths}
            valueStyle={shortMonths > 0 ? { color: 'var(--ant-color-error, #cf1322)' } : undefined}
          />
        </Col>
        <Col xs={12} md={6}>
          <Statistic title={t('trucks.kpi.listed')} value={fmtInt(input.fleet.length)} />
        </Col>
      </Row>

      <Space direction="vertical" size={2}>
        <Tooltip title={t('trucks.spread.help')}>
          <Checkbox
            checked={input.settings.spreadLoad}
            onChange={(e) => setTruckSettings({ spreadLoad: e.target.checked })}
          >
            {t('trucks.spread.label')}
          </Checkbox>
        </Tooltip>
        <Typography.Text type="secondary">
          {t(input.settings.spreadLoad ? 'trucks.spread.on' : 'trucks.spread.off')}{' '}
          {t('trucks.legend')}
        </Typography.Text>
      </Space>
      <Table<TypeRow>
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={[...rows, { key: '__total', type: null, months: [], extra: [] }]}
        columns={columns}
        expandable={{
          rowExpandable: (r) => r.type !== null,
          expandedRowRender: (r) => (
            <TypeDetail typeId={r.key} result={result} flowName={flowName} flowUse={flowUse} />
          ),
        }}
      />

      <Typography.Title level={5} style={{ marginBottom: 0 }}>
        {t('trucks.shortage.title')}
      </Typography.Title>
      {result.shortages.length === 0 ? (
        <Alert type="success" showIcon message={t('trucks.shortage.none')} />
      ) : (
        <Table<FlowShortage>
          size="small"
          bordered
          pagination={false}
          rowKey={(s) => `${s.month}-${s.flowId}`}
          dataSource={result.shortages}
          columns={shortageColumns}
        />
      )}

      <ExcavatorCheck result={result} />
    </Space>
  );
}

/** Flows whose loading place has no excavator, so their loading time is the model average. */
function UnplacedAlert({ input, result }: { input: CalcInput; result: TruckCalcResult }) {
  if (result.unplaced.length === 0) return null;
  const anyPlaced = input.excavatorUnits.some((u) => u.place.some((p) => p !== null));
  if (!anyPlaced) {
    return <Alert type="info" showIcon message={t('trucks.warn.noPlacement')} />;
  }
  const flows = new Map(input.plan.flows.map((f) => [f.id, f]));
  return (
    <Alert
      type="warning"
      showIcon
      message={t('trucks.warn.unplaced')}
      description={
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {result.unplaced.map((u) => (
            <li key={u.flowId}>
              <Typography.Text strong>{flows.get(u.flowId)?.place ?? ''}</Typography.Text>
              {` — ${flows.get(u.flowId)?.section ?? ''}: ${flows.get(u.flowId)?.name ?? u.flowId} — `}
              {u.months.length === MONTHS
                ? t('trucks.warn.allYear')
                : u.months.map((m) => monthName(m)).join(', ')}
            </li>
          ))}
        </ul>
      }
    />
  );
}

interface DetailRow {
  flowId: string;
  backup: boolean;
  trucks: number[];
  tph: number[];
  cycle: number[];
}

/** Flows a type works on: trucks per month, productivity and cycle in the tooltip. */
function TypeDetail({
  typeId,
  result,
  flowName,
  flowUse,
}: {
  typeId: string;
  result: TruckCalcResult;
  flowName: Map<string, string>;
  flowUse: Map<string, TruckUse>;
}) {
  const rows = useMemo(() => {
    const byFlow = new Map<string, DetailRow>();
    for (const a of result.assignments) {
      if (a.typeId !== typeId) continue;
      const row = byFlow.get(a.flowId) ?? {
        flowId: a.flowId,
        backup: a.backup,
        trucks: Array.from({ length: MONTHS }, () => 0),
        tph: Array.from({ length: MONTHS }, () => 0),
        cycle: Array.from({ length: MONTHS }, () => 0),
      };
      row.trucks[a.month] = (row.trucks[a.month] ?? 0) + a.trucks;
      row.tph[a.month] = a.tph;
      row.cycle[a.month] = a.cycleMin;
      byFlow.set(a.flowId, row);
    }
    return [...byFlow.values()];
  }, [result, typeId]);
  if (rows.length === 0)
    return <Typography.Text type="secondary">{t('trucks.detail.empty')}</Typography.Text>;
  const names = monthNames();
  return (
    <Table<DetailRow>
      size="small"
      pagination={false}
      rowKey="flowId"
      scroll={{ x: 'max-content' }}
      dataSource={rows}
      columns={[
        {
          title: t('trucks.detail.flow'),
          key: 'f',
          width: 240,
          render: (_, r) => (
            <>
              {flowName.get(r.flowId) ?? r.flowId}
              {flowUse.has(r.flowId) && (
                <Tag
                  color={USE_COLOR[flowUse.get(r.flowId) ?? 'ore']}
                  style={{ marginInlineStart: 6 }}
                >
                  {workLabel(flowUse.get(r.flowId) ?? 'ore')}
                </Tag>
              )}
              {r.backup && (
                <Tooltip title={t('trucks.types.backup.help')}>
                  <Tag color="orange" style={{ marginInlineStart: 6 }}>
                    {t('trucks.backup.tag')}
                  </Tag>
                </Tooltip>
              )}
            </>
          ),
        },
        ...months.map((m) => ({
          title: names[m],
          key: `m${m}`,
          align: 'center' as const,
          width: 70,
          render: (_: unknown, r: DetailRow) =>
            (r.trucks[m] ?? 0) > 0 ? (
              <Tooltip
                title={`${t('trucks.detail.tph')}: ${fmtInt(r.tph[m])} ${unit('t/h')} · ${t('trucks.detail.cycle')}: ${fmtOneDecimal(r.cycle[m])} ${unit('min')}`}
              >
                <span>{fmtOneDecimal(r.trucks[m])}</span>
              </Tooltip>
            ) : (
              <Typography.Text type="secondary">—</Typography.Text>
            ),
        })),
      ]}
    />
  );
}
