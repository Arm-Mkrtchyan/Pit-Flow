import { useCallback, useEffect, useMemo, useState } from 'react';
import { App } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { buildMonthInputs, type CalcInput } from './calc';
import { validSettings } from './defaults';
import { unitsFromSheet } from './excavatorImport';
import { FleetSolveCancelled, solveFleetInWorker, solveTruckPlanInWorker } from './fleetClient';
import type { TruckPlanResult } from './truckPlan';
import { FleetFormatError, parseFleetWorkbook } from './parseFleet';
import { ProductivityFormatError, parseProductivityWorkbook } from './parseProductivity';
import { YearPlanFormatError, parseYearPlanWorkbook } from './parseYearPlan';
import { BUILTIN_PRODUCTIVITY_NAME, loadBuiltinProductivity } from './builtinProductivity';
import { BUILTIN_PLACEMENT_NAME, loadBuiltinPlacement } from './builtinPlacement';
import { PlacementFormatError, parsePlacementPptx, type ParsedPlacement } from './parsePlacement';
import { assembleResult, inputIssues, type InputIssues, type TruckCalcResult } from './results';

/** Inputs of the calculation, or null while a file is missing. */
export function useCalcInput(): CalcInput | null {
  const trucks = useAppStore((s) => s.trucks);
  const { plan, fleet, types, excavators, excavatorUnits, settings } = trucks;
  return useMemo(
    () =>
      plan && fleet.length > 0 && types.length > 0
        ? { plan, fleet, types, excavators, excavatorUnits, settings: validSettings(settings) }
        : null,
    [plan, fleet, types, excavators, excavatorUnits, settings],
  );
}

export interface TruckCalcState {
  result: TruckCalcResult | null;
  issues: InputIssues | null;
  running: boolean;
  error: string | null;
  /** Run the calculation again now (also after an error). */
  recalculate: () => void;
  /** Changes on every «Recalculate». */
  run: number;
}

/** Recalculate 300 ms after the last input change; the LPs run in a Web Worker. */
export function useTruckCalc(input: CalcInput | null): TruckCalcState {
  const [run, setRun] = useState(0);
  const recalculate = useCallback(() => setRun((n) => n + 1), []);
  const [state, setState] = useState<Omit<TruckCalcState, 'issues' | 'recalculate' | 'run'>>({
    result: null,
    running: false,
    error: null,
  });
  const issues = useMemo(() => (input ? inputIssues(input) : null), [input]);

  useEffect(() => {
    if (!input) {
      setState({ result: null, running: false, error: null });
      return;
    }
    setState((s) => ({ ...s, running: true, error: null }));
    let cancel: (() => void) | null = null;
    const timer = setTimeout(() => {
      const handle = solveFleetInWorker(buildMonthInputs(input));
      cancel = handle.cancel;
      handle.promise.then(
        (months) =>
          setState({ result: assembleResult(input, months), running: false, error: null }),
        (e: unknown) => {
          if (e instanceof FleetSolveCancelled) return;
          setState({
            result: null,
            running: false,
            error: e instanceof Error ? e.message : String(e),
          });
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, [input, run]);

  return { ...state, issues, recalculate, run };
}

export interface TruckPlanState {
  plan: TruckPlanResult | null;
  running: boolean;
  error: string | null;
}

/**
 * Work plan of every truck (excavator and site per month), solved in a Web Worker 300 ms after the
 * last input change; `run` changes with the «Recalculate» button.
 */
export function useTruckPlan(input: CalcInput | null, run: number): TruckPlanState {
  const [state, setState] = useState<TruckPlanState>({ plan: null, running: false, error: null });
  useEffect(() => {
    if (!input) {
      setState({ plan: null, running: false, error: null });
      return;
    }
    setState((s) => ({ ...s, running: true, error: null }));
    let cancel: (() => void) | null = null;
    const timer = setTimeout(() => {
      const handle = solveTruckPlanInWorker(input);
      cancel = handle.cancel;
      handle.promise.then(
        (plan) => setState({ plan, running: false, error: null }),
        (e: unknown) => {
          if (e instanceof FleetSolveCancelled) return;
          setState({
            plan: null,
            running: false,
            error: e instanceof Error ? e.message : String(e),
          });
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, [input, run]);
  return state;
}

type FileKind = 'plan' | 'fleet' | 'productivity' | 'placement';

/** Upload handlers for the three files; errors are shown as messages. */
export function useTruckFiles() {
  const { message } = App.useApp();
  const [loading, setLoading] = useState<FileKind | null>(null);
  const importTruckPlan = useAppStore((s) => s.importTruckPlan);
  const importFleet = useAppStore((s) => s.importFleet);
  const importExcavatorUnits = useAppStore((s) => s.importExcavatorUnits);
  const importProductivity = useAppStore((s) => s.importProductivity);
  const setPlacementPlan = useAppStore((s) => s.setPlacementPlan);

  const run = useCallback(
    async (kind: FileKind, f: File, apply: (buffer: ArrayBuffer) => Promise<void>) => {
      setLoading(kind);
      try {
        await apply(await f.arrayBuffer());
      } catch (e) {
        const error =
          e instanceof YearPlanFormatError
            ? t('trucks.error.plan')
            : e instanceof FleetFormatError
              ? t('trucks.error.fleet')
              : e instanceof ProductivityFormatError
                ? t('trucks.error.productivity')
                : e instanceof PlacementFormatError
                  ? t('trucks.error.placement')
                  : e instanceof Error
                    ? e.message
                    : String(e);
        void message.error(t('import.failed', { name: f.name, error }));
      } finally {
        setLoading(null);
      }
    },
    [message],
  );

  const loadPlan = (f: File) =>
    run('plan', f, async (buffer) => {
      importTruckPlan(await parseYearPlanWorkbook(buffer), f.name);
    });
  const loadFleet = (f: File) =>
    run('fleet', f, async (buffer) => {
      const parsed = await parseFleetWorkbook(buffer);
      importFleet(parsed.trucks, f.name);
      if (parsed.excavators) {
        const { excavators, excavatorUnits } = useAppStore.getState().trucks;
        const imported = unitsFromSheet(parsed.excavators, excavators, excavatorUnits);
        if (imported.units.length > 0) importExcavatorUnits(imported.units);
        void message.info(
          t('trucks.excImport.done', { count: imported.units.length }) +
            (imported.skipped.length > 0
              ? ' ' + t('trucks.excImport.skipped', { names: imported.skipped.join(', ') })
              : ''),
          8,
        );
      }
      if (parsed.clamped > 0) void message.warning(t('trucks.clamped', { count: parsed.clamped }));
    });
  const loadProductivity = (f: File) =>
    run('productivity', f, async (buffer) => {
      const parsed = await parseProductivityWorkbook(buffer);
      importProductivity(parsed.types, parsed.excavators, parsed.units, f.name);
    });

  const loadBuiltin = () =>
    run('productivity', new File([], BUILTIN_PRODUCTIVITY_NAME), async () => {
      const parsed = await loadBuiltinProductivity();
      importProductivity(parsed.types, parsed.excavators, parsed.units, BUILTIN_PRODUCTIVITY_NAME);
    });

  const placementLoaded = (parsed: ParsedPlacement, name: string) => {
    setPlacementPlan(parsed.plan, name);
    void message.success(t('trucks.placement.loaded', { months: parsed.months }));
  };
  const loadPlacement = (f: File) =>
    run('placement', f, async (buffer) => {
      placementLoaded(await parsePlacementPptx(buffer), f.name);
    });
  const loadBuiltinPlacementPlan = () =>
    run('placement', new File([], BUILTIN_PLACEMENT_NAME), async () => {
      placementLoaded(await loadBuiltinPlacement(), BUILTIN_PLACEMENT_NAME);
    });

  return {
    loading,
    loadPlan,
    loadFleet,
    loadProductivity,
    loadBuiltin,
    loadPlacement,
    loadBuiltinPlacementPlan,
  };
}

/**
 * Productivity data comes from the built-in file (fixtures/Truck_Productivity_Metrics.xlsx):
 * loaded automatically whenever no truck types are set up (first visit, after a reset).
 */
export function useAutoProductivity(): void {
  const empty = useAppStore((s) => s.trucks.types.length === 0 && s.trucks.excavators.length === 0);
  const importProductivity = useAppStore((s) => s.importProductivity);
  const { message } = App.useApp();
  useEffect(() => {
    if (!empty) return;
    let cancelled = false;
    loadBuiltinProductivity().then(
      (parsed) => {
        if (!cancelled) {
          importProductivity(
            parsed.types,
            parsed.excavators,
            parsed.units,
            BUILTIN_PRODUCTIVITY_NAME,
          );
        }
      },
      (e: unknown) => {
        if (!cancelled) {
          const error = e instanceof Error ? e.message : String(e);
          void message.error(t('import.failed', { name: BUILTIN_PRODUCTIVITY_NAME, error }));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [empty, importProductivity, message]);
}

/**
 * The placement plan comes from the built-in presentation (fixtures/Excavator_Placement_2027.pptx):
 * loaded automatically whenever there is none (first visit, after a reset).
 */
export function useAutoPlacement(): void {
  const none = useAppStore((s) => s.trucks.placementPlan === null);
  const setPlacementPlan = useAppStore((s) => s.setPlacementPlan);
  const { message } = App.useApp();
  useEffect(() => {
    if (!none) return;
    let cancelled = false;
    loadBuiltinPlacement().then(
      (parsed) => {
        if (!cancelled) setPlacementPlan(parsed.plan, BUILTIN_PLACEMENT_NAME);
      },
      (e: unknown) => {
        if (!cancelled) {
          const error = e instanceof Error ? e.message : String(e);
          void message.error(t('import.failed', { name: BUILTIN_PLACEMENT_NAME, error }));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [none, setPlacementPlan, message]);
}
