import type { CalcInput, MonthInput } from './calc';
import type { FleetRequest, FleetResponse } from './fleet.worker';
import type { MonthSolution } from './fleetModel';
import type { TruckPlanResult } from './truckPlan';

export interface WorkerHandle<T> {
  promise: Promise<T>;
  cancel: () => void;
}

export class FleetSolveCancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

/** Run one request in a fresh Web Worker (never on the main thread). */
function runInWorker<T>(
  request: FleetRequest,
  pick: (msg: FleetResponse) => T | undefined,
): WorkerHandle<T> {
  const worker = new Worker(new URL('./fleet.worker.ts', import.meta.url), { type: 'module' });
  let rejectFn: (e: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    rejectFn = reject;
    worker.onmessage = (e: MessageEvent<FleetResponse>) => {
      worker.terminate();
      const value = pick(e.data);
      if (value !== undefined) resolve(value);
      else reject(new Error(e.data.type === 'error' ? e.data.message : 'Unexpected worker reply'));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Fleet worker failed to start'));
    };
  });
  worker.postMessage(request);
  return {
    promise,
    cancel: () => {
      worker.terminate();
      rejectFn(new FleetSolveCancelled());
    },
  };
}

/** Solve the monthly fleet LPs (trucks per type). */
export const solveFleetInWorker = (months: MonthInput[]): WorkerHandle<MonthSolution[]> =>
  runInWorker({ type: 'solve', months }, (msg) => (msg.type === 'result' ? msg.months : undefined));

/** Solve the work plan of every truck (excavator and site per month). */
export const solveTruckPlanInWorker = (input: CalcInput): WorkerHandle<TruckPlanResult> =>
  runInWorker({ type: 'plan', input }, (msg) => (msg.type === 'plan' ? msg.plan : undefined));
