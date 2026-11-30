import type { StateCreator } from 'zustand';
import type { DayTargets, IsoDate, RowKey } from '../../types/domain';
import { enumerateDays } from '../../features/calendar/dateRange';
import { ROW_BY_KEY } from '../../features/schedule/rowDescriptors';
import { emptyTargets, pruneTargets } from '../../features/schedule/targets';
import type { RootState } from '../types';

/** One target edit; value null (or the row default) removes the override. */
export interface TargetChange {
  row: RowKey;
  date: IsoDate;
  value: number | null;
}

/** Draft-edit history of the targets (not persisted; separate from acceptance undo). */
export interface TargetHistory {
  past: DayTargets[];
  future: DayTargets[];
}

const MAX_TARGET_HISTORY = 100;

export interface PlanSlice {
  plan: { range: [IsoDate, IsoDate] | null; targets: DayTargets };
  targetHistory: TargetHistory;
  /** Change the horizon; overrides for days that stay in range are kept, others dropped. */
  setRange: (range: [IsoDate, IsoDate] | null) => void;
  /** Set one day's value; null (or the default value) removes the override. */
  setTarget: (row: RowKey, date: IsoDate, value: number | null) => void;
  /** Apply several edits at once (paste, fill, clear): one update, one undo step. */
  setTargets: (changes: readonly TargetChange[]) => void;
  /** Set a row for every day in range; null resets the row to its default. */
  applyToAll: (row: RowKey, value: number | null) => void;
  undoTargets: () => void;
  redoTargets: () => void;
}

const clamp = (row: RowKey, v: number) => {
  const d = ROW_BY_KEY[row];
  return Math.min(Math.max(v, d.min), d.max);
};

/** Row overrides after one edit; the same object when nothing changes. */
function applyChange(
  current: Partial<Record<IsoDate, number>>,
  { row, date, value }: TargetChange,
): Partial<Record<IsoDate, number>> {
  if (value === null || !Number.isFinite(value) || clamp(row, value) === ROW_BY_KEY[row].default) {
    if (!(date in current)) return current;
    return Object.fromEntries(Object.entries(current).filter(([d]) => d !== date));
  }
  const v = clamp(row, value);
  if (current[date] === v) return current;
  return { ...current, [date]: v };
}

/** State update for new targets: records an undo step and marks the solution stale. */
function commit(s: RootState, targets: DayTargets): Partial<RootState> {
  if (targets === s.plan.targets) return {};
  return {
    plan: { ...s.plan, targets },
    targetHistory: {
      past: [...s.targetHistory.past, s.plan.targets].slice(-MAX_TARGET_HISTORY),
      future: [],
    },
    solution: { ...s.solution, stale: true },
  };
}

export const createPlanSlice: StateCreator<RootState, [], [], PlanSlice> = (set) => ({
  plan: { range: null, targets: emptyTargets() },
  targetHistory: { past: [], future: [] },

  setRange: (range) =>
    set((s) => ({
      plan: { range, targets: pruneTargets(s.plan.targets, enumerateDays(range)) },
      // Snapshots of another horizon would bring back dropped days: start a new history.
      targetHistory: { past: [], future: [] },
      solution: { ...s.solution, stale: true },
    })),

  setTarget: (row, date, value) => set((s) => setTargetsIn(s, [{ row, date, value }])),

  setTargets: (changes) => set((s) => setTargetsIn(s, changes)),

  applyToAll: (row, value) =>
    set((s) => {
      const rowTargets: Partial<Record<IsoDate, number>> = {};
      if (value !== null && Number.isFinite(value)) {
        const v = clamp(row, value);
        if (v !== ROW_BY_KEY[row].default) {
          for (const day of enumerateDays(s.plan.range)) rowTargets[day] = v;
        }
      }
      const same =
        Object.keys(rowTargets).length === Object.keys(s.plan.targets[row]).length &&
        Object.entries(rowTargets).every(([d, v]) => s.plan.targets[row][d] === v);
      return same ? {} : commit(s, { ...s.plan.targets, [row]: rowTargets });
    }),

  undoTargets: () =>
    set((s) => {
      const prev = s.targetHistory.past.at(-1);
      if (!prev) return {};
      return {
        plan: { ...s.plan, targets: prev },
        targetHistory: {
          past: s.targetHistory.past.slice(0, -1),
          future: [s.plan.targets, ...s.targetHistory.future],
        },
        solution: { ...s.solution, stale: true },
      };
    }),

  redoTargets: () =>
    set((s) => {
      const next = s.targetHistory.future[0];
      if (!next) return {};
      return {
        plan: { ...s.plan, targets: next },
        targetHistory: {
          past: [...s.targetHistory.past, s.plan.targets],
          future: s.targetHistory.future.slice(1),
        },
        solution: { ...s.solution, stale: true },
      };
    }),
});

function setTargetsIn(s: RootState, changes: readonly TargetChange[]): Partial<RootState> {
  let targets = s.plan.targets;
  for (const change of changes) {
    const current = targets[change.row];
    const next = applyChange(current, change);
    if (next !== current) targets = { ...targets, [change.row]: next };
  }
  return commit(s, targets);
}
