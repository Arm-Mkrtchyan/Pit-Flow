/// <reference lib="webworker" />
import highsLoader from 'highs';
import wasmUrl from 'highs/runtime?url';
import type { HighsLike } from '../solver';
import type { CalcInput, MonthInput } from './calc';
import { solveMonth, type MonthSolution } from './fleetModel';
import { solveTruckPlan, type TruckPlanResult } from './truckPlan';

export type FleetRequest =
  { type: 'solve'; months: MonthInput[] } | { type: 'plan'; input: CalcInput };
export type FleetResponse =
  | { type: 'result'; months: MonthSolution[] }
  | { type: 'plan'; plan: TruckPlanResult }
  | { type: 'error'; message: string };

const post = (msg: FleetResponse) => self.postMessage(msg);

self.onmessage = async (event: MessageEvent<FleetRequest>) => {
  try {
    const highs: HighsLike = await highsLoader({ locateFile: () => wasmUrl });
    const req = event.data;
    if (req.type === 'solve') {
      post({ type: 'result', months: req.months.map((m) => solveMonth(highs, m)) });
    } else {
      post({ type: 'plan', plan: solveTruckPlan(highs, req.input) });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
