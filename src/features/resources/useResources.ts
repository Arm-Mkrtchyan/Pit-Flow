import { useCallback, useMemo, useState } from 'react';
import { App } from 'antd';
import { create } from 'zustand';
import { t } from '../../shared/i18n/t';
import { ActualsFormatError, parseActualsWorkbook, type ParsedActuals } from '../actuals';
import { downloadBlob } from '../export';
import {
  encodeResourceFile,
  readResourceFile,
  readResourceText,
  updateResourceCsv,
  type ResourceFile,
} from './resourceCsv';
import { actualTotals } from './totals';

interface ResourceFiles {
  actuals: { name: string; parsed: ParsedActuals } | null;
  /** `name` is shown on the page; `fileName` is the name the updated file downloads as. */
  resource: { name: string; fileName: string; file: ResourceFile } | null;
}

/**
 * Uploaded files, kept outside the React tree so they survive the remount on a language switch.
 * In memory only, not persisted (re-upload after a reload).
 */
const useFiles = create<ResourceFiles>()(() => ({ actuals: null, resource: null }));
const setActuals = (actuals: ResourceFiles['actuals']) => useFiles.setState({ actuals });
const setResource = (resource: ResourceFiles['resource']) => useFiles.setState({ resource });

/** Download name of the updated file when the resource data was pasted. */
const PASTED_FILE_NAME = 'resource.csv';

/** State of the resource page: the actual workbook and the resource file; the updated file is derived from both. */
export function useResources() {
  const { message } = App.useApp();
  const actuals = useFiles((s) => s.actuals);
  const resource = useFiles((s) => s.resource);
  const [loading, setLoading] = useState<'actuals' | 'resource' | null>(null);

  const fail = useCallback(
    (name: string, e: unknown) => {
      const error =
        e instanceof ActualsFormatError
          ? t('actuals.notFound')
          : e instanceof Error
            ? e.message
            : String(e);
      void message.error(t('import.failed', { name, error }));
    },
    [message],
  );

  const loadActuals = useCallback(
    async (f: File) => {
      setLoading('actuals');
      try {
        const parsed = await parseActualsWorkbook(await f.arrayBuffer());
        if (parsed.rows.length === 0) void message.warning(t('actuals.empty', { name: f.name }));
        setActuals({ name: f.name, parsed });
      } catch (e) {
        fail(f.name, e);
      } finally {
        setLoading(null);
      }
    },
    [fail, message],
  );

  const loadResource = useCallback(
    async (f: File) => {
      setLoading('resource');
      try {
        const file = readResourceFile(await f.arrayBuffer());
        setResource({ name: f.name, fileName: f.name, file });
      } catch (e) {
        fail(f.name, e);
      } finally {
        setLoading(null);
      }
    },
    [fail],
  );

  /** Resource file contents pasted from the clipboard instead of uploaded. */
  const loadResourceText = useCallback(
    (text: string) => {
      if (text.trim() === '') {
        void message.warning(t('import.paste.noText'));
        return;
      }
      setResource({
        name: t('resources.paste.name'),
        fileName: PASTED_FILE_NAME,
        file: readResourceText(text),
      });
    },
    [message],
  );

  const totals = useMemo(() => (actuals ? actualTotals(actuals.parsed.rows) : null), [actuals]);
  const result = useMemo(
    () => (resource && totals ? updateResourceCsv(resource.file.text, totals) : null),
    [resource, totals],
  );

  const download = useCallback(() => {
    if (!resource || !result) return;
    const bytes = encodeResourceFile(resource.file, result.text);
    downloadBlob(new Blob([bytes], { type: 'text/csv' }), resource.fileName);
  }, [resource, result]);

  return {
    actuals,
    resource,
    loading,
    loadActuals,
    loadResource,
    loadResourceText,
    result,
    download,
  };
}
