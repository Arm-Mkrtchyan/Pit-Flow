import { Select } from 'antd';
import { t } from '../shared/i18n/t';
import { useAppStore } from '../store';
import type { ThemePreference } from '../store/slices/prefs';

/** Colour theme: follow the system ("Auto"), light or dark. */
export function ThemeSwitch() {
  const pref = useAppStore((s) => s.themePref);
  const setPref = useAppStore((s) => s.setThemePref);
  return (
    <Select<ThemePreference>
      size="small"
      value={pref}
      onChange={setPref}
      aria-label={t('theme.label')}
      title={t('theme.label')}
      popupMatchSelectWidth={false}
      style={{ width: 92 }}
      options={[
        { value: 'system', label: t('theme.system'), title: t('theme.systemHint') },
        { value: 'light', label: t('theme.light') },
        { value: 'dark', label: t('theme.dark') },
      ]}
    />
  );
}
