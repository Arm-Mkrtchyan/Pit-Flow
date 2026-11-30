import { t } from '../../shared/i18n/t';
import type { RowDescriptor } from '../../types/domain';
import type { CellStatus } from './diagnostics';

/** Symbol shown next to the status colour, so status never relies on colour alone. */
export const STATUS_SYMBOL: Record<CellStatus, string> = { ok: '✓', warn: '!', bad: '✕', na: '–' };

/** Status in words; limit rows say "within limit" / "over limit". */
export function statusText(desc: Pick<RowDescriptor, 'kind'>, status: CellStatus): string {
  if (desc.kind === 'limit' && (status === 'ok' || status === 'bad')) {
    return t(status === 'ok' ? 'status.limit.ok' : 'status.limit.bad');
  }
  return t(`status.${status}`);
}
