import { useMemo, useState } from 'react';
import { Button, InputNumber, Popconfirm, Select, Space, Table, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { FleetTruck } from '../../types/domain';
import { t } from '../../shared/i18n/t';
import { fmtCoef } from '../../shared/format';
import { useAppStore } from '../../store';
import { MONTHS } from './defaults';
import { monthNames } from './labels';
import { SetAllButton } from './SetAllButton';
import { InputSmallText } from './InputSmallText';

type Field = 'ktg' | 'kio';
interface Row {
  key: string;
  truck: FleetTruck;
  field: Field;
}

const ALL = '__all';
const NONE = '__none';
const months = Array.from({ length: MONTHS }, (_, m) => m);

/** Median of a list; null when empty. */
function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? (v[mid] ?? null) : ((v[mid - 1] ?? 0) + (v[mid] ?? 0)) / 2;
}

/** Truck list: type, identification and КТГ / КИО per month (two rows per truck). */
export function FleetTab() {
  const fleet = useAppStore((s) => s.trucks.fleet);
  const types = useAppStore((s) => s.trucks.types);
  const addFleetTruck = useAppStore((s) => s.addFleetTruck);
  const duplicateFleetTruck = useAppStore((s) => s.duplicateFleetTruck);
  const removeFleetTruck = useAppStore((s) => s.removeFleetTruck);
  const updateFleetTruck = useAppStore((s) => s.updateFleetTruck);
  const setFleetCoef = useAppStore((s) => s.setFleetCoef);
  const [filter, setFilter] = useState<string>(ALL);

  const typeOptions = useMemo(() => types.map((k) => ({ value: k.id, label: k.name })), [types]);
  const shown = useMemo(
    () =>
      fleet.filter((tr) =>
        filter === ALL ? true : filter === NONE ? tr.typeId === null : tr.typeId === filter,
      ),
    [fleet, filter],
  );
  const rows = useMemo<Row[]>(
    () =>
      shown.flatMap((truck) => [
        { key: `${truck.id}:ktg`, truck, field: 'ktg' as const },
        { key: `${truck.id}:kio`, truck, field: 'kio' as const },
      ]),
    [shown],
  );
  /** Monthly median of КТГ and КИО over the trucks the table shows (every page). */
  const medians = useMemo(
    () => ({
      ktg: months.map((m) => median(shown.map((tr) => tr.ktg[m] ?? 0))),
      kio: months.map((m) => median(shown.map((tr) => tr.kio[m] ?? 0))),
    }),
    [shown],
  );
  /** Year median of КТГ and КИО over every month of every truck the table shows. */
  const yearMedians = useMemo(
    () => ({
      ktg: median(shown.flatMap((tr) => months.map((m) => tr.ktg[m] ?? 0))),
      kio: median(shown.flatMap((tr) => months.map((m) => tr.kio[m] ?? 0))),
    }),
    [shown],
  );
  const untyped = fleet.filter((tr) => tr.typeId === null).length;
  /** Truck-level cells span both coefficient rows. */
  const span = (r: Row) => ({ rowSpan: r.field === 'ktg' ? 2 : 0 });
  const names = monthNames();

  const columns: ColumnsType<Row> = [
    {
      title: t('trucks.col.type'),
      key: 'type',
      fixed: 'left',
      width: 170,
      onCell: span,
      render: (_, { truck }) => (
        <Select
          size="small"
          style={{ width: '100%' }}
          status={truck.typeId === null ? 'error' : undefined}
          placeholder={t('trucks.fleet.noType')}
          value={truck.typeId ?? undefined}
          options={typeOptions}
          onChange={(v: string) => updateFleetTruck(truck.id, { typeId: v })}
        />
      ),
    },
    {
      title: `${t('trucks.fleet.col.model')} · ${t('trucks.fleet.col.garage')}`,
      key: 'model',
      fixed: 'left',
      width: 160,
      onCell: span,
      render: (_, { truck }) => (
        <Space.Compact size="small" style={{ width: '100%' }}>
          <InputSmallText
            value={truck.model}
            onChange={(model) => updateFleetTruck(truck.id, { model })}
            width="60%"
          />
          <InputSmallText
            value={truck.garageNo}
            onChange={(garageNo) => updateFleetTruck(truck.id, { garageNo })}
            width="40%"
          />
        </Space.Compact>
      ),
    },
    {
      title: t('trucks.fleet.coef'),
      key: 'coef',
      fixed: 'left',
      width: 110,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Tooltip title={t(r.field === 'ktg' ? 'trucks.ktg.help' : 'trucks.kio.help')}>
            <Typography.Text strong>
              {t(r.field === 'ktg' ? 'trucks.ktg' : 'trucks.kio')}
            </Typography.Text>
          </Tooltip>
          <SetAllButton max={1} onApply={(v) => setFleetCoef(r.truck.id, r.field, null, v)} />
        </Space>
      ),
    },
    ...months.map((m) => ({
      title: names[m],
      key: `m${m}`,
      width: 78,
      render: (_: unknown, r: Row) => (
        <InputNumber
          size="small"
          min={0}
          max={1}
          step={0.01}
          controls={false}
          precision={3}
          value={r.truck[r.field][m]}
          status={r.field === 'ktg' && (r.truck.ktg[m] ?? 0) === 0 ? 'warning' : undefined}
          onChange={(v) => v !== null && setFleetCoef(r.truck.id, r.field, m, v)}
          style={{ width: 66 }}
          aria-label={`${r.truck.model} ${r.truck.garageNo} ${names[m]} ${r.field}`}
        />
      ),
    })),
    {
      title: (
        <Tooltip title={t('trucks.fleet.year.help')}>
          <span>{t('trucks.fleet.year')}</span>
        </Tooltip>
      ),
      key: 'year',
      width: 78,
      align: 'center',
      render: (_, r) => (
        <Typography.Text type="secondary">
          {fmtCoef(median(months.map((m) => r.truck[r.field][m] ?? 0)))}
        </Typography.Text>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 120,
      onCell: span,
      render: (_, { truck }) => (
        <Space size={4}>
          <Button size="small" type="link" onClick={() => duplicateFleetTruck(truck.id)}>
            {t('trucks.fleet.duplicate')}
          </Button>
          <Popconfirm
            title={t('trucks.fleet.removeConfirm')}
            onConfirm={() => removeFleetTruck(truck.id)}
          >
            <Button size="small" type="link" danger>
              {t('trucks.fleet.remove')}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <Typography.Text>{t('trucks.fleet.filter')}</Typography.Text>
        <Select
          size="small"
          style={{ minWidth: 200 }}
          value={filter}
          onChange={setFilter}
          options={[
            { value: ALL, label: t('trucks.fleet.allTypes') },
            ...(untyped > 0
              ? [{ value: NONE, label: `${t('trucks.fleet.noType')} (${untyped})` }]
              : []),
            ...types.map((k) => ({
              value: k.id,
              label: `${k.name} (${fleet.filter((tr) => tr.typeId === k.id).length})`,
            })),
          ]}
        />
        <Typography.Text type="secondary">
          {t('trucks.fleet.count', { count: shown.length })}
        </Typography.Text>
        <Button
          type="primary"
          size="small"
          onClick={() => addFleetTruck(filter === ALL || filter === NONE ? null : filter)}
        >
          {t('trucks.fleet.add')}
        </Button>
      </Space>
      <Table<Row>
        size="small"
        bordered
        rowKey="key"
        dataSource={rows}
        columns={columns}
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 40, showSizeChanger: false, hideOnSinglePage: true }}
        summary={() =>
          shown.length > 0 && (
            <Table.Summary>
              {(['ktg', 'kio'] as const).map((field) => (
                <Table.Summary.Row key={field}>
                  {field === 'ktg' && (
                    <Table.Summary.Cell index={0} colSpan={2} rowSpan={2}>
                      <Tooltip title={t('trucks.fleet.median.help')}>
                        <Typography.Text strong>
                          {t('trucks.fleet.median', { count: shown.length })}
                        </Typography.Text>
                      </Tooltip>
                    </Table.Summary.Cell>
                  )}
                  <Table.Summary.Cell index={2}>
                    <Typography.Text strong>
                      {t(field === 'ktg' ? 'trucks.ktg' : 'trucks.kio')}
                    </Typography.Text>
                  </Table.Summary.Cell>
                  {months.map((m) => (
                    <Table.Summary.Cell key={m} index={3 + m} align="center">
                      <Typography.Text strong>{fmtCoef(medians[field][m])}</Typography.Text>
                    </Table.Summary.Cell>
                  ))}
                  <Table.Summary.Cell index={3 + MONTHS} align="center">
                    <Tooltip title={t('trucks.fleet.year.total.help')}>
                      <Typography.Text strong>{fmtCoef(yearMedians[field])}</Typography.Text>
                    </Tooltip>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={4 + MONTHS} />
                </Table.Summary.Row>
              ))}
            </Table.Summary>
          )
        }
      />
    </Space>
  );
}
