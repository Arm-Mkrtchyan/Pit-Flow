import { HistoryDrawer } from './HistoryDrawer';
import { ScheduleTable } from './ScheduleTable';
import { SolveToolbar } from './SolveToolbar';

export function SchedulePanel() {
  return (
    <>
      <SolveToolbar />
      <ScheduleTable />
      <HistoryDrawer />
    </>
  );
}
