import { useState, type ReactNode } from 'react';
import { Button, Drawer, Layout, Segmented, Select, Tooltip, Typography } from 'antd';
import { t } from '../shared/i18n/t';
import { WIDE_QUERY } from '../shared/layout';
import { useMediaQuery } from '../shared/ui/useMediaQuery';
import { dimmedStyle, useInert } from '../shared/ui/useInert';
import { useAppStore } from '../store';
import { LanguageSwitch } from './LanguageSwitch';
import { PAGES, navigate, pageHref, type PageId } from './routes';
import { ThemeSwitch } from './ThemeSwitch';
import { useThemeMode } from './useThemeMode';
import styles from './AppLayout.module.css';
import logoUrl from '../assets/pit-flow-logo-transparent.webp';
import logoDarkUrl from '../assets/pit-flow-logo-dark.svg';

const { Header, Sider, Content } = Layout;

/** Below this width the page tabs use the small size so they fit next to the controls. */
const ROOMY = '(min-width: 1280px)';
/** Below this width the page tabs do not fit at all: a select instead. */
const TABS_FIT = '(min-width: 1000px)';

interface AppLayoutProps {
  page: PageId;
  children: ReactNode;
}

/** Compact header (logo → home, page switch, theme, language) above the current page. */
export function AppLayout({ page, children }: AppLayoutProps) {
  // Dependency mode of the block list disables everything else.
  const dim = useAppStore((s) => s.depEditing);
  const headerRef = useInert<HTMLElement>(dim);
  const mode = useThemeMode();
  const roomy = useMediaQuery(ROOMY);
  const tabsFit = useMediaQuery(TABS_FIT);
  return (
    <Layout className={styles.root}>
      <Header ref={headerRef} className={styles.header} style={dimmedStyle(dim)}>
        <a href={pageHref('home')} className={styles.titleLink} title={t('page.home')}>
          <img
            src={mode === 'dark' ? logoDarkUrl : logoUrl}
            alt={t('app.title')}
            className={styles.logo}
          />
        </a>
        {page === 'home' ? (
          <Typography.Text type="secondary" className={styles.subtitle}>
            {t('app.subtitle')}
          </Typography.Text>
        ) : (
          <nav aria-label={t('layout.nav')} className={styles.nav}>
            {tabsFit ? (
              <Segmented<PageId>
                size={roomy ? 'middle' : 'small'}
                value={page}
                onChange={navigate}
                options={PAGES.map((p) => ({ value: p.id, label: t(p.titleKey) }))}
              />
            ) : (
              <Select<PageId>
                size="small"
                value={page}
                onChange={navigate}
                aria-label={t('layout.nav')}
                popupMatchSelectWidth={false}
                style={{ minWidth: 180 }}
                options={PAGES.map((p) => ({ value: p.id, label: t(p.titleKey) }))}
              />
            )}
          </nav>
        )}
        <div className={styles.headerRight}>
          <ThemeSwitch />
          <LanguageSwitch />
        </div>
      </Header>
      {children}
    </Layout>
  );
}

interface PageColumnsProps {
  left?: ReactNode;
  center: ReactNode;
  right?: ReactNode;
  centerLabel: string;
  leftLabel?: string;
  rightLabel?: string;
}

/**
 * Optional panel on the left (block list), page content in the centre, optional right panel.
 * On wide screens the side panels are columns that can be collapsed to a narrow strip (the state
 * is remembered); on narrower screens they open as drawers from buttons above the content.
 */
export function PageColumns({
  left,
  center,
  right,
  centerLabel,
  leftLabel = t('layout.blocks'),
  rightLabel,
}: PageColumnsProps) {
  const wide = useMediaQuery(WIDE_QUERY);
  const layout = useAppStore((s) => s.layout);
  const setLayout = useAppStore((s) => s.setLayout);
  const [drawer, setDrawer] = useState<'left' | 'right' | null>(null);
  const dim = useAppStore((s) => s.depEditing);
  const contentRef = useInert<HTMLElement>(dim);
  const rightRef = useInert<HTMLDivElement>(dim);

  if (!wide) {
    return (
      <Layout>
        <Content
          ref={contentRef}
          className={styles.content}
          style={dimmedStyle(dim)}
          aria-label={centerLabel}
        >
          {(left !== undefined || right !== undefined) && (
            <div className={styles.panelBar}>
              {left !== undefined && (
                <Button size="small" onClick={() => setDrawer('left')}>
                  {leftLabel}
                </Button>
              )}
              {right !== undefined && (
                <Button size="small" onClick={() => setDrawer('right')}>
                  {rightLabel ?? t('layout.showPanel')}
                </Button>
              )}
            </div>
          )}
          {center}
        </Content>
        {left !== undefined && (
          <Drawer
            placement="left"
            width="min(380px, 92vw)"
            title={leftLabel}
            open={drawer === 'left'}
            onClose={() => setDrawer(null)}
            styles={{ body: { padding: 12, display: 'flex', flexDirection: 'column' } }}
          >
            {left}
          </Drawer>
        )}
        {right !== undefined && (
          <Drawer
            placement="right"
            width="min(340px, 92vw)"
            title={rightLabel}
            open={drawer === 'right'}
            onClose={() => setDrawer(null)}
            styles={{ body: { padding: 12 } }}
          >
            {right}
          </Drawer>
        )}
      </Layout>
    );
  }

  return (
    <Layout>
      {left !== undefined && (
        <Sider
          width={340}
          theme="light"
          className={styles.sider}
          aria-label={leftLabel}
          collapsible
          collapsed={layout.leftCollapsed}
          collapsedWidth={40}
          trigger={null}
        >
          <PanelToggle
            side="left"
            collapsed={layout.leftCollapsed}
            disabled={dim}
            onToggle={() => setLayout({ leftCollapsed: !layout.leftCollapsed })}
          />
          <div hidden={layout.leftCollapsed} className={styles.panelBody}>
            {left}
          </div>
        </Sider>
      )}
      <Content
        ref={contentRef}
        className={styles.content}
        style={dimmedStyle(dim)}
        aria-label={centerLabel}
      >
        {center}
      </Content>
      {right !== undefined && (
        <Sider
          ref={rightRef}
          style={dimmedStyle(dim)}
          width={300}
          theme="light"
          className={styles.sider}
          aria-label={rightLabel}
          collapsible
          collapsed={layout.rightCollapsed}
          collapsedWidth={40}
          trigger={null}
        >
          <PanelToggle
            side="right"
            collapsed={layout.rightCollapsed}
            onToggle={() => setLayout({ rightCollapsed: !layout.rightCollapsed })}
          />
          <div hidden={layout.rightCollapsed}>{right}</div>
        </Sider>
      )}
    </Layout>
  );
}

function PanelToggle({
  side,
  collapsed,
  disabled,
  onToggle,
}: {
  side: 'left' | 'right';
  collapsed: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const label = collapsed ? t('layout.showPanel') : t('layout.hidePanel');
  // Arrow points where the panel will move: out of the way when open, back in when collapsed.
  const pointsRight = side === 'left' ? collapsed : !collapsed;
  return (
    <Tooltip title={label} placement={side === 'left' ? 'right' : 'left'}>
      <Button
        size="small"
        className={side === 'left' ? styles.panelToggleLeft : styles.panelToggle}
        aria-label={label}
        aria-expanded={!collapsed}
        disabled={disabled}
        onClick={onToggle}
        icon={<Chevron direction={pointsRight ? 'right' : 'left'} />}
      />
    </Tooltip>
  );
}

/** Double chevron drawn inline (no icon dependency), centred in its box. */
function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', transform: direction === 'left' ? 'scaleX(-1)' : undefined }}
    >
      <path d="M3.5 3.5 8 8l-4.5 4.5M8.5 3.5 13 8l-4.5 4.5" />
    </svg>
  );
}
