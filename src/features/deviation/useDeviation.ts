import { useCallback, useMemo, useState } from 'react';
import { App } from 'antd';
import { create } from 'zustand';
import { t } from '../../shared/i18n/t';
import { ActualsFormatError, parseOrderFactWorkbook, type ParsedOrderFact } from '../actuals';
import { computeDeviation } from './compute';
import { PlanFormatError, parsePlanWorkbook } from './parsePlanFile';
import type { IsoDate } from '../../types/domain';
import type { ParsedPlan } from './types';
import { deviationFileName, exportDeviationXlsx } from './deviationXlsx';

interface DeviationFiles {
  plan: { name: string; parsed: ParsedPlan } | null;
  actuals: { name: string; parsed: ParsedOrderFact } | null;
  /** Selected comparison period (inclusive); null = the whole plan period. */
  range: [IsoDate, IsoDate] | null;
}

/**
 * Uploaded files, kept outside the React tree so they survive the remount on a language switch.
 * In memory only, not persisted (re-upload after a reload).
 */
const useFiles = create<DeviationFiles>()(() => ({ plan: null, actuals: null, range: null }));
/** A new plan has its own period, so the selected range is reset. */
const setPlan = (plan: DeviationFiles['plan']) => useFiles.setState({ plan, range: null });
const setRange = (range: DeviationFiles['range']) => useFiles.setState({ range });
const setActuals = (actuals: DeviationFiles['actuals']) => useFiles.setState({ actuals });

/** State of the deviation page: the weekly plan and the plan/actual workbook; the table is derived from both. */
export function useDeviation() {
  const { message } = App.useApp();
  const plan = useFiles((s) => s.plan);
  const actuals = useFiles((s) => s.actuals);
  const range = useFiles((s) => s.range);
  const [loading, setLoading] = useState<'plan' | 'actuals' | 'export' | null>(null);

  const fail = useCallback(
    (name: string, e: unknown) => {
      const error =
        e instanceof ActualsFormatError
          ? t('actuals.notFound')
          : e instanceof PlanFormatError
            ? t('deviation.plan.notFound')
            : e instanceof Error
              ? e.message
              : String(e);
      void message.error(t('import.failed', { name, error }));
    },
    [message],
  );

  const loadPlan = useCallback(
    async (f: File) => {
      setLoading('plan');
      try {
        setPlan({ name: f.name, parsed: await parsePlanWorkbook(await f.arrayBuffer()) });
      } catch (e) {
        fail(f.name, e);
      } finally {
        setLoading(null);
      }
    },
    [fail],
  );

  const loadActuals = useCallback(
    async (f: File) => {
      setLoading('actuals');
      try {
        const parsed = await parseOrderFactWorkbook(await f.arrayBuffer());
        if (parsed.rows.length === 0) void message.warning(t('actuals.empty', { name: f.name }));
        setActuals({ name: f.name, parsed });
      } catch (e) {
        fail(f.name, e);
      } finally {
        setLoading(null);
      }
    },
    [fail, message],
  );

  /** Plan dates inside the selected range (ISO strings compare chronologically). */
  const dates = useMemo(() => {
    const all = plan?.parsed.dates ?? [];
    return range ? all.filter((d) => d >= range[0] && d <= range[1]) : all;
  }, [plan, range]);

  const tables = useMemo(
    () => (plan && actuals ? computeDeviation({ ...plan.parsed, dates }, actuals.parsed) : null),
    [plan, actuals, dates],
  );

  const download = useCallback(async () => {
    if (!plan || !tables) return;
    setLoading('export');
    try {
      await exportDeviationXlsx(tables, dates, deviationFileName(dates));
    } catch (e) {
      fail(deviationFileName(dates), e);
    } finally {
      setLoading(null);
    }
  }, [plan, tables, dates, fail]);

  return {
    plan,
    actuals,
    loading,
    loadPlan,
    loadActuals,
    range,
    setRange,
    tables,
    download,
  };
}
