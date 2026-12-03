import { Button, Card, Col, Row, Space, Steps, Typography, Upload, theme } from 'antd';
import { t } from '../../shared/i18n/t';
import { useAppStore } from '../../store';
import { BUILTIN_PRODUCTIVITY_NAME } from './builtinProductivity';
import { useTruckFiles } from './useTruckCalc';

type Kind = 'plan' | 'fleet' | 'productivity';

const XLSX_ACCEPT = '.xlsx,.xlsm,.xls';

/** The three source files: upload state, summary and a replace button each. */
export function SourceCards({ compact }: { compact: boolean }) {
  const trucks = useAppStore((s) => s.trucks);
  const { loading, loadPlan, loadFleet, loadProductivity, loadBuiltin } = useTruckFiles();
  const builtin = trucks.sources.productivity === BUILTIN_PRODUCTIVITY_NAME;
  const { token } = theme.useToken();
  const matched = trucks.fleet.filter((tr) => tr.typeId !== null).length;

  const cards: Array<{
    kind: Kind;
    title: string;
    hint: string;
    file: string | null;
    summary: string | null;
    load: (f: File) => Promise<void>;
  }> = [
    {
      kind: 'plan',
      title: t('trucks.step.plan.title'),
      hint: t('trucks.step.plan.hint'),
      file: trucks.plan ? trucks.sources.plan : null,
      summary: trucks.plan
        ? t('trucks.loaded.plan', { flows: trucks.plan.flows.length, year: trucks.plan.year })
        : null,
      load: loadPlan,
    },
    {
      kind: 'fleet',
      title: t('trucks.step.fleet.title'),
      hint: t('trucks.step.fleet.hint'),
      file: trucks.fleet.length > 0 ? trucks.sources.fleet : null,
      summary:
        trucks.fleet.length > 0
          ? [
              t('trucks.loaded.fleet', { trucks: trucks.fleet.length, matched }),
              ...(trucks.excavatorUnits.length > 0
                ? [t('trucks.loaded.excUnits', { count: trucks.excavatorUnits.length })]
                : []),
            ].join(', ')
          : null,
      load: loadFleet,
    },
    {
      kind: 'productivity',
      title: t('trucks.step.productivity.title'),
      hint: t('trucks.step.productivity.hint'),
      file: trucks.types.length > 0 ? trucks.sources.productivity : null,
      summary:
        trucks.types.length > 0
          ? t('trucks.loaded.productivity', {
              types: trucks.types.length,
              excavators: trucks.excavators.length,
            })
          : null,
      load: loadProductivity,
    },
  ];
  const done = cards.map((c) => c.summary !== null);
  const current = done.findIndex((d) => !d);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {!compact && (
        <>
          <div>
            <Typography.Title level={4} style={{ marginTop: 0 }}>
              {t('trucks.onboarding.title')}
            </Typography.Title>
            <Typography.Text type="secondary">{t('trucks.onboarding.text')}</Typography.Text>
          </div>
          <Steps
            size="small"
            current={current < 0 ? cards.length : current}
            items={cards.map((c, i) => ({
              title: c.title,
              status: done[i] ? 'finish' : i === current ? 'process' : 'wait',
            }))}
          />
        </>
      )}
      <Row gutter={[12, 12]}>
        {cards.map((c, i) => (
          <Col key={c.kind} xs={24} md={8}>
            <Card
              size="small"
              style={{ height: '100%' }}
              title={
                <Space size={6}>
                  {done[i] ? (
                    <span style={{ color: token.colorSuccess }} aria-hidden>
                      ✓
                    </span>
                  ) : (
                    <Typography.Text type="secondary">{i + 1}.</Typography.Text>
                  )}
                  {c.title}
                </Space>
              }
              extra={
                <Upload
                  accept={XLSX_ACCEPT}
                  showUploadList={false}
                  beforeUpload={(f) => {
                    void c.load(f);
                    return false;
                  }}
                >
                  <Button
                    size="small"
                    type={done[i] ? 'default' : 'primary'}
                    loading={loading === c.kind}
                  >
                    {done[i] ? t('trucks.replace') : t('trucks.upload')}
                  </Button>
                </Upload>
              }
            >
              {c.summary ? (
                <Typography.Paragraph style={{ marginBottom: 0 }}>
                  {c.file && (
                    <>
                      <Typography.Text strong ellipsis style={{ maxWidth: '100%' }}>
                        {c.file}
                      </Typography.Text>
                      <br />
                    </>
                  )}
                  <Typography.Text type="secondary">{c.summary}</Typography.Text>
                  {c.kind === 'productivity' &&
                    (builtin ? (
                      <>
                        <br />
                        <Typography.Text type="secondary">
                          {t('trucks.productivity.builtin')}
                        </Typography.Text>
                      </>
                    ) : (
                      <>
                        <br />
                        <Button
                          size="small"
                          type="link"
                          style={{ padding: 0 }}
                          loading={loading === 'productivity'}
                          onClick={() => void loadBuiltin()}
                        >
                          {t('trucks.productivity.restore')}
                        </Button>
                      </>
                    ))}
                </Typography.Paragraph>
              ) : (
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                  {c.hint}
                </Typography.Paragraph>
              )}
            </Card>
          </Col>
        ))}
      </Row>
    </Space>
  );
}
