import type { MonthInput } from './calc';
import type { FleetRequest, FleetResponse } from './fleet.worker';
import type { MonthSolution } from './fleetModel';

export interface FleetSolveHandle {
  promise: Promise<MonthSolution[]>;
  cancel: () => void;
}

export class FleetSolveCancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

/** Solve the monthly fleet LPs in a fresh Web Worker (never on the main thread). */
export function solveFleetInWorker(months: MonthInput[]): FleetSolveHandle {
  const worker = new Worker(new URL('./fleet.worker.ts', import.meta.url), { type: 'module' });
  let rejectFn: (e: Error) => void = () => undefined;
  const promise = new Promise<MonthSolution[]>((resolve, reject) => {
    rejectFn = reject;
    worker.onmessage = (e: MessageEvent<FleetResponse>) => {
      worker.terminate();
      if (e.data.type === 'result') resolve(e.data.months);
      else reject(new Error(e.data.message));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Fleet worker failed to start'));
    };
  });
  const request: FleetRequest = { type: 'solve', months };
  worker.postMessage(request);
  return {
    promise,
    cancel: () => {
      worker.terminate();
      rejectFn(new FleetSolveCancelled());
    },
  };
}
