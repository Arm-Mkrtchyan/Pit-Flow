import { useEffect, useMemo, useRef } from 'react';
import { theme, Typography } from 'antd';
import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { t, unit } from '../../shared/i18n/t';
import type { IsoDate } from '../../types/domain';
import { fromIso } from '../calendar';
import type { DayResult } from './diagnostics';
import styles from './ScheduleTable.module.css';

interface Props {
  days: readonly IsoDate[];
  results: ReadonlyMap<IsoDate, DayResult>;
}

/**
 * Charts of the calculated schedule (solver output only — no actuals): daily ore tonnes against
 * the target and its tolerance band, Cu / Mo against their targets, ore and waste per day.
 * The grid above is the table equivalent. Loaded lazily (chart.js is a separate chunk).
 */
export default function ScheduleCharts({ days, results }: Props) {
  const { token } = theme.useToken();
  const configs = useMemo(() => buildConfigs(days, results, token), [days, results, token]);
  return (
    <div className={styles.charts}>
      <Typography.Paragraph type="secondary" className={styles.chartsHint}>
        {t('chart.hint')}
      </Typography.Paragraph>
      <div className={styles.chartGrid}>
        <ChartBox title={t('chart.tonnage')} config={configs.tonnage} />
        <ChartBox title={t('chart.grades')} config={configs.grades} />
        <ChartBox title={t('chart.oreWaste')} config={configs.oreWaste} />
      </div>
    </div>
  );
}

type Token = ReturnType<typeof theme.useToken>['token'];

function buildConfigs(
  days: readonly IsoDate[],
  results: ReadonlyMap<IsoDate, DayResult>,
  token: Token,
): Record<'tonnage' | 'grades' | 'oreWaste', ChartConfiguration> {
  const moColor = token.blue;
  const labels = days.map((d) => fromIso(d).format('DD.MM'));
  const row = (key: 'tonnage' | 'cu' | 'mo', f: 'value' | 'target' | 'lo' | 'hi') =>
    days.map((d) => {
      const r = results.get(d)?.rows[key];
      if (!r) return null;
      if (f === 'value') return r.value;
      if (f === 'target') return r.target;
      return r.band ? r.band[f === 'lo' ? 0 : 1] : null;
    });

  const grid = { color: token.colorBorderSecondary };
  const ticks = { color: token.colorTextSecondary };
  const legend = { labels: { color: token.colorText, boxWidth: 12 } };
  const band = `${token.colorPrimary}22`;

  const tonnage: ChartConfiguration = {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'line',
          label: t('chart.bandLow'),
          data: row('tonnage', 'lo'),
          borderColor: 'transparent',
          pointRadius: 0,
          fill: false,
        },
        {
          type: 'line',
          label: t('chart.band'),
          data: row('tonnage', 'hi'),
          borderColor: 'transparent',
          backgroundColor: band,
          pointRadius: 0,
          fill: '-1',
        },
        {
          type: 'line',
          label: t('result.target'),
          data: row('tonnage', 'target'),
          borderColor: token.colorText,
          borderDash: [5, 4],
          borderWidth: 1.5,
          pointRadius: 0,
        },
        {
          type: 'bar',
          label: t('chart.achievedOre'),
          data: row('tonnage', 'value'),
          backgroundColor: token.colorPrimary,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: {
          ...legend,
          labels: { ...legend.labels, filter: (i) => i.datasetIndex !== 0 },
        },
      },
      scales: {
        x: { grid, ticks },
        y: { grid, ticks, beginAtZero: true, title: { display: true, text: unit('t'), ...ticks } },
      },
    },
  };

  const grades: ChartConfiguration = {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: `Cu ${unit('%')}`,
          data: row('cu', 'value'),
          borderColor: token.colorPrimary,
          backgroundColor: token.colorPrimary,
          yAxisID: 'cu',
        },
        {
          label: `${t('result.target')} Cu`,
          data: row('cu', 'target'),
          borderColor: token.colorPrimary,
          borderDash: [5, 4],
          pointRadius: 0,
          yAxisID: 'cu',
        },
        {
          label: `Mo ${unit('%')}`,
          data: row('mo', 'value'),
          borderColor: moColor,
          backgroundColor: moColor,
          yAxisID: 'mo',
        },
        {
          label: `${t('result.target')} Mo`,
          data: row('mo', 'target'),
          borderColor: moColor,
          borderDash: [5, 4],
          pointRadius: 0,
          yAxisID: 'mo',
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      plugins: { legend },
      scales: {
        x: { grid, ticks },
        cu: { position: 'left', grid, ticks, title: { display: true, text: 'Cu %', ...ticks } },
        mo: {
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks,
          title: { display: true, text: 'Mo %', ...ticks },
        },
      },
    },
  };

  const oreWaste: ChartConfiguration = {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: t('summary.ore'),
          data: days.map((d) => results.get(d)?.oreTonnes ?? null),
          backgroundColor: token.colorPrimary,
        },
        {
          label: t('summary.waste'),
          data: days.map((d) => results.get(d)?.wasteTonnes ?? null),
          backgroundColor: token.colorTextQuaternary,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: false,
      plugins: { legend },
      scales: {
        x: { stacked: true, grid, ticks },
        y: {
          stacked: true,
          beginAtZero: true,
          grid,
          ticks,
          title: { display: true, text: unit('t'), ...ticks },
        },
      },
    },
  };

  return { tonnage, grades, oreWaste };
}

function ChartBox({ title, config }: { title: string; config: ChartConfiguration }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, config);
    return () => chart.destroy();
  }, [config]);
  return (
    <figure className={styles.chartBox}>
      <figcaption className={styles.chartTitle}>{title}</figcaption>
      <div className={styles.chartCanvas}>
        <canvas ref={ref} role="img" aria-label={title} />
      </div>
    </figure>
  );
}
