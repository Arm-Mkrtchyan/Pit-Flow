/// <reference lib="webworker" />
import highsLoader from 'highs';
import wasmUrl from 'highs/runtime?url';
import type { HighsLike } from '../solver';
import type { MonthInput } from './calc';
import { solveMonth, type MonthSolution } from './fleetModel';

export type FleetRequest = { type: 'solve'; months: MonthInput[] };
export type FleetResponse =
  { type: 'result'; months: MonthSolution[] } | { type: 'error'; message: string };

const post = (msg: FleetResponse) => self.postMessage(msg);

self.onmessage = async (event: MessageEvent<FleetRequest>) => {
  if (event.data.type !== 'solve') return;
  try {
    const highs: HighsLike = await highsLoader({ locateFile: () => wasmUrl });
    post({ type: 'result', months: event.data.months.map((m) => solveMonth(highs, m)) });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
