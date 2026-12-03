import dayjs from 'dayjs';
import type { TruckUse } from '../../types/domain';
import { t } from '../../shared/i18n/t';
import { MONTHS } from './defaults';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Short month names in the active language (Jan…Dec). Call at render time. */
export const monthNames = (): string[] =>
  Array.from({ length: MONTHS }, (_, m) =>
    capitalize(dayjs().month(m).format('MMM').replace(/\.$/, '')),
  );

/** Full month name in the active language. */
export const monthName = (m: number): string => capitalize(dayjs().month(m).format('MMMM'));

export const workLabel = (u: TruckUse): string => t(`trucks.use.${u}`);

/** Colour of a work kind, used for tags. */
export const USE_COLOR: Record<TruckUse, string> = {
  ore: 'gold',
  overburden: 'blue',
  oldDumps: 'purple',
  roads: 'green',
};

/** Trucks needed, rounded up (tiny LP noise ignored). */
export const ceilTrucks = (v: number): number => Math.ceil(v - 1e-6);
