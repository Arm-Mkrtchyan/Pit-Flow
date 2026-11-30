import { Tag, Tooltip, Typography } from 'antd';
import { t, unit } from '../../shared/i18n/t';
import { fmtByUnit, fmtTonnes } from '../../shared/format';
import type { RowDescriptor } from '../../types/domain';
import type { RangeSummary } from './summary';
import styles from './ScheduleTable.module.css';

interface Props {
  summary: RangeSummary;
  descriptors: readonly RowDescriptor[];
  days: number;
  blocksUsed: number;
  stale: boolean;
}

/** Compact figures of the calculated schedule over the whole range (derived, not stored). */
export function ScheduleSummary({ summary, descriptors, days, blocksUsed, stale }: Props) {
  const grades = descriptors.filter((d) => d.basis === 'grade');
  const eq = summary.info['info-eq'] ?? null;
  return (
    <section className={styles.summary} aria-label={t('summary.label')}>
      <Metric label={t('summary.ore')} value={`${fmtTonnes(summary.ore)} ${unit('t')}`} />
      <Metric label={t('summary.waste')} value={`${fmtTonnes(summary.waste)} ${unit('t')}`} />
      {grades.map((d) => (
        <Metric
          key={d.key}
          label={t(`summary.short.${d.key}` as const)}
          value={`${fmtByUnit(summary.rows[d.key], d.unit)} ${unit(d.unit)}`}
        />
      ))}
      <Metric label={t('summary.eq')} value={`${fmtByUnit(eq, '%')} ${unit('%')}`} />
      <div className={styles.metric}>
        <Tooltip title={t('summary.complianceHint')}>
          <Typography.Text type="secondary" className={styles.metricLabel}>
            {t('summary.compliance')}
          </Typography.Text>
        </Tooltip>
        <span className={styles.complianceTags}>
          {descriptors.map((d) => {
            const c = summary.compliance[d.key];
            const all = c.of > 0 && c.met === c.of;
            return (
              <Tag
                key={d.key}
                bordered={false}
                color={c.of === 0 ? 'default' : all ? 'success' : 'warning'}
                title={t(d.labelKey)}
              >
                {t(`summary.short.${d.key}` as const)} {c.met}/{c.of}
              </Tag>
            );
          })}
        </span>
      </div>
      <Typography.Text type="secondary" className={styles.summaryNote}>
        {t('schedule.daysCount', { count: days })} · {t('summary.blocks', { count: blocksUsed })}
        {stale && (
          <>
            {' · '}
            <Typography.Text type="warning">{t('solve.stale')}</Typography.Text>
          </>
        )}
      </Typography.Text>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.metric}>
      <Typography.Text type="secondary" className={styles.metricLabel}>
        {label}
      </Typography.Text>
      <span className={styles.metricValue}>{value}</span>
    </div>
  );
}
