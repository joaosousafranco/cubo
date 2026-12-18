import type { TFunction } from 'i18next';
import type { OfficeSelectors } from '../../../domain/models/OfficeSelectors';

/** A stretch of time as a person reads it: hours up to two days, then days. */
export function formatHours(hours: number, t: TFunction): string {
  return hours < 48
    ? t('time.hours', { count: hours })
    : t('time.days', { count: Math.round(hours / 24) });
}

/** "leaves in 18 h" for a person without work, or nothing while they have work or release is off. */
export function leavesIn(
  selectors: OfficeSelectors,
  releaseAt: string | undefined,
  t: TFunction,
  now = Date.now(),
): string | undefined {
  return releaseAt ? formatHours(selectors.hoursUntil(releaseAt, now), t) : undefined;
}
