import { useState } from 'react';
import { Button, Popconfirm, Space, Tooltip } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { AcceptModal } from './AcceptModal';
import { useIsStale } from './useIsStale';
import { useUndoLast } from './useUndoLast';

/** Accept the current schedule (preview first; reduces remaining stock) and undo the last entry. */
export function AcceptControls() {
  const schedule = useAppStore((s) => s.solution.schedule);
  const stale = useIsStale();
  const undo = useUndoLast();
  const [preview, setPreview] = useState(false);

  return (
    <>
      <Space.Compact>
        {schedule && (
          <Tooltip title={stale ? t('accept.staleHint') : undefined}>
            <Button
              size="small"
              type="primary"
              ghost
              disabled={stale}
              onClick={() => setPreview(true)}
            >
              {t('accept.button')}
            </Button>
          </Tooltip>
        )}
        {undo.lastEntry && (
          <Popconfirm
            title={undo.title}
            description={undo.description}
            okText={undo.buttonText}
            cancelText={t('common.cancel')}
            onConfirm={undo.onUndo}
          >
            <Button size="small">{undo.buttonText}</Button>
          </Popconfirm>
        )}
      </Space.Compact>
      <AcceptModal open={preview} onClose={() => setPreview(false)} />
    </>
  );
}
