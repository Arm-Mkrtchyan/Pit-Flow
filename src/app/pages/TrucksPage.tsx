import { TrucksPanel } from '../../features/trucks';
import { t } from '../../shared/i18n/t';
import { PageColumns } from '../AppLayout';

/** Расчёт самосвалов: dump trucks needed per type and month for the year plan. */
export function TrucksPage() {
  return <PageColumns center={<TrucksPanel />} centerLabel={t('page.trucks')} />;
}
