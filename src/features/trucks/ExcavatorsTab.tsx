import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Excavator, ExcavatorUnit } from '../../types/domain';
import { t, unit } from '../../shared/i18n/t';
import { fmtInt, fmtOneDecimal } from '../../shared/format';
import { useAppStore } from '../../store';
import { excavatorRate } from './calc';
import { MONTHS, validSettings } from './defaults';
import { InputSmallText } from './InputSmallText';
import { monthNames } from './labels';
import { PlacementCard } from './PlacementCard';
import { placeChoices } from './places';
import { SetAllButton } from './SetAllButton';

type Field = 'place' | 'ktg' | 'kio';
interface Row {
  key: string;
  unit: ExcavatorUnit;
  field: Field;
}

const ALL = '__all__';
const NONE = '__none__';
const NOWHERE = '__nowhere__';
const months = Array.from({ length: MONTHS }, (_, m) => m);

/** Excavator models and machines: where each machine works each month, КТГ and КИО. */
export function ExcavatorsTab() {
  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('trucks.excTab.hint')} />
      <PlacementCard />
      <UnitsTable />
      <ModelsCard />
    </Space>
  );
}

/** Options of the place selects: counted places, other places, places no flow has any more. */
function usePlaceOptions() {
  const flows = useAppStore((s) => s.trucks.plan?.flows);
  const units = useAppStore((s) => s.trucks.excavatorUnits);
  return useMemo(() => {
    const { counted, other, unknown } = placeChoices(flows ?? [], units);
    const opts = (list: string[]) => list.map((p) => ({ value: p, label: p }));
    return {
      unknown: new Set(unknown),
      options: [
        { label: t('trucks.excTab.places.counted'), options: opts(counted) },
        ...(other.length > 0
          ? [{ label: t('trucks.excTab.places.other'), options: opts(other) }]
          : []),
        ...(unknown.length > 0
          ? [{ label: t('trucks.excTab.places.unknown'), options: opts(unknown) }]
          : []),
      ],
    };
  }, [flows, units]);
}

function UnitsTable() {
  const units = useAppStore((s) => s.trucks.excavatorUnits);
  const models = useAppStore((s) => s.trucks.excavators);
  const hasPlan = useAppStore((s) => s.trucks.plan !== null);
  const addUnit = useAppStore((s) => s.addExcavatorUnit);
  const duplicateUnit = useAppStore((s) => s.duplicateExcavatorUnit);
  const removeUnit = useAppStore((s) => s.removeExcavatorUnit);
  const updateUnit = useAppStore((s) => s.updateExcavatorUnit);
  const setUnitPlace = useAppStore((s) => s.setUnitPlace);
  const setUnitCoef = useAppStore((s) => s.setUnitCoef);
  const [modelFilter, setModelFilter] = useState<string>(ALL);
  const [placeFilter, setPlaceFilter] = useState<string>(ALL);
  const { options: placeOptions, unknown } = usePlaceOptions();
  const names = monthNames();

  const modelOptions = useMemo(() => models.map((e) => ({ value: e.id, label: e.name })), [models]);
  const shown = useMemo(
    () =>
      units.filter(
        (u) =>
          (modelFilter === ALL ||
            (modelFilter === NONE ? u.modelId === null : u.modelId === modelFilter)) &&
          (placeFilter === ALL ||
            (placeFilter === NOWHERE
              ? u.place.every((p) => p === null)
              : u.place.includes(placeFilter))),
      ),
    [units, modelFilter, placeFilter],
  );
  const rows = useMemo<Row[]>(
    () =>
      shown.flatMap((u) =>
        (['place', 'ktg', 'kio'] as const).map((field) => ({
          key: `${u.id}:${field}`,
          unit: u,
          field,
        })),
      ),
    [shown],
  );
  const notPlaced = units.filter((u) => u.place.every((p) => p === null)).length;
  /** Machine-level cells span its three rows. */
  const span = (r: Row) => ({ rowSpan: r.field === 'place' ? 3 : 0 });
  const label: Record<Field, string> = {
    place: t('trucks.excTab.place'),
    ktg: t('trucks.ktg'),
    kio: t('trucks.kio'),
  };

  const columns: ColumnsType<Row> = [
    {
      title: t('trucks.excTab.col.model'),
      key: 'model',
      fixed: 'left',
      width: 150,
      onCell: span,
      render: (_, { unit: u }) => (
        <Select
          size="small"
          style={{ width: '100%' }}
          status={u.modelId === null ? 'error' : undefined}
          placeholder={t('trucks.excTab.noModel')}
          value={u.modelId ?? undefined}
          options={modelOptions}
          onChange={(modelId: string) => updateUnit(u.id, { modelId })}
        />
      ),
    },
    {
      title: t('trucks.excTab.col.name'),
      key: 'name',
      fixed: 'left',
      width: 140,
      onCell: span,
      render: (_, { unit: u }) => (
        <InputSmallText
          value={u.name}
          width="100%"
          onChange={(name) => name && updateUnit(u.id, { name })}
        />
      ),
    },
    {
      title: '',
      key: 'field',
      fixed: 'left',
      width: 130,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{label[r.field]}</Typography.Text>
          {r.field === 'place' ? (
            <Select
              size="small"
              variant="borderless"
              style={{ width: 120, marginInlineStart: -8 }}
              popupMatchSelectWidth={false}
              placeholder={t('trucks.excTab.setAll')}
              value={null}
              options={[{ value: NOWHERE, label: t('trucks.excTab.notPlaced') }, ...placeOptions]}
              onChange={(p: string) => setUnitPlace(r.unit.id, null, p === NOWHERE ? null : p)}
            />
          ) : (
            <SetAllButton
              max={1}
              onApply={(v) => setUnitCoef(r.unit.id, r.field === 'ktg' ? 'ktg' : 'kio', null, v)}
            />
          )}
        </Space>
      ),
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      width: 96,
      render: (_: unknown, r: Row) => {
        if (r.field === 'place') {
          const place = r.unit.place[m] ?? null;
          return (
            <Tooltip title={place}>
              <Select
                size="small"
                allowClear
                style={{ width: 88 }}
                popupMatchSelectWidth={false}
                status={place !== null && unknown.has(place) ? 'error' : undefined}
                placeholder="—"
                value={place ?? undefined}
                options={placeOptions}
                onChange={(p?: string) => setUnitPlace(r.unit.id, m, p ?? null)}
                aria-label={`${r.unit.name} ${names[m]} ${label.place}`}
              />
            </Tooltip>
          );
        }
        const field = r.field;
        return (
          <InputNumber
            size="small"
            min={0}
            max={1}
            step={0.01}
            controls={false}
            precision={3}
            value={r.unit[field][m]}
            status={field === 'ktg' && (r.unit.ktg[m] ?? 0) === 0 ? 'warning' : undefined}
            onChange={(v) => v !== null && setUnitCoef(r.unit.id, field, m, v)}
            style={{ width: 80 }}
            aria-label={`${r.unit.name} ${names[m]} ${label[field]}`}
          />
        );
      },
    })),
    {
      title: '',
      key: 'actions',
      width: 120,
      onCell: span,
      render: (_, { unit: u }) => (
        <Space size={4}>
          <Button size="small" type="link" onClick={() => duplicateUnit(u.id)}>
            {t('trucks.fleet.duplicate')}
          </Button>
          <Popconfirm title={t('trucks.excTab.removeConfirm')} onConfirm={() => removeUnit(u.id)}>
            <Button size="small" type="link" danger>
              {t('trucks.fleet.remove')}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card
      size="small"
      title={t('trucks.excTab.units', { count: units.length })}
      extra={
        <Button
          size="small"
          type="primary"
          onClick={() => addUnit(modelFilter !== ALL && modelFilter !== NONE ? modelFilter : null)}
        >
          {t('trucks.excTab.add')}
        </Button>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {!hasPlan && <Alert type="warning" showIcon message={t('trucks.excTab.noPlan')} />}
        {hasPlan && notPlaced > 0 && (
          <Alert
            type="warning"
            showIcon
            message={t('trucks.excTab.notPlacedCount', { count: notPlaced })}
          />
        )}
        <Space wrap>
          <Typography.Text>{t('trucks.fleet.filter')}</Typography.Text>
          <Select
            size="small"
            style={{ width: 180 }}
            value={modelFilter}
            onChange={setModelFilter}
            options={[
              { value: ALL, label: t('trucks.excTab.allModels') },
              ...modelOptions,
              { value: NONE, label: t('trucks.excTab.noModel') },
            ]}
          />
          <Select
            size="small"
            style={{ width: 220 }}
            value={placeFilter}
            onChange={setPlaceFilter}
            popupMatchSelectWidth={false}
            options={[
              { value: ALL, label: t('trucks.excTab.allPlaces') },
              { value: NOWHERE, label: t('trucks.excTab.notPlaced') },
              ...placeOptions,
            ]}
          />
        </Space>
        <Table<Row>
          size="small"
          bordered
          rowKey="key"
          dataSource={rows}
          columns={columns}
          scroll={{ x: 'max-content' }}
          pagination={false}
        />
      </Space>
    </Card>
  );
}

/** Excavator models: bucket, number of machines and the resulting productivity. */
function ModelsCard() {
  const models = useAppStore((s) => s.trucks.excavators);
  const units = useAppStore((s) => s.trucks.excavatorUnits);
  const types = useAppStore((s) => s.trucks.types);
  const rawSettings = useAppStore((s) => s.trucks.settings);
  const addExcavator = useAppStore((s) => s.addExcavator);
  const removeExcavator = useAppStore((s) => s.removeExcavator);
  const updateExcavator = useAppStore((s) => s.updateExcavator);
  const settings = validSettings(rawSettings);
  const count = (id: string) => units.filter((u) => u.modelId === id).length;

  return (
    <Card
      size="small"
      title={t('trucks.exc.title')}
      extra={
        <Button size="small" onClick={addExcavator}>
          {t('trucks.exc.add')}
        </Button>
      }
    >
      <Table<Excavator>
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={models}
        columns={[
          {
            title: t('trucks.types.col.excavator'),
            key: 'name',
            render: (_, e) => (
              <InputSmallText
                value={e.name}
                width="180px"
                onChange={(name) => name && updateExcavator(e.id, { name })}
              />
            ),
          },
          {
            title: `${t('trucks.exc.col.bucket')}, ${unit('m³')}`,
            key: 'bucket',
            render: (_, e) => (
              <InputNumber
                size="small"
                min={0}
                step={0.1}
                controls={false}
                value={e.bucketM3}
                status={e.bucketM3 <= 0 ? 'error' : undefined}
                onChange={(v) => v !== null && updateExcavator(e.id, { bucketM3: v })}
                style={{ width: 80 }}
              />
            ),
          },
          {
            title: t('trucks.exc.col.machines'),
            key: 'machines',
            align: 'center',
            render: (_, e) => fmtInt(count(e.id)),
          },
          {
            title: (
              <Tooltip title={t('trucks.exc.rate.help')}>
                <span>{`${t('trucks.exc.col.rate')}, ${unit('t/h')}`}</span>
              </Tooltip>
            ),
            key: 'rate',
            align: 'right',
            render: (_, e) => {
              const r = excavatorRate(e, types, models, settings);
              return r === null ? (
                <Tooltip title={t('trucks.exc.rate.none')}>
                  <Typography.Text type="danger">—</Typography.Text>
                </Tooltip>
              ) : (
                fmtOneDecimal(r)
              );
            },
          },
          {
            title: '',
            key: 'actions',
            width: 80,
            render: (_, e) => (
              <Popconfirm
                title={t('trucks.exc.removeConfirm')}
                onConfirm={() => removeExcavator(e.id)}
              >
                <Button size="small" type="link" danger>
                  {t('trucks.fleet.remove')}
                </Button>
              </Popconfirm>
            ),
          },
        ]}
      />
    </Card>
  );
}
