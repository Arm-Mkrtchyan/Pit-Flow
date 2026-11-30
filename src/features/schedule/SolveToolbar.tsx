import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Space, Tag, Tooltip, Typography } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import type { ScheduleStatus } from '../../types/domain';
import { useSolve, type SolveProgress } from './useSolve';
import { warningText } from './warnings';
import { ExportButtons } from './ExportButtons';
import { AcceptControls } from './AcceptControls';
import { useIsStale } from './useIsStale';

const STATUS_COLOR: Record<ScheduleStatus, string> = {
  optimal: 'green',
  time_limit: 'gold',
  rolling_horizon: 'blue',
  error: 'red',
};

function useElapsed(progress: SolveProgress | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!progress) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [progress]);
  return progress ? Math.max(now - progress.startedAt, 0) / 1000 : 0;
}

function phaseText(p: SolveProgress): string {
  return p.phase === 'rolling'
    ? t('solve.phase.rolling', { day: p.day ?? 0, days: p.days ?? 0 })
    : t(`solve.phase.${p.phase}`);
}

export function SolveToolbar() {
  const hasBlocks = useAppStore((s) => s.blocks.length > 0);
  const hasRange = useAppStore((s) => s.plan.range !== null);
  const { schedule, warnings } = useAppStore((s) => s.solution);
  const stale = useIsStale();
  const openSettings = useAppStore((s) => s.setSettingsOpen);
  const openHistory = useAppStore((s) => s.setHistoryOpen);
  const historyCount = useAppStore((s) => s.history.length);
  const aimExact = useAppStore((s) => s.settings.aimExactTarget);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const { solve, cancel, progress } = useSolve();
  const elapsed = useElapsed(progress);

  const disabledReason = !hasBlocks
    ? t('solve.needBlocks')
    : !hasRange
      ? t('solve.needRange')
      : null;

  // Announced to screen readers when it changes (phase while running, then status / stale).
  const announcement = progress
    ? phaseText(progress)
    : schedule
      ? [t(`solve.status.${schedule.status}`), stale ? t('solve.stale') : null]
          .filter(Boolean)
          .join(' · ')
      : '';

  return (
    <>
      <span className="pf-sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      <Space direction="vertical" style={{ width: '100%', marginBottom: 12 }}>
        <Space wrap>
          <Tooltip title={disabledReason}>
            <Button
              type="primary"
              onClick={() => void solve()}
              loading={progress !== null}
              disabled={disabledReason !== null}
            >
              {t('solve.calculate')}
            </Button>
          </Tooltip>
          <Tooltip title={t('solve.aimExactHelp')}>
            <Checkbox
              checked={aimExact}
              disabled={progress !== null}
              onChange={(e) => updateSettings({ aimExactTarget: e.target.checked })}
            >
              {t('solve.aimExact')}
            </Checkbox>
          </Tooltip>
          {progress && (
            <>
              <Typography.Text>{phaseText(progress)}</Typography.Text>
              <Typography.Text type="secondary">
                {t('solve.elapsed', { seconds: elapsed.toFixed(1) })}
              </Typography.Text>
              <Button danger size="small" onClick={cancel}>
                {t('solve.cancel')}
              </Button>
            </>
          )}
          {!progress && <AcceptControls />}
          <Button size="small" onClick={() => openSettings(true)}>
            {t('settings.open')}
          </Button>
          <Button size="small" onClick={() => openHistory(true)}>
            {t('history.open', { count: historyCount })}
          </Button>
          {!progress && schedule && (
            <>
              <Tag color={STATUS_COLOR[schedule.status]}>
                {t(`solve.status.${schedule.status}`)}
              </Tag>
              {stale && <Tag color="orange">{t('solve.stale')}</Tag>}
              <ExportButtons />
            </>
          )}
        </Space>
        {!progress &&
          warnings.map((w) => (
            <Alert key={w.code} type="warning" showIcon message={warningText(w)} />
          ))}
      </Space>
    </>
  );
}
