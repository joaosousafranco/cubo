import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Clock, Pause, Play, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Repeats } from '../../../domain/models/Repeats';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useNow } from '../../app/useNow';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { everyText, repeatStatusText } from './repeatText';

/**
 * A repeating task's bar: its person decided to repeat it, so it says how often, what each run does, when the next one is
 * and how many ran. The user can pause or resume it, run it now, or end the repeat (after asking).
 */
export function RepeatBar({ task, name }: { task: TaskView; name: string }) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const repeat = repeats.openRepeat(task);
  const now = useNow(1000, !!repeat);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!repeat) return null;
  const act = async (command: () => Promise<unknown>) => {
    setBusy(true);
    await command();
    setBusy(false);
  };
  const between = repeats.canRunNow(task);

  return (
    <section
      aria-label={t('repeat.bar')}
      className={cn(
        'flex flex-col gap-2 rounded-lg border p-3 text-sm',
        repeat.paused ? 'border-dashed bg-muted/40' : 'border-primary/40 bg-primary/5',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-medium">
            {t('repeat.every', { every: everyText(repeat.everySeconds, t) })}
            <span className="font-normal text-muted-foreground">
              {' '}
              · {t('repeat.decidedBy', { name })}
            </span>
          </p>
          <p className="truncate text-muted-foreground" title={repeat.instruction}>
            {repeat.instruction}
          </p>
          {repeat.check && (
            <p className="truncate font-mono text-xs text-muted-foreground" title={repeat.check}>
              {t('repeat.check', { command: repeat.check })}
            </p>
          )}
          <p className="text-xs">
            <span className="tabular-nums">{repeatStatusText(repeats, task, now, t)}</span>
            <span className="text-muted-foreground">
              {' · '}
              {repeat.runs === 1 ? t('repeat.oneRun') : t('repeat.runs', { n: repeat.runs })}
            </span>
          </p>
        </div>
      </div>
      {confirming ? (
        <fieldset
          aria-label={t('repeat.stopAsk')}
          className="m-0 flex flex-wrap items-center gap-2 border-0 p-0 pl-7"
        >
          <span className="text-xs">{t('repeat.stopAsk')}</span>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await run('tasks.repeatStop', { taskId: task.id });
                setConfirming(false);
              })
            }
          >
            {t('repeat.stop')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('repeat.keep')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            title={repeat.paused ? t('repeat.resumeHint') : t('repeat.pauseHint')}
            onClick={() =>
              void act(() => run('tasks.repeatPause', { taskId: task.id, paused: !repeat.paused }))
            }
          >
            {repeat.paused ? <Play /> : <Pause />}
            {repeat.paused ? t('repeat.resume') : t('repeat.pause')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !between}
            title={between ? t('repeat.runNowHint') : t('repeat.runNowBusy')}
            onClick={() => void act(() => run('tasks.repeatRunNow', { taskId: task.id }))}
          >
            <Zap />
            {t('repeat.runNow')}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={busy}
            aria-label={t('repeat.stop')}
            title={t('repeat.stopHint')}
            onClick={() => setConfirming(true)}
          >
            <X />
          </Button>
        </div>
      )}
    </section>
  );
}

/** A small clock that marks a repeating task in a list: "every 2 minutes", or paused. */
export function RepeatTag({ task }: { task: TaskView }) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const repeat = repeats.openRepeat(task);
  if (!repeat) return null;
  const every = everyText(repeat.everySeconds, t);
  return (
    <Badge
      variant="outline"
      className="gap-1 font-normal"
      title={t('repeat.hint', { every, title: task.title })}
    >
      <Clock aria-hidden="true" className="size-3" />
      {repeat.paused ? t('repeat.pausedShort') : t('repeat.everyShort', { every })}
    </Badge>
  );
}

/** Where a person's repeating task stands, on their card: "next round in 1:35". */
export function RepeatStatus({ task, className }: { task: TaskView; className?: string }) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const repeating = !!repeats.openRepeat(task);
  const now = useNow(1000, repeating);
  if (!repeating) return null;
  return (
    <span className={cn('flex items-center gap-1 text-xs text-brand tabular-nums', className)}>
      <Clock aria-hidden="true" className="size-3 shrink-0" />
      {repeatStatusText(repeats, task, now, t)}
    </span>
  );
}
