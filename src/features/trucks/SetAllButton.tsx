import { useState } from 'react';
import { Button, InputNumber, Popover, Space } from 'antd';
import { t } from '../../shared/i18n/t';

/** Small button that sets one value for all twelve months. */
export function SetAllButton({
  onApply,
  min = 0,
  max,
  step = 0.01,
}: {
  onApply: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<number | null>(null);
  const apply = () => {
    if (value !== null) onApply(value);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      content={
        <Space.Compact>
          <InputNumber
            autoFocus
            size="small"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={setValue}
            onPressEnter={apply}
            style={{ width: 90 }}
          />
          <Button size="small" type="primary" onClick={apply}>
            OK
          </Button>
        </Space.Compact>
      }
    >
      <Button size="small" type="link" style={{ padding: 0 }}>
        {t('trucks.fleet.setAll')}
      </Button>
    </Popover>
  );
}
