import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { CircleCheck, CircleDashed, CircleDot, Hand, Route } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { gateText, useStepWho } from '../../pages/library/PlaybooksTab';
import { useRefusedCheckText } from '../../pages/rules/refusalText';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';

/**
 * What you can do at a task's playbook step that waits for you, once the task is at rest: move your own step on, or, at a
 * gate that kept failing, let it go on anyway or send the work back. Nothing for a playbook that does not wait for you. The
 * task's drawer and the Needs-you cards offer the same buttons.
 */
export function PlaybookStepActions({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const state = task.playbook?.state;
  const atRest = task.status === 'idle';
  const act = (name: 'tasks.playbookMoveOn' | 'tasks.playbookSendBack') =>
    void run(name, { taskId: task.id });
  if (state === 'yourStep')
    return (
      <Button
        size="sm"
        data-step-action
        disabled={!atRest}
        onClick={() => act('tasks.playbookMoveOn')}
      >
        {t('playbookRoom.moveOn')}
      </Button>
    );
  if (state !== 'blocked') return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        data-step-action
        disabled={!atRest}
        onClick={() => act('tasks.playbookMoveOn')}
      >
        {t('playbookRoom.moveOnAnyway')}
      </Button>
      <Button
        size="sm"
        data-step-action
        disabled={!atRest}
        onClick={() => act('tasks.playbookSendBack')}
      >
        {t('playbookRoom.sendBack')}
      </Button>
    </>
  );
}

/**
 * Where a task's playbook stands: its steps, done, under way or still to come, who does each, and what is waiting for you —
 * your own step to move on, or a gate that kept failing to send back or let go on.
 */
export function PlaybookSteps({ task }: { task: TaskView }) {
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const who = useStepWho();
  const refusedText = useRefusedCheckText();
  const { playbook } = task;
  if (!playbook) return null;
  const current = playbook.steps[playbook.step]!;
  const finished = playbook.state === 'done';
  const record = (index: number) => playbook.done.findLast((done) => done.step === index);

  return (
    <section
      aria-label={t('playbookRoom.title', { title: playbook.title })}
      className="flex flex-col gap-2 rounded-lg border bg-muted/40 px-3 py-2"
    >
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Route className="size-3.5" aria-hidden />
        {t('playbookRoom.title', { title: playbook.title })}
      </h3>
      <ol
        aria-label={t('playbookRoom.steps', { title: playbook.title })}
        className="flex flex-col gap-1"
      >
        {playbook.steps.map((step, index) => {
          const done = finished || index < playbook.step;
          const now = !finished && index === playbook.step;
          const Icon = done ? CircleCheck : now ? CircleDot : CircleDashed;
          const kept = record(index);
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a playbook's steps are fixed and may share a title
              key={`${index}-${step.title}`}
              data-state={done ? 'done' : now ? 'now' : 'next'}
              className={cn(
                'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm',
                done && 'text-muted-foreground',
              )}
            >
              <Icon className={cn('size-4 shrink-0', now && 'text-brand')} aria-hidden />
              <span className={cn(now && 'font-medium')}>{step.title}</span>
              <span className="text-xs text-muted-foreground">{who(step)}</span>
              {step.gate && (
                <span className="text-xs text-muted-foreground">{gateText(step.gate, t)}</span>
              )}
              {kept?.byYou && <span className="text-xs">{t('playbookRoom.byYou')}</span>}
              {kept && kept.sentBack > 0 && (
                <span className="text-xs">
                  {t('playbookRoom.sentBackTimes', { count: kept.sentBack })}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {playbook.state === 'running' && playbook.sentBack > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('playbookRoom.sentBack', { count: playbook.sentBack, max: playbook.maxSendBacks })}
        </p>
      )}
      {playbook.state === 'yourStep' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex flex-1 items-center gap-1.5 text-sm">
            <Hand className="size-4 shrink-0 text-brand" aria-hidden />
            {t('playbookRoom.yourStep', { title: current.title })}
          </p>
          <PlaybookStepActions task={task} />
        </div>
      )}
      {playbook.state === 'blocked' && (
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-1.5 text-sm">
            <Hand className="size-4 shrink-0 text-destructive" aria-hidden />
            {playbook.refusedChecks
              ? t('playbookRoom.blockedRefused', {
                  title: texts.quotable(current.title),
                  count: playbook.refusedChecks.length,
                  checks: playbook.refusedChecks
                    .map((each) => `“${texts.quotable(each.check)}”`)
                    .join(', '),
                })
              : t('playbookRoom.blocked', { title: texts.quotable(current.title) })}
          </p>
          {playbook.refusedChecks && (
            <ul className="text-sm">
              {playbook.refusedChecks.map((refused) => (
                <li key={refused.check}>{refusedText(refused)}</li>
              ))}
            </ul>
          )}
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-2 font-mono text-xs">
            {playbook.blockedBy}
          </pre>
          <div className="flex flex-wrap justify-end gap-2">
            <PlaybookStepActions task={task} />
          </div>
        </div>
      )}
      {finished && <p className="text-xs text-muted-foreground">{t('playbookRoom.done')}</p>}
    </section>
  );
}
