import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { OfficeHours } from '@cubo/contract/kernel/Automations';
import type { AutomationPlan } from '@cubo/contract/kernel/EventSources';
import type { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import type { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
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

/** The days of a week, Monday first, as `Date.getDay` numbers them. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const SUNDAY = new Date(2026, 0, 4);

export const dayName = (day: number, language: string, weekday: 'short' | 'long' = 'short') =>
  new Date(SUNDAY.getFullYear(), SUNDAY.getMonth(), SUNDAY.getDate() + day).toLocaleDateString(
    language,
    { weekday },
  );

/** "Mon, Tue, 09:00–18:00": when rounds may run. */
export function hoursText(
  hours: OfficeHours,
  officeClock: OfficeClock,
  language: string,
  t: TFunction,
): string {
  return t('automations.hours', {
    days: WEEK.filter((day) => hours.days.includes(day))
      .map((day) => dayName(day, language))
      .join(', '),
    from: officeClock.clockText(hours.from),
    to: officeClock.clockText(hours.to),
  });
}

/** What starts a round on the schedule's side: the interval, or what is looked at that often. */
export function scheduleText(
  plan: Pick<AutomationPlan, 'everySeconds' | 'trigger'>,
  checkTitle: (ruleId: string) => string | undefined,
  stepLabel: (appId: string, command: string) => string | undefined,
  t: TFunction,
  texts: WrittenOutTexts,
): string {
  const every = everyText(plan.everySeconds, t);
  const trigger = plan.trigger;
  if (trigger?.kind === 'app') {
    const step = stepLabel(trigger.appId, trigger.command);
    return t('automations.onApp', {
      step: step === undefined ? t('automations.goneApp') : texts.quotable(step),
      every,
    });
  }
  if (trigger?.kind === 'files')
    return t('automations.onFiles', { paths: trigger.paths.join(', '), every });
  if (trigger?.kind === 'failingCheck') {
    const check = checkTitle(trigger.ruleId);
    return t('automations.onCheck', {
      check: check === undefined ? t('automations.goneCheck') : texts.quotable(check),
      every,
    });
  }
  return t('automations.onSchedule', { every });
}
