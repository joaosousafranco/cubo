import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Eye, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { type AttemptState, Review } from '../../../domain/models/Review';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Avatar } from '../../components/people/Avatar';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { cn } from '../../components/primitives/utils';

const STATE_BADGE = {
  review: 'success',
  working: 'warning',
  dropped: 'outline',
  delivered: 'secondary',
  kept: 'secondary',
} as const satisfies Record<AttemptState, 'success' | 'warning' | 'outline' | 'secondary'>;

/**
 * A race's attempts side by side: who did each, where it stands, its checks, tokens and summary. Keeping one drops the
 * others and removes their branches.
 */
export function RaceCompare({ task }: { task: TaskView }) {
  const reviews = useInjection(Review);
  const selectors = useInjection(OfficeSelectors);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const [busy, setBusy] = useState(false);
  const race = task.race!;
  const attempts = reviews.raceAttempts(snapshot, race.id);
  // Once one is kept the others have ended: there is nothing left to choose between.
  const undecided =
    attempts.filter(({ state }) => state === 'review' || state === 'working').length > 1;

  const keep = async (taskId: string) => {
    setBusy(true);
    await run('tasks.keepAttempt', { taskId });
    setBusy(false);
  };

  return (
    <section aria-labelledby="packet-race" className="flex flex-col gap-2">
      <h3 id="packet-race" className="text-sm font-semibold">
        {t('review.race.title', { of: race.of })}
      </h3>
      <p className="text-sm text-muted-foreground">{t('review.race.hint')}</p>
      <ul
        aria-label={t('review.race.attempts')}
        className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
      >
        {attempts.map(({ task: attempt, state }) => {
          const person = selectors.personById(snapshot, attempt.staffId);
          const checks = attempt.review?.checks ?? [];
          const passed = checks.filter((check) => check.passed).length;
          const looking = attempt.id === task.id;
          return (
            <li
              key={attempt.id}
              aria-label={t('review.race.attempt', { attempt: attempt.race!.attempt, of: race.of })}
              className={cn(
                'flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm',
                looking && 'border-primary',
                state === 'dropped' && 'opacity-60',
              )}
            >
              <div className="flex items-center gap-2">
                {person && <Avatar look={person.look} name={person.name} size={24} />}
                <span className="min-w-0 flex-1 truncate font-medium">
                  {t('review.race.attempt', { attempt: attempt.race!.attempt, of: race.of })}
                </span>
                <Badge variant={STATE_BADGE[state]}>{t(`review.race.state.${state}`)}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('review.by', { name: person?.name ?? t('toast.someone') })}
                {attempt.tokens !== undefined && (
                  <span className="tabular-nums">
                    {' · '}
                    {t('room.tokens', {
                      tokens: tokenUsage.formatTokens(attempt.tokens, i18n.language),
                    })}
                  </span>
                )}
              </p>
              <p
                className={cn(
                  'text-xs',
                  passed < checks.length ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {checks.length === 0
                  ? t('review.race.noChecks')
                  : t('review.race.checks', { passed, count: checks.length })}
              </p>
              <p className="line-clamp-4 text-xs whitespace-pre-wrap">
                {attempt.review?.summary || t('review.race.noSummary')}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-1">
                {looking ? (
                  <span className="px-2 text-xs text-muted-foreground">
                    {t('review.race.thisOne')}
                  </span>
                ) : (
                  state === 'review' && (
                    <Button size="sm" variant="ghost" asChild>
                      <Link to={`/review?packet=${attempt.id}`}>
                        <Eye />
                        {t('review.race.look')}
                      </Link>
                    </Button>
                  )
                )}
                {state === 'review' && undecided && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void keep(attempt.id)}
                  >
                    <Trophy />
                    {t('review.race.keepThis')}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
