import { theme as antdTheme, type ThemeConfig } from 'antd';

export type ThemeMode = 'light' | 'dark';

/**
 * Palette of the redesign (fixtures/pitflow-redesign/DESIGN_SPEC.md). The primary colour is
 * the brand brown darkened for contrast: #8A5B20 on white is ~6:1 (the old #b4652a was ~4:1,
 * below WCAG AA for text); on the dark canvas the light amber #E9AA54 is used instead.
 */
const PALETTE: Record<
  ThemeMode,
  { canvas: string; surface: string; border: string; text: string; muted: string; primary: string }
> = {
  light: {
    canvas: '#F5F7FA',
    surface: '#FFFFFF',
    border: '#DCE2EA',
    text: '#182230',
    muted: '#526174',
    primary: '#8A5B20',
  },
  dark: {
    canvas: '#10151E',
    surface: '#19212D',
    border: '#303B4A',
    text: '#E2E8F0',
    muted: '#A8B5C7',
    primary: '#E9AA54',
  },
};

const FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif";

export function buildTheme(mode: ThemeMode): ThemeConfig {
  const p = PALETTE[mode];
  return {
    algorithm: mode === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: p.primary,
      colorInfo: p.primary,
      colorLink: p.primary,
      colorBgLayout: p.canvas,
      colorBgContainer: p.surface,
      colorBgElevated: p.surface,
      colorBorder: p.border,
      colorBorderSecondary: p.border,
      colorSplit: p.border,
      colorText: p.text,
      colorTextSecondary: p.muted,
      fontFamily: FONT_FAMILY,
      fontSize: 13,
      borderRadius: 6,
      borderRadiusSM: 4,
      controlHeight: 30,
    },
    components: {
      Layout: { headerBg: p.surface, siderBg: p.surface, bodyBg: p.canvas, headerHeight: 48 },
      // Dark amber needs dark text on primary buttons to stay readable.
      Button: mode === 'dark' ? { primaryColor: '#10151E' } : {},
      Table: { headerBg: mode === 'dark' ? '#202a38' : '#F0F3F7' },
    },
  };
}
