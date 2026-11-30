import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Drawer,
  Empty,
  Input,
  Space,
  Table,
  Tag,
  Typography,
  theme,
} from 'antd';
import { t, unit } from '../../shared/i18n/t';
import { fmtTonnes } from '../../shared/format';
import { compareBlocks } from '../../shared/utils/ids';
import { useAppStore } from '../../store';
import type { BlockId } from '../../types/domain';
import { useBlockFilters } from './useBlockFilters';
import { buildBlockViews, type BlockStatus, type BlockView } from './useBlockListView';
import styles from './BlockList.module.css';

const STATUS_TAG: Record<BlockStatus, string> = {
  available: 'success',
  locked: 'warning',
  exhausted: 'default',
};

/**
 * Dependencies of all blocks: a searchable table (parents, children, availability) and, for the
 * selected block, its neighbourhood — ancestors above, descendants below, arrows from the
 * prerequisite to the dependent block. Editing opens the block dialog (same validation).
 */
export function DependencyDrawer() {
  const open = useBlockFilters((s) => s.depsOpen);
  const setOpen = useBlockFilters((s) => s.setDepsOpen);
  const onClose = () => setOpen(false);
  const blocks = useAppStore((s) => s.blocks);
  const inputs = useAppStore((s) => s.userInputs);
  const cutoff = useAppStore((s) => s.settings.oreCutoffEq);
  const threshold = useAppStore((s) => s.settings.releaseThreshold);
  const openBlock = useAppStore((s) => s.openBlock);
  const [search, setSearch] = useState('');
  const [onlyLinked, setOnlyLinked] = useState(true);
  const [selected, setSelected] = useState<BlockId | null>(null);

  const views = useMemo(() => buildBlockViews(blocks, inputs, cutoff), [blocks, inputs, cutoff]);
  const byId = useMemo(() => new Map(views.map((v) => [v.block.id, v])), [views]);
  const children = useMemo(() => {
    const m = new Map<BlockId, BlockId[]>();
    for (const v of views) {
      for (const p of v.dependsOn) m.set(p, [...(m.get(p) ?? []), v.block.id]);
    }
    return m;
  }, [views]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return views
      .filter(
        (v) =>
          (!onlyLinked || v.dependsOn.length > 0 || children.has(v.block.id)) &&
          (q === '' || v.block.id.toLowerCase().includes(q)),
      )
      .sort((a, b) => compareBlocks(a.block, b.block));
  }, [views, children, search, onlyLinked]);

  const tag = (id: BlockId) => (
    <Tag
      key={id}
      bordered={false}
      className={styles.depTag}
      onClick={(e) => {
        e.stopPropagation();
        setSelected(id);
      }}
    >
      {id}
    </Tag>
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="min(920px, 96vw)"
      title={t('deps.title')}
      destroyOnHidden
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('deps.rule', { threshold: fmtTonnes(threshold) })}
      />
      {selected && byId.has(selected) ? (
        <Neighbourhood
          id={selected}
          byId={byId}
          kids={children}
          onSelect={setSelected}
          onEdit={(id) => openBlock(id)}
        />
      ) : (
        <Typography.Paragraph type="secondary">{t('deps.pick')}</Typography.Paragraph>
      )}
      <Space wrap style={{ margin: '12px 0 8px' }}>
        <Input.Search
          allowClear
          placeholder={t('blocks.search')}
          aria-label={t('blocks.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 220 }}
        />
        <Checkbox checked={onlyLinked} onChange={(e) => setOnlyLinked(e.target.checked)}>
          {t('deps.onlyLinked')}
        </Checkbox>
      </Space>
      <Table<BlockView>
        size="small"
        rowKey={(v) => v.block.id}
        dataSource={rows}
        pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
        locale={{ emptyText: <Empty description={t('deps.none')} /> }}
        rowClassName={(v) =>
          (v.block.id === selected ? styles.depRowSelected : styles.depRow) ?? ''
        }
        onRow={(v) => ({
          onClick: () => setSelected(v.block.id),
          onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setSelected(v.block.id);
            }
          },
          tabIndex: 0,
          'aria-selected': v.block.id === selected,
        })}
        columns={[
          { title: t('export.block'), render: (_, v) => <strong>{v.block.id}</strong> },
          {
            title: t('deps.class'),
            render: (_, v) => `${v.block.material} · ${t(`class.${v.cls}`)}`,
          },
          {
            title: `${t('deps.remaining')} (${unit('t')})`,
            align: 'right',
            render: (_, v) => fmtTonnes(v.remaining),
          },
          {
            title: t('deps.status'),
            render: (_, v) => (
              <Tag color={STATUS_TAG[v.status]}>{t(`blocks.status.${v.status}`)}</Tag>
            ),
          },
          {
            title: t('deps.parents'),
            render: (_, v) => (v.dependsOn.length ? v.dependsOn.map(tag) : '—'),
          },
          {
            title: t('deps.children'),
            render: (_, v) => {
              const kids = children.get(v.block.id) ?? [];
              return kids.length ? kids.map(tag) : '—';
            },
          },
        ]}
      />
    </Drawer>
  );
}

const NODE_W = 132;
const NODE_H = 46;
const GAP_X = 16;
const GAP_Y = 44;
const MAX_DEPTH = 3;
const MAX_PER_LEVEL = 8;

/** Selected block with its ancestors (above) and descendants (below), up to 3 levels each. */
function Neighbourhood({
  id,
  byId,
  kids,
  onSelect,
  onEdit,
}: {
  id: BlockId;
  byId: ReadonlyMap<BlockId, BlockView>;
  kids: ReadonlyMap<BlockId, BlockId[]>;
  onSelect: (id: BlockId) => void;
  onEdit: (id: BlockId) => void;
}) {
  const { token } = theme.useToken();
  const layout = useMemo(() => {
    // Breadth-first by level: negative = ancestors, positive = descendants.
    const level = new Map<BlockId, number>([[id, 0]]);
    const walk = (next: (b: BlockId) => readonly BlockId[], dir: 1 | -1) => {
      let frontier = [id];
      for (let d = 1; d <= MAX_DEPTH && frontier.length > 0; d++) {
        const nf: BlockId[] = [];
        for (const b of frontier) {
          for (const n of next(b)) {
            if (level.has(n) || !byId.has(n)) continue;
            level.set(n, d * dir);
            nf.push(n);
          }
        }
        frontier = nf;
      }
    };
    walk((b) => byId.get(b)?.dependsOn ?? [], -1);
    walk((b) => kids.get(b) ?? [], 1);

    const levels = new Map<number, BlockId[]>();
    for (const [b, l] of level) levels.set(l, [...(levels.get(l) ?? []), b]);
    const keys = [...levels.keys()].sort((a, b) => a - b);
    const hidden = new Map<number, number>();
    for (const k of keys) {
      const list = (levels.get(k) ?? []).sort();
      if (list.length > MAX_PER_LEVEL) hidden.set(k, list.length - MAX_PER_LEVEL);
      levels.set(k, list.slice(0, MAX_PER_LEVEL));
    }
    const widest = Math.max(
      ...keys.map((k) => (levels.get(k)?.length ?? 0) + (hidden.has(k) ? 1 : 0)),
    );
    const width = Math.max(widest * (NODE_W + GAP_X) - GAP_X, NODE_W) + 8;
    const pos = new Map<BlockId, { x: number; y: number }>();
    keys.forEach((k, row) => {
      const list = levels.get(k) ?? [];
      const n = list.length + (hidden.has(k) ? 1 : 0);
      const start = (width - (n * (NODE_W + GAP_X) - GAP_X)) / 2;
      list.forEach((b, i) =>
        pos.set(b, { x: start + i * (NODE_W + GAP_X), y: 4 + row * (NODE_H + GAP_Y) }),
      );
    });
    const height = keys.length * (NODE_H + GAP_Y) - GAP_Y + 8;
    const extra = keys
      .filter((k) => hidden.has(k))
      .map((k) => {
        const list = levels.get(k) ?? [];
        const last = list[list.length - 1];
        const p = last ? pos.get(last) : undefined;
        return { count: hidden.get(k) ?? 0, x: (p?.x ?? 0) + NODE_W + GAP_X, y: p?.y ?? 0 };
      });
    return { pos, width, height, extra };
  }, [id, byId, kids]);

  const statusColor: Record<BlockStatus, string> = {
    available: token.colorSuccess,
    locked: token.colorWarning,
    exhausted: token.colorTextQuaternary,
  };
  const edges: Array<{ from: BlockId; to: BlockId }> = [];
  for (const b of layout.pos.keys()) {
    for (const p of byId.get(b)?.dependsOn ?? []) {
      if (layout.pos.has(p)) edges.push({ from: p, to: b });
    }
  }
  const sel = byId.get(id);

  return (
    <div className={styles.depGraph}>
      <Space wrap style={{ marginBottom: 8 }}>
        <Typography.Text strong>{t('deps.neighbourhood', { id })}</Typography.Text>
        {sel && <Tag color={STATUS_TAG[sel.status]}>{t(`blocks.status.${sel.status}`)}</Tag>}
        {sel && sel.lockedBy.length > 0 && (
          <Typography.Text type="secondary">
            {t('blocks.lockedBy', { parents: sel.lockedBy.join(', ') })}
          </Typography.Text>
        )}
        <Button size="small" onClick={() => onEdit(id)}>
          {t('deps.edit')}
        </Button>
      </Space>
      <div className={styles.depGraphScroll}>
        <svg
          width={layout.width}
          height={layout.height}
          role="group"
          aria-label={t('deps.graphLabel', { id })}
        >
          <defs>
            <marker
              id="dep-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 z" fill={token.colorTextSecondary} />
            </marker>
          </defs>
          {edges.map(({ from, to }) => {
            const a = layout.pos.get(from);
            const b = layout.pos.get(to);
            if (!a || !b) return null;
            const x1 = a.x + NODE_W / 2;
            const y1 = a.y + NODE_H;
            const x2 = b.x + NODE_W / 2;
            const y2 = b.y - 2;
            const my = (y1 + y2) / 2;
            return (
              <path
                key={`${from}>${to}`}
                d={`M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}`}
                fill="none"
                stroke={token.colorTextSecondary}
                strokeWidth={1.2}
                markerEnd="url(#dep-arrow)"
              />
            );
          })}
          {[...layout.pos].map(([b, p]) => {
            const v = byId.get(b);
            if (!v) return null;
            const isSel = b === id;
            const label = `${b}, ${t(`blocks.status.${v.status}`)}, ${fmtTonnes(v.remaining)} ${unit('t')}`;
            return (
              <g
                key={b}
                transform={`translate(${p.x} ${p.y})`}
                role="button"
                tabIndex={0}
                aria-label={label}
                className={styles.depNode}
                onClick={() => onSelect(b)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(b);
                  }
                }}
              >
                <title>{label}</title>
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={5}
                  fill={isSel ? token.colorPrimaryBg : token.colorBgContainer}
                  stroke={isSel ? token.colorPrimary : token.colorBorder}
                  strokeWidth={isSel ? 2 : 1}
                />
                <rect width={4} height={NODE_H} rx={2} fill={statusColor[v.status]} />
                <text x={12} y={19} fontSize={12} fontWeight={600} fill={token.colorText}>
                  {b}
                </text>
                <text x={12} y={36} fontSize={11} fill={token.colorTextSecondary}>
                  {`${fmtTonnes(v.remaining)} ${unit('t')} · ${t(`blocks.status.${v.status}`)}`}
                </text>
              </g>
            );
          })}
          {layout.extra.map((e) => (
            <text
              key={`more-${e.y}`}
              x={e.x}
              y={e.y + NODE_H / 2 + 4}
              fontSize={12}
              fill={token.colorTextSecondary}
            >
              {t('deps.more', { count: e.count })}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
