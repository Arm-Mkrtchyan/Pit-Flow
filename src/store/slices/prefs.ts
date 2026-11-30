import type { StateCreator } from 'zustand';
import { detectLanguage, type Language } from '../../shared/i18n/t';
import type { RootState } from '../types';

export type ThemePreference = 'system' | 'light' | 'dark';

/** Side panels of the page layout; remembered across reloads. */
export interface LayoutPrefs {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

export const DEFAULT_LAYOUT: LayoutPrefs = { leftCollapsed: false, rightCollapsed: false };

/** User preferences that persist but are not solver settings (so "reset settings" keeps them). */
export interface PrefsSlice {
  language: Language;
  setLanguage: (language: Language) => void;
  themePref: ThemePreference;
  setThemePref: (pref: ThemePreference) => void;
  layout: LayoutPrefs;
  setLayout: (patch: Partial<LayoutPrefs>) => void;
}

export const createPrefsSlice: StateCreator<RootState, [], [], PrefsSlice> = (set) => ({
  language: detectLanguage(),
  setLanguage: (language) => set({ language }),
  themePref: 'system',
  setThemePref: (themePref) => set({ themePref }),
  layout: DEFAULT_LAYOUT,
  setLayout: (patch) => set((s) => ({ layout: { ...s.layout, ...patch } })),
});
