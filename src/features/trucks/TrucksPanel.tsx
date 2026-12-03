import { useState } from 'react';
import { Alert, Button, Popconfirm, Segmented, Space, Tabs } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { ExcavatorsTab } from './ExcavatorsTab';
import { FleetTab } from './FleetTab';
import { FlowsTab } from './FlowsTab';
import { ResultsTab } from './ResultsTab';
import { SettingsTab } from './SettingsTab';
import { SourceCards } from './SourceCards';
import { exportTrucksXlsx } from './trucksXlsx';
import { TruckPlanView } from './TruckPlanView';
import { TypesTab } from './TypesTab';
import {
  useAutoPlacement,
  useAutoProductivity,
  useCalcInput,
  useTruckCalc,
  useTruckPlan,
} from './useTruckCalc';

/** «Расчёт самосвалов»: trucks needed per type and month for the year plan. */
export function TrucksPanel() {
  const trucks = useAppStore((s) => s.trucks);
  const resetTrucks = useAppStore((s) => s.resetTrucks);
  useAutoProductivity();
  useAutoPlacement();
  const input = useCalcInput();
  const { result, issues, running, error, recalculate, run } = useTruckCalc(input);
  const [view, setView] = useState<'type' | 'truck'>('type');
  // The truck plan is heavier: solved only once its view has been opened.
  const [planWanted, setPlanWanted] = useState(false);
  const truckPlan = useTruckPlan(planWanted ? input : null, run);
  const [exporting, setExporting] = useState(false);
  const [tab, setTab] = useState('results');

  const anyData = trucks.plan !== null || trucks.fleet.length > 0 || trucks.types.length > 0;
  const missing = [
    trucks.plan ? null : t('trucks.step.plan.title'),
    trucks.fleet.length > 0 ? null : t('trucks.step.fleet.title'),
    trucks.types.length > 0 ? null : t('trucks.step.productivity.title'),
  ].filter((x): x is string => x !== null);

  const exportXlsx = async () => {
    if (!input || !result) return;
    setExporting(true);
    try {
      await exportTrucksXlsx(input, result, truckPlan.plan);
    } finally {
      setExporting(false);
    }
  };

  const needAll = (
    <Alert
      type="info"
      showIcon
      message={t('trucks.onboarding.missing', { list: missing.join(', ') })}
    />
  );

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <SourceCards compact={input !== null} />
      {anyData && (
        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabBarExtraContent={
            <Space wrap>
              <Button
                size="small"
                disabled={!input}
                loading={running || truckPlan.running}
                onClick={recalculate}
              >
                {t('trucks.recalculate')}
              </Button>
              <Button
                size="small"
                type="primary"
                disabled={!result || running}
                loading={exporting}
                onClick={() => void exportXlsx()}
              >
                {t('trucks.export')}
              </Button>
              <Popconfirm title={t('trucks.resetConfirm')} onConfirm={resetTrucks}>
                <Button size="small" danger>
                  {t('trucks.reset')}
                </Button>
              </Popconfirm>
            </Space>
          }
          items={[
            {
              key: 'results',
              label: t('trucks.tab.results'),
              children: error ? (
                <Alert
                  type="error"
                  showIcon
                  message={t('trucks.calcError', { error })}
                  action={
                    <Button size="small" onClick={recalculate}>
                      {t('trucks.recalculate')}
                    </Button>
                  }
                />
              ) : input ? (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <Segmented
                    value={view}
                    onChange={(v) => {
                      setView(v === 'truck' ? 'truck' : 'type');
                      if (v === 'truck') setPlanWanted(true);
                    }}
                    options={[
                      { value: 'type', label: t('trucks.view.byType') },
                      { value: 'truck', label: t('trucks.view.byTruck') },
                    ]}
                  />
                  {view === 'type' ? (
                    <ResultsTab input={input} result={result} issues={issues} />
                  ) : (
                    <TruckPlanView input={input} state={truckPlan} />
                  )}
                </Space>
              ) : (
                needAll
              ),
            },
            {
              key: 'fleet',
              label: t('trucks.tab.fleet'),
              disabled: trucks.fleet.length === 0,
              children: <FleetTab />,
            },
            {
              key: 'types',
              label: t('trucks.tab.types'),
              disabled: trucks.types.length === 0,
              children: <TypesTab />,
            },
            {
              key: 'excavators',
              label: t('trucks.tab.excavators'),
              disabled: trucks.excavators.length === 0,
              children: <ExcavatorsTab />,
            },
            {
              key: 'flows',
              label: t('trucks.tab.flows'),
              disabled: trucks.plan === null,
              children: <FlowsTab />,
            },
            { key: 'settings', label: t('trucks.tab.settings'), children: <SettingsTab /> },
          ]}
        />
      )}
    </Space>
  );
}
