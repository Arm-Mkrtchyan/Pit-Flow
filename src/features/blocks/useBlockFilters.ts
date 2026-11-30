import { create } from 'zustand';
import type { BlockFilters } from './useBlockListView';

export const DEFAULT_FILTERS: BlockFilters = {
  search: '',
  materials: [],
  cls: 'all',
  status: 'all',
  sort: 'id',
};

interface BlockFiltersState {
  filters: BlockFilters;
  /** Collapsed elevation groups. */
  collapsed: ReadonlySet<number>;
  setFilter: <K extends keyof BlockFilters>(key: K, value: BlockFilters[K]) => void;
  toggleGroup: (elevation: number) => void;
  /** Dependencies drawer (rendered by the page, outside the list's paste target). */
  depsOpen: boolean;
  setDepsOpen: (open: boolean) => void;
}

/**
 * Block-list filters and collapsed groups. In memory only (not saved), but outside the React
 * tree so they survive the remount on a language switch and leaving / returning to the page.
 */
export const useBlockFilters = create<BlockFiltersState>()((set) => ({
  filters: DEFAULT_FILTERS,
  collapsed: new Set(),
  depsOpen: false,
  setDepsOpen: (depsOpen) => set({ depsOpen }),
  setFilter: (key, value) => set((s) => ({ filters: { ...s.filters, [key]: value } })),
  toggleGroup: (elevation) =>
    set((s) => {
      const next = new Set(s.collapsed);
      if (next.has(elevation)) next.delete(elevation);
      else next.add(elevation);
      return { collapsed: next };
    }),
}));
