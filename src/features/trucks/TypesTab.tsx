import { useMemo } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Excavator, TruckType, TruckUse } from '../../types/domain';
import { TRUCK_USES } from '../../types/domain';
import { t, unit, type UnitCode } from '../../shared/i18n/t';
import { fmtOneDecimal, fmtTwoDecimals } from '../../shared/format';
import { useAppStore } from '../../store';
import { cycle, usableExcavators } from './calc';
import { bodyVolumeM3 } from './defaults';
import { InputSmallText } from './InputSmallText';
import { USE_COLOR, workLabel } from './labels';

type NumField = 'payloadT' | 'spotLoadMin' | 'spotDumpMin' | 'dumpMin' | 'speedKmh';

const NUM_FIELDS: Array<{ field: NumField; title: () => string; unit: UnitCode; step: number }> = [
  { field: 'payloadT', title: () => t('trucks.types.col.payload'), unit: 't', step: 1 },
  { field: 'spotLoadMin', title: () => t('trucks.types.col.spotLoad'), unit: 'min', step: 0.01 },
  { field: 'spotDumpMin', title: () => t('trucks.types.col.spotDump'), unit: 'min', step: 0.01 },
  { field: 'dumpMin', title: () => t('trucks.types.col.dump'), unit: 'min', step: 0.01 },
  { field: 'speedKmh', title: () => t('trucks.types.col.speed'), unit: 'km/h', step: 0.5 },
];

/** Truck types (productivity, allowed work and excavators) and the excavator list. */
export function TypesTab() {
  const types = useAppStore((s) => s.trucks.types);
  const excavators = useAppStore((s) => s.trucks.excavators);
  const fleet = useAppStore((s) => s.trucks.fleet);
  const addTruckType = useAppStore((s) => s.addTruckType);
  const removeTruckType = useAppStore((s) => s.removeTruckType);
  const updateTruckType = useAppStore((s) => s.updateTruckType);
  const settings = useAppStore((s) => s.trucks.settings);

  const count = useMemo(() => {
    const m = new Map<string, number>();
    for (const tr of fleet) if (tr.typeId) m.set(tr.typeId, (m.get(tr.typeId) ?? 0) + 1);
    return m;
  }, [fleet]);
  const excavatorOptions = excavators.map((e) => ({ value: e.id, label: e.name }));

  const columns: ColumnsType<TruckType> = [
    {
      title: t('trucks.types.col.name'),
      key: 'name',
      fixed: 'left',
      width: 150,
      render: (_, k) => (
        <InputSmallText
          value={k.name}
          width="100%"
          onChange={(name) => name && updateTruckType(k.id, { name })}
        />
      ),
    },
    {
      title: t('trucks.types.col.trucks'),
      key: 'count',
      align: 'center',
      width: 80,
      render: (_, k) => count.get(k.id) ?? 0,
    },
    ...NUM_FIELDS.map((f) => ({
      title: `${f.title()}, ${unit(f.unit)}`,
      key: f.field,
      width: 100,
      render: (_: unknown, k: TruckType) => (
        <InputNumber
          size="small"
          min={0}
          step={f.step}
          controls={false}
          value={k[f.field]}
          onChange={(v) => v !== null && updateTruckType(k.id, { [f.field]: v })}
          style={{ width: 80 }}
        />
      ),
    })),
    {
      title: `${t('trucks.types.col.body')}, ${unit('m³')}`,
      key: 'body',
      align: 'right',
      width: 90,
      render: (_, k) => (
        <Tooltip title={t('trucks.types.body.help')}>
          <span>{fmtOneDecimal(bodyVolumeM3(k.payloadT, settings))}</span>
        </Tooltip>
      ),
    },
    {
      title: (
        <Tooltip title={t('trucks.types.loadAvg.help')}>
          <span>{`${t('trucks.types.col.loadAvg')}, ${unit('min')}`}</span>
        </Tooltip>
      ),
      key: 'loadAvg',
      align: 'right',
      width: 100,
      render: (_, k) => <LoadTime type={k} />,
    },
    {
      title: (
        <Tooltip title={t('trucks.types.uses.help')}>
          <span>{t('trucks.types.col.uses')}</span>
        </Tooltip>
      ),
      key: 'uses',
      width: 210,
      render: (_, k) => (
        <WorkSelect
          value={k.uses}
          placeholder={t('trucks.types.none')}
          onChange={(uses) =>
            updateTruckType(k.id, {
              uses,
              backupUses: k.backupUses.filter((u) => !uses.includes(u)),
            })
          }
        />
      ),
    },
    {
      title: (
        <Tooltip title={t('trucks.types.backup.help')}>
          <span>{t('trucks.types.col.backup')}</span>
        </Tooltip>
      ),
      key: 'backup',
      width: 210,
      render: (_, k) => (
        <WorkSelect
          value={k.backupUses}
          placeholder={t('trucks.types.none')}
          onChange={(backupUses) =>
            updateTruckType(k.id, {
              backupUses,
              uses: k.uses.filter((u) => !backupUses.includes(u)),
            })
          }
        />
      ),
    },
    {
      title: t('trucks.types.col.excavators'),
      key: 'exc',
      width: 260,
      render: (_, k) => (
        <Select
          mode="multiple"
          size="small"
          style={{ width: 240 }}
          maxTagCount="responsive"
          status={k.excavatorIds.length === 0 ? 'error' : undefined}
          value={k.excavatorIds}
          options={excavatorOptions}
          onChange={(ids: string[]) => updateTruckType(k.id, { excavatorIds: ids })}
          popupRender={(menu) => (
            <>
              <Button
                type="link"
                size="small"
                onClick={() => updateTruckType(k.id, { excavatorIds: excavators.map((e) => e.id) })}
              >
                {t('trucks.types.all')}
              </Button>
              {menu}
            </>
          )}
        />
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 80,
      render: (_, k) => (
        <Popconfirm title={t('trucks.types.removeConfirm')} onConfirm={() => removeTruckType(k.id)}>
          <Button size="small" type="link" danger>
            {t('trucks.types.remove')}
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('trucks.types.hint')} />
      <div>
        <Button type="primary" size="small" onClick={addTruckType}>
          {t('trucks.types.add')}
        </Button>
      </div>
      <Table<TruckType>
        size="small"
        bordered
        rowKey="id"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={types}
        columns={columns}
        expandable={{ expandedRowRender: (k) => <CycleTable type={k} /> }}
      />
      <ExcavatorsCard />
    </Space>
  );
}

/** Average loading time of a type over its allowed excavators, with the breakdown on hover. */
function LoadTime({ type }: { type: TruckType }) {
  const excavators = useAppStore((s) => s.trucks.excavators);
  const settings = useAppStore((s) => s.trucks.settings);
  const avg = cycle(type, excavators, settings, 0);
  if (!avg) {
    return (
      <Tooltip title={t('trucks.types.loadAvg.none')}>
        <Typography.Text type="danger">—</Typography.Text>
      </Tooltip>
    );
  }
  const lines = usableExcavators(type, excavators).flatMap((e) => {
    const c = cycle({ ...type, excavatorIds: [e.id] }, excavators, settings, 0);
    return c
      ? [
          t('trucks.types.loadAvg.line', {
            excavator: e.name,
            passes: fmtOneDecimal(c.passes),
            sec: fmtOneDecimal(type.cycleSec[e.id] ?? 0),
            min: fmtTwoDecimals(c.loadMin),
          }),
        ]
      : [];
  });
  return (
    <Tooltip
      title={
        <div>
          {lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
          <div style={{ marginTop: 4 }}>
            {t('trucks.types.loadAvg.total', { min: fmtTwoDecimals(avg.loadMin) })}
          </div>
        </div>
      }
    >
      <Typography.Text strong>{fmtTwoDecimals(avg.loadMin)}</Typography.Text>
    </Tooltip>
  );
}

/** Multi-select of work kinds, in a fixed order, shown as coloured tags. */
function WorkSelect({
  value,
  placeholder,
  onChange,
}: {
  value: TruckUse[];
  placeholder: string;
  onChange: (uses: TruckUse[]) => void;
}) {
  return (
    <Select<TruckUse[]>
      mode="multiple"
      size="small"
      style={{ width: 190 }}
      placeholder={placeholder}
      value={value}
      options={TRUCK_USES.map((u) => ({ value: u, label: workLabel(u) }))}
      tagRender={({ value: u, closable, onClose }) => (
        <Tag
          color={USE_COLOR[u as TruckUse]}
          closable={closable}
          onClose={onClose}
          style={{ marginInlineEnd: 4 }}
        >
          {workLabel(u as TruckUse)}
        </Tag>
      )}
      onChange={(uses) => onChange(TRUCK_USES.filter((u) => uses.includes(u)))}
    />
  );
}

/** Excavator cycle time per excavator when loading one type, and the resulting loading time. */
function CycleTable({ type }: { type: TruckType }) {
  const excavators = useAppStore((s) => s.trucks.excavators);
  const settings = useAppStore((s) => s.trucks.settings);
  const setCycleSec = useAppStore((s) => s.setCycleSec);
  const updateTruckType = useAppStore((s) => s.updateTruckType);
  const allowed = new Set(type.excavatorIds);

  return (
    <Space direction="vertical" size="small" style={{ width: '100%' }}>
      <Typography.Text strong>{t('trucks.types.cycleTitle', { type: type.name })}</Typography.Text>
      <Table<Excavator>
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={excavators}
        columns={[
          {
            title: t('trucks.types.col.allowed'),
            key: 'allowed',
            width: 90,
            align: 'center',
            render: (_, e) => (
              <Checkbox
                checked={allowed.has(e.id)}
                onChange={(ev) =>
                  updateTruckType(type.id, {
                    excavatorIds: ev.target.checked
                      ? excavators
                          .filter((x) => allowed.has(x.id) || x.id === e.id)
                          .map((x) => x.id)
                      : type.excavatorIds.filter((id) => id !== e.id),
                  })
                }
              />
            ),
          },
          { title: t('trucks.types.col.excavator'), dataIndex: 'name', key: 'name' },
          {
            title: `${t('trucks.exc.col.bucket')}, ${unit('m³')}`,
            key: 'bucket',
            align: 'right',
            render: (_, e) => fmtOneDecimal(e.bucketM3),
          },
          {
            title: `${t('trucks.types.col.cycle')}, ${unit('s')}`,
            key: 'cycle',
            render: (_, e) => (
              <InputNumber
                size="small"
                min={0}
                step={0.5}
                controls={false}
                value={type.cycleSec[e.id] ?? null}
                onChange={(v) => setCycleSec(type.id, e.id, v ?? 0)}
                style={{ width: 80 }}
              />
            ),
          },
          {
            title: t('trucks.types.col.passes'),
            key: 'passes',
            align: 'right',
            render: (_, e) => {
              const c = cycle({ ...type, excavatorIds: [e.id] }, excavators, settings, 0);
              return c ? fmtOneDecimal(c.passes) : '—';
            },
          },
          {
            title: `${t('trucks.types.col.loadTime')}, ${unit('min')}`,
            key: 'load',
            align: 'right',
            render: (_, e) => {
              const c = cycle({ ...type, excavatorIds: [e.id] }, excavators, settings, 0);
              return c ? fmtOneDecimal(c.loadMin) : '—';
            },
          },
        ]}
      />
    </Space>
  );
}

function ExcavatorsCard() {
  const excavators = useAppStore((s) => s.trucks.excavators);
  const addExcavator = useAppStore((s) => s.addExcavator);
  const removeExcavator = useAppStore((s) => s.removeExcavator);
  const updateExcavator = useAppStore((s) => s.updateExcavator);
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
        dataSource={excavators}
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
            title: t('trucks.exc.col.quantity'),
            key: 'quantity',
            render: (_, e) => (
              <InputNumber
                size="small"
                min={0}
                step={1}
                precision={0}
                value={e.quantity}
                onChange={(v) => v !== null && updateExcavator(e.id, { quantity: v })}
                style={{ width: 80 }}
              />
            ),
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
