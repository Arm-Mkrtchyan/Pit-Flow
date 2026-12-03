import { Alert, Button, Card, Form, InputNumber, Space } from 'antd';
import { t, unit } from '../../shared/i18n/t';
import { useAppStore } from '../../store';

/** Calculation parameters and how the result is computed. */
export function SettingsTab() {
  const settings = useAppStore((s) => s.trucks.settings);
  const setTruckSettings = useAppStore((s) => s.setTruckSettings);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%', maxWidth: 720 }}>
      <Card size="small">
        <Form layout="vertical" style={{ maxWidth: 360 }}>
          <Form.Item label={t('trucks.settings.fill')} tooltip={t('trucks.settings.fill.help')}>
            <InputNumber
              min={0.1}
              max={1.5}
              step={0.05}
              value={settings.fillFactor}
              onChange={(v) => v !== null && setTruckSettings({ fillFactor: v })}
            />
          </Form.Item>
          <Form.Item label={t('trucks.settings.swell')} tooltip={t('trucks.settings.swell.help')}>
            <InputNumber
              min={1}
              max={3}
              step={0.05}
              value={settings.swellFactor}
              onChange={(v) => v !== null && setTruckSettings({ swellFactor: v })}
            />
          </Form.Item>
          <Form.Item label={t('trucks.settings.hours')} tooltip={t('trucks.settings.hours.help')}>
            <Space.Compact>
              <InputNumber
                min={1}
                max={24}
                step={0.5}
                value={settings.hoursPerDay}
                onChange={(v) => v !== null && setTruckSettings({ hoursPerDay: v })}
              />
              <Button disabled>{unit('h')}</Button>
            </Space.Compact>
          </Form.Item>
          <Form.Item
            label={`${t('trucks.settings.density')}, ${unit('t/m³')}`}
            tooltip={t('trucks.settings.density.help')}
            style={{ marginBottom: 0 }}
          >
            <InputNumber
              min={0.5}
              max={6}
              step={0.01}
              value={settings.densityInSitu}
              onChange={(v) => v !== null && setTruckSettings({ densityInSitu: v })}
            />
          </Form.Item>
        </Form>
      </Card>
      <Alert type="info" showIcon message={t('trucks.settings.formula')} />
    </Space>
  );
}
