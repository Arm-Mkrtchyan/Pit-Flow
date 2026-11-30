import { useMemo } from 'react';
import {
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Row,
  Space,
  Table,
  Tabs,
  Typography,
  Upload,
  theme,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { t } from '../../shared/i18n/t';
import { fmtInt, fmtSignedInt } from '../../shared/format';
import { STICKY_HEADER } from '../../shared/layout';
import { fromIso, toIso } from '../calendar';
import { categoryView, rowLabelKey, type Execution } from './compute';
import {
  DEVIATION_SECTIONS,
  SECTION_CATEGORIES,
  type DeviationCategory,
  type DeviationRow,
  type DeviationSection,
} from './types';
import { useDeviation } from './useDeviation';

const fmtDate = (d: string) => fromIso(d).format('DD.MM.YYYY');
/** Zero tonnes are shown as "-", like the planners' report. */
const tonnes = (v: number | null) => (v === null ? '—' : Math.round(v) === 0 ? '-' : fmtInt(v));

const GROUP_KEY: Record<DeviationCategory, `deviation.group.${DeviationCategory}`> = {
  crusher: 'deviation.group.crusher',
  osp: 'deviation.group.osp',
  overburden: 'deviation.group.overburden',
};

const SECTION_KEY: Record<DeviationSection, `deviation.section.${DeviationSection}`> = {
  ore: 'deviation.section.ore',
  overburden: 'deviation.section.overburden',
};

function ExecCell({ e, danger }: { e: Execution | null; danger: string }) {
  if (!e) return null;
  const color = e.diff < -0.5 ? danger : undefined;
  return <span style={{ color, fontWeight: 600 }}>{fmtSignedInt(e.diff)}</span>;
}

/** One section's table (ore or overburden): only that section's category groups. */
function SectionTable({ section, rows }: { section: DeviationSection; rows: DeviationRow[] }) {
  const { token } = theme.useToken();
  const categories = SECTION_CATEGORIES[section];

  // Date cell spans the block rows and the subtotal of its date.
  const dateSpan = useMemo(() => {
    const span = new Map<string, number>();
    let i = 0;
    while (i < rows.length) {
      const r = rows[i];
      if (!r || r.kind === 'total') break;
      let j = i;
      while (j < rows.length && rows[j]?.date === r.date && rows[j]?.kind !== 'total') j++;
      span.set(r.key, j - i);
      for (let k = i + 1; k < j; k++) span.set(rows[k]?.key ?? '', 0);
      i = j;
    }
    return span;
  }, [rows]);

  const columns = useMemo<ColumnsType<DeviationRow>>(() => {
    const groups = categories.map((c) => ({
      key: c,
      title: t(GROUP_KEY[c]),
      children: [
        {
          key: `${c}-order`,
          title: t('deviation.sub.order'),
          width: 92,
          align: 'right' as const,
          render: (_: unknown, r: DeviationRow) => tonnes(categoryView(r, c).order),
        },
        {
          key: `${c}-plan`,
          title: t('deviation.sub.plan'),
          width: 92,
          align: 'right' as const,
          render: (_: unknown, r: DeviationRow) => tonnes(categoryView(r, c).plan),
        },
        {
          key: `${c}-fact`,
          title: t('deviation.sub.fact'),
          width: 92,
          align: 'right' as const,
          render: (_: unknown, r: DeviationRow) => tonnes(categoryView(r, c).fact),
        },
        {
          key: `${c}-execOrder`,
          title: t('deviation.sub.execOrder'),
          width: 96,
          align: 'right' as const,
          render: (_: unknown, r: DeviationRow) => (
            <ExecCell e={categoryView(r, c).execOrder} danger={token.colorError} />
          ),
        },
        {
          key: `${c}-execPlan`,
          title: t('deviation.sub.execPlan'),
          width: 96,
          align: 'right' as const,
          render: (_: unknown, r: DeviationRow) => (
            <ExecCell e={categoryView(r, c).execPlan} danger={token.colorError} />
          ),
        },
      ],
    }));
    return [
      {
        key: 'date',
        title: t('deviation.col.date'),
        width: 110,
        fixed: 'left',
        onCell: (r) =>
          r.kind === 'total' ? { colSpan: 2 } : { rowSpan: dateSpan.get(r.key) ?? 1 },
        render: (_, r) =>
          r.kind === 'total' ? t('deviation.total') : r.date ? fmtDate(r.date) : '',
      },
      {
        key: 'block',
        title: t('deviation.col.block'),
        width: 120,
        fixed: 'left',
        onCell: (r) => (r.kind === 'total' ? { colSpan: 0 } : {}),
        render: (_, r) => {
          const key = rowLabelKey(r);
          return key ? t(key) : r.block;
        },
      },
      ...groups,
    ];
  }, [categories, dateSpan, token.colorError]);

  return (
    <Table<DeviationRow>
      size="small"
      bordered
      rowKey="key"
      pagination={false}
      dataSource={rows}
      columns={columns}
      scroll={{ x: 230 + categories.length * 468 }}
      sticky={STICKY_HEADER}
      onRow={(r) =>
        r.kind === 'block'
          ? {}
          : {
              style: {
                fontWeight: 600,
                background: r.kind === 'total' ? token.colorWarningBg : token.colorFillAlter,
              },
            }
      }
    />
  );
}

/** Deviation calculation: weekly plan + plan/actual workbook → order / plan / actual by block. */
export function DeviationPanel() {
  const { plan, actuals, loading, loadPlan, loadActuals, range, setRange, tables, download } =
    useDeviation();
  const planFrom = plan?.parsed.dates[0];
  const planTo = plan?.parsed.dates[plan.parsed.dates.length - 1];

  const summary = (dates: readonly string[]) =>
    dates.length > 0
      ? `${fmtDate(dates[0] ?? '')} – ${fmtDate(dates[dates.length - 1] ?? '')}`
      : '—';

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <Card size="small" title={t('deviation.plan.title')} style={{ height: '100%' }}>
            <Typography.Paragraph type="secondary">{t('deviation.plan.hint')}</Typography.Paragraph>
            <Upload
              accept=".xlsx,.xlsm,.xls"
              showUploadList={false}
              beforeUpload={(f) => {
                void loadPlan(f);
                return false;
              }}
            >
              <Button type="primary" loading={loading === 'plan'}>
                {t('deviation.plan.upload')}
              </Button>
            </Upload>
            {plan && (
              <Typography.Paragraph style={{ marginTop: 12, marginBottom: 0 }}>
                <Typography.Text strong>{plan.name}</Typography.Text>
                <br />
                {t('deviation.plan.summary', {
                  period: summary(plan.parsed.dates),
                  blocks: new Set(plan.parsed.entries.map((e) => e.key)).size,
                })}
              </Typography.Paragraph>
            )}
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title={t('deviation.actuals.title')} style={{ height: '100%' }}>
            <Typography.Paragraph type="secondary">
              {t('deviation.actuals.hint')}
            </Typography.Paragraph>
            <Upload
              accept=".xlsx,.xlsm,.xls"
              showUploadList={false}
              beforeUpload={(f) => {
                void loadActuals(f);
                return false;
              }}
            >
              <Button type="primary" loading={loading === 'actuals'}>
                {t('deviation.actuals.upload')}
              </Button>
            </Upload>
            {actuals && (
              <Typography.Paragraph style={{ marginTop: 12, marginBottom: 0 }}>
                <Typography.Text strong>{actuals.name}</Typography.Text>
                <br />
                {t('deviation.actuals.summary', {
                  period: summary(actuals.parsed.factDates),
                })}
              </Typography.Paragraph>
            )}
          </Card>
        </Col>
      </Row>

      {!tables ? (
        <Empty description={t('deviation.needBoth')} />
      ) : (
        <>
          <Space wrap>
            <Typography.Text strong>{t('deviation.range.label')}</Typography.Text>
            <DatePicker.RangePicker
              format="DD.MM.YYYY"
              aria-label={t('deviation.range.label')}
              value={
                range
                  ? [fromIso(range[0]), fromIso(range[1])]
                  : planFrom && planTo
                    ? [fromIso(planFrom), fromIso(planTo)]
                    : null
              }
              // Only dates of the plan period can be compared.
              disabledDate={(d) => {
                const iso = toIso(d);
                return !planFrom || !planTo || iso < planFrom || iso > planTo;
              }}
              onChange={(v) => {
                const [a, b] = v ?? [];
                setRange(a && b ? [toIso(a), toIso(b)] : null);
              }}
            />
            <Button disabled={!range} onClick={() => setRange(null)}>
              {t('deviation.range.all')}
            </Button>
            <Button type="primary" loading={loading === 'export'} onClick={() => void download()}>
              {t('deviation.download')}
            </Button>
            <Typography.Text type="secondary">{t('deviation.legend')}</Typography.Text>
          </Space>
          <Tabs
            items={DEVIATION_SECTIONS.map((section) => ({
              key: section,
              label: t(SECTION_KEY[section]),
              children: <SectionTable section={section} rows={tables[section]} />,
            }))}
          />
        </>
      )}
    </Space>
  );
}
