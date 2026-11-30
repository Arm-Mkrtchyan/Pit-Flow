import { useSyncExternalStore } from 'react';
import { useAppStore } from '../store';
import type { ThemeMode } from './theme';

const QUERY = '(prefers-color-scheme: dark)';

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

const systemDark = () => window.matchMedia(QUERY).matches;

/** Effective colour mode: the user's choice, or the operating system's when set to "system". */
export function useThemeMode(): ThemeMode {
  const pref = useAppStore((s) => s.themePref);
  const dark = useSyncExternalStore(subscribe, systemDark);
  if (pref === 'system') return dark ? 'dark' : 'light';
  return pref;
}
