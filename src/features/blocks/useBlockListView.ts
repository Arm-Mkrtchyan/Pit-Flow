import { useMemo } from 'react';
import type { Block, BlockClass, BlockId, BlockUserInput } from '../../types/domain';
import { classifyBlock } from '../../shared/utils/blockClass';
import { effectiveBlock } from '../../shared/utils/effectiveBlock';
import { compareBlocks } from '../../shared/utils/ids';

export type SortKey = 'id' | 'remaining' | 'cu' | 'mo' | 'eq';
export type ClassFilter = BlockClass | 'all';
/**
 * Availability: exhausted (no stock left), locked (a parent still holds stock — the same rule as
 * the "locked" tag), otherwise available.
 */
export type BlockStatus = 'available' | 'locked' | 'exhausted';
export type StatusFilter = BlockStatus | 'all';

export interface BlockFilters {
  search: string;
  materials: string[];
  cls: ClassFilter;
  status: StatusFilter;
  sort: SortKey;
}

export interface BlockView {
  block: Block;
  cls: BlockClass;
  remaining: number;
  exhausted: boolean;
  /** All parent blocks. */
  dependsOn: BlockId[];
  /** Parents that still hold stock (block cannot be used yet). */
  lockedBy: BlockId[];
  status: BlockStatus;
}

export type ListRow =
  | { type: 'header'; key: string; elevation: number; count: number; collapsed: boolean }
  | { type: 'block'; key: string; view: BlockView };

const EPS = 1e-6;

export function buildBlockViews(
  blocks: Block[],
  inputs: Record<BlockId, BlockUserInput>,
  oreCutoffEq: number,
): BlockView[] {
  return blocks.map((fileBlock) => {
    const input = inputs[fileBlock.id];
    const block = effectiveBlock(fileBlock, input);
    const remaining = input?.remaining ?? block.weight;
    const lockedBy = (input?.dependsOn ?? []).filter((p) => (inputs[p]?.remaining ?? 0) > EPS);
    const exhausted = remaining <= EPS;
    return {
      block,
      cls: classifyBlock(block, oreCutoffEq),
      remaining,
      exhausted,
      dependsOn: input?.dependsOn ?? [],
      lockedBy,
      status: exhausted ? 'exhausted' : lockedBy.length > 0 ? 'locked' : 'available',
    };
  });
}

function compare(sort: SortKey, a: BlockView, b: BlockView): number {
  // Exhausted blocks always sink to the bottom of their group.
  if (a.exhausted !== b.exhausted) return a.exhausted ? 1 : -1;
  switch (sort) {
    case 'remaining':
      return b.remaining - a.remaining || compareBlocks(a.block, b.block);
    case 'cu':
    case 'mo':
    case 'eq':
      return b.block[sort] - a.block[sort] || compareBlocks(a.block, b.block);
    case 'id':
      return compareBlocks(a.block, b.block);
  }
}

/** Filter, sort and group blocks by elevation into a flat row list for a virtual list. */
export function useBlockListView(
  views: BlockView[],
  filters: BlockFilters,
  collapsed: ReadonlySet<number>,
): { rows: ListRow[]; shown: number } {
  return useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const filtered = views.filter(
      (v) =>
        (q === '' || v.block.id.toLowerCase().includes(q)) &&
        (filters.materials.length === 0 || filters.materials.includes(v.block.material)) &&
        (filters.cls === 'all' || v.cls === filters.cls) &&
        (filters.status === 'all' || v.status === filters.status),
    );

    const byElevation = new Map<number, BlockView[]>();
    for (const v of filtered) {
      const list = byElevation.get(v.block.elevation) ?? [];
      list.push(v);
      byElevation.set(v.block.elevation, list);
    }

    const rows: ListRow[] = [];
    [...byElevation.keys()]
      .sort((a, b) => b - a)
      .forEach((elevation) => {
        const list = byElevation.get(elevation) ?? [];
        const isCollapsed = collapsed.has(elevation);
        rows.push({
          type: 'header',
          key: `h:${elevation}`,
          elevation,
          count: list.length,
          collapsed: isCollapsed,
        });
        if (!isCollapsed) {
          list
            .sort((a, b) => compare(filters.sort, a, b))
            .forEach((view) => rows.push({ type: 'block', key: view.block.id, view }));
        }
      });
    return { rows, shown: filtered.length };
  }, [views, filters, collapsed]);
}
