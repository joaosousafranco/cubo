import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TFunction } from 'i18next';
import type { Repeats } from '../../../domain/models/Repeats';

/** "30 seconds", "2 minutes", "hour", "1.5 hours", "day", as in "every …". */
export function everyText(seconds: number, t: TFunction): string {
  if (seconds < 60) return t('repeat.seconds', { n: seconds });
  if (seconds < 3600) {
    const minutes = Math.round(seconds / 60);
    return minutes === 1 ? t('repeat.minute') : t('repeat.minutes', { n: minutes });
  }
  if (seconds < 86_400) {
    const hours = Math.round((seconds / 3600) * 10) / 10;
    return hours === 1 ? t('repeat.hour') : t('repeat.hours', { n: hours });
  }
  return t('repeat.day');
}

/** Where the repeat stands, short: "next round in 1:35", "round running", "repeat paused". */
export function repeatStatusText(
  repeats: Repeats,
  task: TaskView,
  now: number,
  t: TFunction,
): string | undefined {
  const phase = repeats.repeatPhase(task, now);
  if (!phase) return undefined;
  switch (phase.kind) {
    case 'running':
      return t('repeat.running');
    case 'paused':
      return t('repeat.paused');
    case 'waitingForYou':
      return t('repeat.waitingForYou');
    case 'next':
      return phase.seconds === 0
        ? t('repeat.dueNow')
        : t('repeat.nextIn', { time: repeats.clockText(phase.seconds) });
  }
}
