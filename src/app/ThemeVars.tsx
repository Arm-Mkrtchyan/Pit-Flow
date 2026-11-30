import { useLayoutEffect } from 'react';
import { theme } from 'antd';
import type { ThemeMode } from './theme';

/**
 * Publishes a few theme tokens as CSS variables on <html> (`--pf-*`), so CSS modules can follow
 * the light/dark theme without hard-coded colours, and sets `data-theme` (the Benchline page
 * observes it). Renders nothing.
 */
export function ThemeVars({ mode }: { mode: ThemeMode }) {
  const { token } = theme.useToken();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    const vars: Record<string, string> = {
      '--pf-bg-layout': token.colorBgLayout,
      '--pf-bg-container': token.colorBgContainer,
      '--pf-border': token.colorBorderSecondary,
      '--pf-text': token.colorText,
      '--pf-text-secondary': token.colorTextSecondary,
      '--pf-fill-alter': token.colorFillAlter,
      '--pf-fill-hover': token.colorFillTertiary,
      '--pf-fill-section': token.colorFillQuaternary,
      '--pf-primary': token.colorPrimary,
      '--pf-primary-bg': token.colorPrimaryBg,
      '--pf-error': token.colorError,
      '--pf-warning': token.colorWarning,
      '--pf-focus-ring': `0 0 0 2px ${token.colorPrimary}`,
      // Selected grid cells: translucent primary over whatever status colour the cell has.
      '--pf-selection': `${token.colorPrimary}2e`,
    };
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  }, [mode, token]);
  return null;
}
