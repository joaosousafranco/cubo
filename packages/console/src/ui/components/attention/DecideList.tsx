import type { PermissionRequestView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TaskNeed } from '@cubo/contract/kernel/TaskStates';
import { useInjection } from '@jsfsi-core/ts-react';
import { AlertTriangle, Eye, Lightbulb, MessageCircleQuestion, ShieldQuestion } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Ask, Attention, type Decision } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { useNow } from '../../app/useNow';
import { answerLabel } from '../drawer/answerLabel';
import { NeedsQuestions } from '../drawer/NeedsQuestions';
import { RequestCard } from '../drawer/PermissionCard';
import { stateText } from '../people/StatusBadge';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { cn } from '../primitives/utils';

type Answer = 'allow' | 'deny';

/** Who asks what, by what the task needs from you. */
const ASKED: Readonly<
  Record<TaskNeed, 'attention.question' | 'attention.step' | 'attention.message'>
> = {
  approve: 'attention.question',
  question: 'attention.question',
  step: 'attention.step',
  message: 'attention.message',
};

const OPTION_KINDS: Readonly<Record<Answer, readonly string[]>> = {
  allow: ['allow_once', 'allow_always'],
  deny: ['reject_once', 'reject_always'],
};

/** The request's own option for an answer: once where it offers it, else for good. */
function optionFor(request: PermissionRequestView, answer: Answer): string | undefined {
  for (const kind of OPTION_KINDS[answer]) {
    const option = request.options.find((each) => each.kind === kind);
    if (option) return option.id;
  }
  return undefined;
}

/** A row in the queue: focusable, so J and K move between rows and A, D and R act on the one in focus. */
function Row({
  icon,
  children,
  tone,
}: {
  icon: ReactNode;
  children: ReactNode;
  tone: 'warning' | 'error' | 'info';
}) {
  return (
    <li
      data-row
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a row takes focus so the keyboard can act on it
      tabIndex={0}
      className={cn(
        'flex gap-3 border-b px-4 py-3 outline-none last:border-b-0 focus-visible:bg-accent/60',
        tone === 'error' && 'border-l-2 border-l-destructive',
        tone === 'warning' && 'border-l-2 border-l-warning',
      )}
    >
      <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </li>
  );
}

/** Where the row's task stands, in the words every view uses: needs you (and what for), or failed. */
function StateTag({ children, tone }: { children: ReactNode; tone: 'warning' | 'error' }) {
  return (
    <p
      data-state-tag
      className={cn(
        'text-xs font-semibold',
        tone === 'warning' ? 'text-foreground' : 'text-destructive',
      )}
    >
      {children}
    </p>
  );
}

function Waiting({ since }: { since: string }) {
  const attention = useInjection(Attention);
  const { t } = useTranslation();
  const minutes = attention.minutesSince(since, useNow(30_000));
  return <>{minutes === 0 ? t('attention.waitingNow') : t('attention.waiting', { minutes })}</>;
}

/** Identical requests as one row: answer them all, allow them for good on their floor, or one by one. A note reaches each. */
function PermissionRow({
  decision,
  onStanding,
}: {
  decision: Extract<Decision, { kind: 'permission' }>;
  onStanding: (text: string, floorId: string) => void;
}) {
  const attention = useInjection(Attention);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [note, setNote] = useState('');
  const [oneByOne, setOneByOne] = useState(false);
  const { people, tasks } = attention.askers(decision.asks);
  const single = decision.asks.length === 1;
  const first = decision.asks[0]!;
  const nameOf = (ask: Ask) =>
    selectors.personById(snapshot, ask.task.staffId)?.name ?? t('toast.someone');

  const answer = async (asks: readonly Ask[], reply: Answer) => {
    const words = note.trim();
    for (const ask of asks) {
      const optionId = optionFor(ask.request, reply);
      if (optionId)
        await run('tasks.answer', {
          taskId: ask.task.id,
          optionId,
          ...(words ? { note: words } : {}),
        });
    }
    if (words && attention.soundsStanding(words)) onStanding(words, first.task.floorId);
    setNote('');
  };
  const always = async () => {
    const floors = [...new Set(decision.asks.map((ask) => ask.task.floorId))];
    for (const floorId of floors) {
      await run('rules.add', {
        kind: 'allow',
        title: t('rules.allowTitle', { title: decision.title }).slice(0, 80),
        text: decision.title.slice(0, 400),
        floorId,
      });
    }
    await answer(decision.asks, 'allow');
  };

  return (
    <Row icon={<ShieldQuestion />} tone="warning">
      <StateTag tone="warning">
        {t('state.needsYou')} · {t('need.approve', { title: decision.title })}
      </StateTag>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="font-medium break-words">{decision.title}</p>
        <p className="text-xs text-muted-foreground">
          {single
            ? t('attention.asks', { name: nameOf(first), task: first.task.title })
            : t('attention.askedBy', {
                people: t('attention.people', { count: people }),
                tasks: t('attention.tasks', { count: tasks }),
              })}
          {' · '}
          <Waiting since={decision.since} />
        </p>
      </div>
      {decision.detail && (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
          {decision.detail}
        </pre>
      )}
      <Input
        data-action="reply"
        aria-label={single ? t('attention.note', { name: nameOf(first) }) : t('attention.noteAll')}
        placeholder={t('attention.notePlaceholder')}
        value={note}
        maxLength={4000}
        onChange={(event) => setNote(event.target.value)}
        className="h-8 text-sm"
      />
      {oneByOne ? (
        <ul className="flex flex-col gap-2">
          {decision.asks.map((ask) => (
            <li
              key={ask.task.id}
              className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
            >
              <span className="min-w-40 flex-1">
                {t('attention.asks', { name: nameOf(ask), task: ask.task.title })}
              </span>
              {ask.request.options.map((option) => (
                <Button
                  key={option.id}
                  size="sm"
                  variant={option.kind.startsWith('allow') ? 'default' : 'outline'}
                  onClick={() =>
                    void run('tasks.answer', {
                      taskId: ask.task.id,
                      optionId: option.id,
                      ...(note.trim() ? { note: note.trim() } : {}),
                    })
                  }
                >
                  {answerLabel(t, option)}
                </Button>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" data-action="allow" onClick={() => void answer(decision.asks, 'allow')}>
          {single ? t('attention.allow') : t('attention.allowAll')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void always()}>
          {t('attention.always')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-action="deny"
          onClick={() => void answer(decision.asks, 'deny')}
        >
          {single ? t('attention.deny') : t('attention.denyAll')}
        </Button>
        {!single && (
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={oneByOne}
            onClick={() => setOneByOne((now) => !now)}
          >
            {oneByOne ? t('attention.together') : t('attention.oneByOne')}
          </Button>
        )}
      </div>
    </Row>
  );
}

function OpenTask({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const { open } = useDrawer();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => open({ staffId: task.staffId, taskId: task.id })}
    >
      {t('attention.openTask')}
    </Button>
  );
}

function DecisionRow({
  decision,
  onStanding,
}: {
  decision: Decision;
  onStanding: (text: string, floorId: string) => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  switch (decision.kind) {
    case 'permission':
      return <PermissionRow decision={decision} onStanding={onStanding} />;
    case 'question': {
      const name =
        selectors.personById(snapshot, decision.task.staffId)?.name ?? t('toast.someone');
      return (
        <Row icon={<MessageCircleQuestion />} tone="warning">
          <StateTag tone="warning">{stateText(t, decision.display)}</StateTag>
          <p className="text-xs text-muted-foreground">
            {t(ASKED[decision.display.need], { name, task: decision.task.title })} ·{' '}
            <Waiting since={decision.since} />
          </p>
          {/* A permission has its own row; a question row shows only the question the agent asks. */}
          {decision.task.pendingPermission?.question && (
            <RequestCard
              request={decision.task.pendingPermission}
              personName={name}
              onAnswer={(optionId) =>
                void run('tasks.answer', { taskId: decision.task.id, optionId })
              }
            />
          )}
          <NeedsQuestions task={decision.task} personName={name} />
          <div>
            <OpenTask task={decision.task} />
          </div>
        </Row>
      );
    }
    case 'failed':
      return (
        <Row icon={<AlertTriangle />} tone="error">
          <StateTag tone="error">{t('state.failed')}</StateTag>
          <p className="font-medium">{t('attention.failed', { task: decision.task.title })}</p>
          {decision.task.failure && (
            <p className="text-sm break-words text-muted-foreground">
              {decision.task.failure.message}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              data-action="allow"
              onClick={() => void run('tasks.restart', { taskId: decision.task.id })}
            >
              {t('attention.restart')}
            </Button>
            <OpenTask task={decision.task} />
          </div>
        </Row>
      );
    case 'rule':
      return (
        <Row icon={<Lightbulb />} tone="info">
          <p className="text-xs text-muted-foreground">
            {t('attention.rule', { name: decision.rule.proposedBy?.name ?? t('rules.colleague') })}
          </p>
          <p className="font-medium">{decision.rule.title}</p>
          <p className="text-sm whitespace-pre-wrap">{decision.rule.text}</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              data-action="allow"
              onClick={() => void run('rules.accept', { ruleId: decision.rule.id })}
            >
              {t('rules.accept')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-action="deny"
              onClick={() => void run('rules.remove', { ruleId: decision.rule.id })}
            >
              {t('rules.dismiss')}
            </Button>
          </div>
        </Row>
      );
  }
}

const FIELDS = ['INPUT', 'TEXTAREA', 'SELECT'];

/** J and K move between rows; A allows, D denies and R replies on the row in focus. Typing in a field is left alone. */
function onQueueKey(event: KeyboardEvent<HTMLUListElement>) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || FIELDS.includes(target.tagName)) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
  const row = target.closest<HTMLElement>('[data-row]');
  const at = row ? rows.indexOf(row) : -1;
  const key = event.key.toLowerCase();
  const act = (action: string) => row?.querySelector<HTMLElement>(`[data-action="${action}"]`);
  if (key === 'j' || key === 'k') {
    rows[Math.min(rows.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)))]?.focus();
  } else if (key === 'a') {
    act('allow')?.click();
  } else if (key === 'd') {
    act('deny')?.click();
  } else if (key === 'r') {
    act('reply')?.focus();
  } else {
    return;
  }
  event.preventDefault();
}

/** Work ready for your review, under the decisions: it blocks nobody, and opens its packet in Review. */
function ReadyForReview({ tasks, onOpened }: { tasks: readonly TaskView[]; onOpened: () => void }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="decide-ready" className="border-t">
      <h3 id="decide-ready" className="px-4 pt-3 text-xs font-medium text-muted-foreground">
        {t('state.readyForReview')} · {tasks.length}
      </h3>
      <ul>
        {tasks.map((task) => (
          <Row key={task.id} icon={<Eye />} tone="info">
            <p className="text-xs font-semibold text-success">{t('state.readyForReview')}</p>
            <p className="font-medium break-words">{task.title}</p>
            <div>
              <Button size="sm" variant="outline" asChild>
                <Link to={`/review?packet=${task.id}`} onClick={onOpened}>
                  {t('attention.openReview')}
                </Link>
              </Button>
            </div>
          </Row>
        ))}
      </ul>
    </section>
  );
}

/**
 * What blocks someone, the longest waiting first; a reply that holds every time is offered as a rule. The work ready for
 * your review follows.
 */
export function DecideList({
  decisions,
  ready,
  onOpened,
}: {
  decisions: readonly Decision[];
  ready: readonly TaskView[];
  onOpened: () => void;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [offer, setOffer] = useState<{ text: string; floorId: string } | undefined>(undefined);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {offer && (
        <div role="status" className="flex flex-col gap-2 border-b bg-primary/5 px-4 py-3 text-sm">
          <p>{t('attention.standing')}</p>
          <p className="text-muted-foreground italic">“{offer.text}”</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                void run('rules.add', {
                  kind: 'instruction',
                  title: offer.text.slice(0, 80),
                  text: offer.text,
                  floorId: offer.floorId,
                });
                setOffer(undefined);
              }}
            >
              {t('attention.makeRule')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOffer(undefined)}>
              {t('attention.notNow')}
            </Button>
          </div>
        </div>
      )}
      {decisions.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t('attention.decideEmpty')}</p>
      ) : (
        <ul aria-label={t('attention.decisions')} onKeyDown={onQueueKey}>
          {decisions.map((decision) => (
            <DecisionRow
              key={decision.key}
              decision={decision}
              onStanding={(text, floorId) => setOffer({ text, floorId })}
            />
          ))}
        </ul>
      )}
      {ready.length > 0 && <ReadyForReview tasks={ready} onOpened={onOpened} />}
    </div>
  );
}
