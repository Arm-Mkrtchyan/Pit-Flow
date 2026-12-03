import { useMemo } from 'react';
import { Button, InputNumber, Select, Space, Typography } from 'antd';
import type { PlacementEntry } from '../../types/domain';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';

/** Edit the machines the placement plan has at one place in one month: model and count. */
export function PlacementCellEditor({ month, place }: { month: number; place: string }) {
  const plan = useAppStore((s) => s.trucks.placementPlan);
  const models = useAppStore((s) => s.trucks.excavators);
  const setCell = useAppStore((s) => s.setPlacementCell);

  const entries = useMemo(
    () => (plan?.months[month] ?? []).filter((e) => e.place === place),
    [plan, month, place],
  );
  const modelOptions = useMemo(() => {
    const names = new Set<string>();
    for (const list of plan?.months ?? []) for (const e of list) names.add(e.model);
    for (const e of models) {
      // A model already written the plan's way ("PC 1250" for PC1250) is not offered twice.
      const compact = e.name.replace(/\s+/g, '').toLowerCase();
      if (![...names].some((n) => n.replace(/\s+/g, '').toLowerCase() === compact)) {
        names.add(e.name);
      }
    }
    return [...names].sort().map((n) => ({ value: n, label: n }));
  }, [plan, models]);

  const save = (next: PlacementEntry[]) => setCell(month, place, next);
  const patch = (i: number, p: Partial<PlacementEntry>) =>
    save(entries.map((e, j) => (j === i ? { ...e, ...p } : e)));
  const unused = modelOptions.find((o) => !entries.some((e) => e.model === o.value));

  return (
    <Space direction="vertical" size="small" style={{ minWidth: 260 }}>
      {entries.length === 0 && (
        <Typography.Text type="secondary">{t('trucks.placement.cell.empty')}</Typography.Text>
      )}
      {entries.map((e, i) => (
        <Space key={`${e.model}-${i}`} size="small">
          <Select
            size="small"
            style={{ width: 130 }}
            value={e.model}
            options={modelOptions}
            onChange={(model: string) => patch(i, { model })}
          />
          <InputNumber
            size="small"
            min={1}
            max={20}
            precision={0}
            style={{ width: 64 }}
            value={e.count}
            onChange={(v) => typeof v === 'number' && v >= 1 && patch(i, { count: v })}
          />
          <Button
            size="small"
            danger
            type="text"
            onClick={() => save(entries.filter((_, j) => j !== i))}
          >
            {t('trucks.placement.cell.remove')}
          </Button>
        </Space>
      ))}
      <Button
        size="small"
        disabled={!unused}
        onClick={() => unused && save([...entries, { place, model: unused.value, count: 1 }])}
      >
        {t('trucks.placement.cell.add')}
      </Button>
    </Space>
  );
}
