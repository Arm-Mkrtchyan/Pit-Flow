import { useCallback } from 'react';
import { App } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';

/** Undo of the latest history entry (acceptance or actuals import), with its texts. */
export function useUndoLast() {
  const { message } = App.useApp();
  const lastEntry = useAppStore((s) => s.history[0]);
  const undo = useAppStore((s) => s.undoLastAcceptance);
  const isActuals = lastEntry?.kind === 'actuals';

  const onUndo = useCallback(() => {
    const r = undo();
    if (r.ok) void message.success(t('undo.done'));
    else if (r.reason === 'missing')
      void message.error(t('undo.missing', { blocks: r.missing.join(', ') }));
  }, [undo, message]);

  return {
    lastEntry,
    onUndo,
    title: t(isActuals ? 'undo.confirmTitleActuals' : 'undo.confirmTitle'),
    description: lastEntry
      ? t(isActuals ? 'undo.confirmActuals' : 'undo.confirm', {
          blocks: Object.keys(lastEntry.before).length,
          start: lastEntry.range[0],
          end: lastEntry.range[1],
        })
      : '',
    buttonText: t(isActuals ? 'undo.buttonActuals' : 'undo.button'),
  };
}
