import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Popconfirm,
  Popover,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { BUILTIN_PLACEMENT_NAME } from './builtinPlacement';
import { MONTHS } from './defaults';
import { monthName, monthNames } from './labels';
import { PlacementCellEditor } from './PlacementCellEditor';
import { applyPlacement } from './placement';
import { placeChoices } from './places';
import { useTruckFiles } from './useTruckCalc';

interface Row {
  place: string;
  /** Machines per month, one per line, e.g. "PC 3000\n2× PC 1250". */
  months: string[];
}

const months = Array.from({ length: MONTHS }, (_, m) => m);

/** The excavator placement plan: its file, the machines by place and month, and what is missing. */
export function PlacementCard() {
  const plan = useAppStore((s) => s.trucks.placementPlan);
  const source = useAppStore((s) => s.trucks.sources.placement);
  const units = useAppStore((s) => s.trucks.excavatorUnits);
  const models = useAppStore((s) => s.trucks.excavators);
  const applyPlan = useAppStore((s) => s.applyPlacementPlan);
  const { loading, loadPlacement, loadBuiltinPlacementPlan } = useTruckFiles();
  const flows = useAppStore((s) => s.trucks.plan?.flows);
  const builtin = source === BUILTIN_PLACEMENT_NAME;
  const edited = plan?.edited === true;
  /** Places added on the page that have no machines in the plan yet. */
  const [added, setAdded] = useState<string[]>([]);

  const applied = useMemo(
    () => (plan ? applyPlacement(plan, units, models) : null),
    [plan, units, models],
  );
  const changed =
    applied !== null &&
    units.some((u, i) => u.place.some((p, m) => p !== (applied.units[i]?.place[m] ?? null)));

  const rows = useMemo<Row[]>(() => {
    if (!plan) return [];
    const places = [...new Set([...plan.months.flat().map((e) => e.place), ...added])];
    return places.map((place) => ({
      place,
      months: months.map((m) =>
        (plan.months[m] ?? [])
          .filter((e) => e.place === place)
          .map((e) => (e.count > 1 ? `${e.count}× ${e.model}` : e.model))
          .join('\n'),
      ),
    }));
  }, [plan, added]);

  const addable = useMemo(() => {
    const { counted, other } = placeChoices(flows ?? [], units);
    const shown = new Set(rows.map((r) => r.place));
    return [...counted, ...other].filter((p) => !shown.has(p));
  }, [flows, units, rows]);

  const shortfalls = useMemo(() => {
    const byKey = new Map<string, { model: string; place: string; months: string[] }>();
    for (const s of applied?.shortfalls ?? []) {
      const key = `${s.model}\u0000${s.place}`;
      const item = byKey.get(key) ?? { model: s.model, place: s.place, months: [] };
      item.months.push(s.count > 1 ? `${monthName(s.month)} (${s.count})` : monthName(s.month));
      byKey.set(key, item);
    }
    return [...byKey.values()];
  }, [applied]);

  const columns: ColumnsType<Row> = [
    {
      title: t('trucks.placement.col.place'),
      dataIndex: 'place',
      fixed: 'left',
      width: 170,
    },
    ...monthNames().map((name, m) => ({
      title: name,
      key: `m${m}`,
      width: 100,
      render: (_: unknown, r: Row) => (
        <Popover
          trigger="click"
          placement="bottom"
          title={`${r.place} — ${monthName(m)}`}
          content={<PlacementCellEditor month={m} place={r.place} />}
        >
          <div style={{ cursor: 'pointer', minHeight: 20 }} title={t('trucks.placement.cell.hint')}>
            <Typography.Text style={{ fontSize: 12, whiteSpace: 'pre-line' }}>
              {r.months[m] || '—'}
            </Typography.Text>
          </div>
        </Popover>
      ),
    })),
  ];

  return (
    <Card
      size="small"
      title={t('trucks.placement.title')}
      extra={
        <Space wrap size="small">
          <Upload
            accept=".pptx"
            showUploadList={false}
            beforeUpload={(f) => {
              void loadPlacement(f);
              return false;
            }}
          >
            <Button size="small" loading={loading === 'placement'}>
              {t('trucks.placement.upload')}
            </Button>
          </Upload>
          {(!builtin || edited) && (
            <Popconfirm
              title={t('trucks.placement.useBuiltinConfirm')}
              onConfirm={() => void loadBuiltinPlacementPlan()}
            >
              <Button size="small">{t('trucks.placement.useBuiltin')}</Button>
            </Popconfirm>
          )}
          <Popconfirm
            title={t('trucks.placement.applyConfirm')}
            onConfirm={applyPlan}
            disabled={!plan}
          >
            <Button size="small" type={changed ? 'primary' : 'default'} disabled={!plan}>
              {t('trucks.placement.apply')}
            </Button>
          </Popconfirm>
        </Space>
      }
    >
      <Space direction="vertical" size="small" style={{ width: '100%' }}>
        {plan ? (
          <Typography.Text type="secondary">
            {t('trucks.placement.file', { name: source ?? '' })}
            {builtin && <Tag style={{ marginLeft: 8 }}>{t('trucks.placement.builtinTag')}</Tag>}
            {plan.year !== null && ` · ${t('trucks.placement.year', { year: plan.year })}`}
            {edited && (
              <Tag color="blue" style={{ marginLeft: 8 }}>
                {t('trucks.placement.edited')}
              </Tag>
            )}
            {changed && (
              <Tag color="orange" style={{ marginLeft: 8 }}>
                {t('trucks.placement.changed')}
              </Tag>
            )}
          </Typography.Text>
        ) : (
          <Typography.Text type="secondary">{t('trucks.placement.none')}</Typography.Text>
        )}
        {shortfalls.length > 0 && (
          <Alert
            type="warning"
            showIcon
            message={t('trucks.placement.shortfall')}
            description={
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {shortfalls.map((s) => (
                  <li key={`${s.model}-${s.place}`}>
                    {t('trucks.placement.shortfallItem', {
                      model: s.model,
                      place: s.place,
                      months: s.months.join(', '),
                    })}
                  </li>
                ))}
              </ul>
            }
          />
        )}
        {plan && (
          <>
            <Table<Row>
              size="small"
              rowKey="place"
              pagination={false}
              dataSource={rows}
              columns={columns}
              scroll={{ x: 'max-content' }}
            />
            <Space size="small" wrap>
              <Typography.Text type="secondary">{t('trucks.placement.cell.hint')}</Typography.Text>
              {addable.length > 0 && (
                <Select
                  size="small"
                  style={{ width: 260 }}
                  placeholder={t('trucks.placement.addPlace')}
                  value={null}
                  options={addable.map((p) => ({ value: p, label: p }))}
                  onChange={(p: string) => setAdded((list) => [...list, p])}
                />
              )}
            </Space>
          </>
        )}
      </Space>
    </Card>
  );
}
