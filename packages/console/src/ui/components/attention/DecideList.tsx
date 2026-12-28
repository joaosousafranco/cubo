import type { PermissionRequestView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TaskNeed } from '@cubo/contract/kernel/TaskStates';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  AlertTriangle,
  Eye,
  Lightbulb,
  Loader2,
  MessageCircleQuestion,
  PackagePlus,
  Send,
  ShieldQuestion,
  Zap,
} from 'lucide-react';
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useContext,
  useId,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type Ask, Attention, type Decision } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeView } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { useNow } from '../../app/useNow';
import { useDialogs } from '../dialogs/DialogsContext';
import { cutName, cutText, oneLine, titleLines } from '../drawer/cutText';
import { DecidedNote, type DecidedSay, type Said } from '../drawer/DecidedNote';
import { LazyToolProposalCard } from '../drawer/LazyToolProposalCard';
import { NeedsQuestions } from '../drawer/NeedsQuestions';
import { PageAddresses } from '../drawer/PageAddresses';
import { RequestCard } from '../drawer/PermissionCard';
import { PlaybookStepActions } from '../drawer/PlaybookSteps';
import { singlePress } from '../drawer/singlePress';
import { whyNoAllow } from '../drawer/whyNoAllow';
import { failureMessage } from '../failures/failureMessage';
import { stateText } from '../people/StatusBadge';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { cn } from '../primitives/utils';
import { LazyEventProposalCard } from '../repeat/LazyEventProposalCard';
import { OUTCOME_LABELS } from '../rules/outcomeLabels';
import { Quoted } from '../rules/Quoted';
import { UncheckedBlocks } from '../rules/UncheckedBlocks';
import { useAllowConfirmation } from '../rules/useAllowConfirmation';

type Answer = 'allow' | 'deny';

/** The most characters of a rule's name, as the office takes it. */
const RULE_TITLE_MAX = 80;

/** Who asks what, by what the task needs from you. */
const ASKED: Readonly<
  Record<TaskNeed, 'attention.question' | 'attention.step' | 'attention.message'>
> = {
  approve: 'attention.question',
  question: 'attention.question',
  step: 'attention.step',
  message: 'attention.message',
};

const OPTION_KIND: Readonly<Record<Answer, string>> = {
  allow: 'allow_once',
  deny: 'reject_once',
};

/** The request's own once-option for an answer; the office never answers "always", it keeps that trust itself. */
function optionFor(request: PermissionRequestView, answer: Answer): string | undefined {
  return request.options.find((each) => each.kind === OPTION_KIND[answer])?.id;
}

/** Whether an option answers once: the office never shows or sends an "always" answer. */
function isOnce(option: PermissionRequestView['options'][number]): boolean {
  return option.kind === 'allow_once' || option.kind === 'reject_once';
}

/** Whether a request can be allowed once in more than one way: a row never picks one of them for the user. */
function needsChoice(request: PermissionRequestView): boolean {
  return request.options.filter((each) => each.kind === OPTION_KIND.allow).length > 1;
}

/** The once-answers a row offers for a request: no allow where the office takes none, or the user has to choose which, on its card. */
function offered(
  request: PermissionRequestView,
  option: PermissionRequestView['options'][number],
): boolean {
  return (
    isOnce(option) &&
    !(option.kind === 'allow_once' && (whyNoAllow(request) !== undefined || needsChoice(request)))
  );
}

/** What picking a row does, where the list offers it: the floor's rail shows the row's person and opens its task. */
const PickContext = createContext<((task: TaskView) => void) | undefined>(undefined);

/** What a click lands on that acts by itself, so it does not pick the row as well. */
const OWN_ACTION = 'button, a, input, textarea, select, label, pre, form, [role="button"]';

/** The name of whoever holds a task, read alone, so a row draws again only when that name changes. */
function useNameOf(staffId: string | undefined): string | undefined {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeView((snapshot) => selectors.personById(snapshot, staffId)?.name);
}

/**
 * A row in the queue: focusable, so J and K move between rows and A, D and R act on the one in focus. Where the list
 * picks rows, a click on the row (not on one of its own controls) or Enter on it picks its task.
 */
function Row({
  icon,
  children,
  tone,
  task,
}: {
  icon: ReactNode;
  children: ReactNode;
  tone: 'warning' | 'error' | 'info';
  task?: TaskView;
}) {
  const onPick = useContext(PickContext);
  const pick = onPick && task ? () => onPick(task) : undefined;
  return (
    <li
      data-row
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a row takes focus so the keyboard can act on it
      tabIndex={0}
      onClick={
        pick &&
        ((event) => {
          if (event.target instanceof Element && event.target.closest(OWN_ACTION)) return;
          pick();
        })
      }
      onKeyDown={
        pick &&
        ((event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
          event.preventDefault();
          pick();
        })
      }
      className={cn(
        'flex gap-3 border-b px-4 py-3 outline-none last:border-b-0 focus-visible:bg-accent/60',
        pick && 'cursor-pointer hover:bg-accent/40',
        tone === 'error' && 'border-l-2 border-l-destructive',
        tone === 'warning' && 'border-l-2 border-l-warning',
      )}
    >
      <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
    </li>
  );
}

/** Where the row's task stands, in the words every view uses: needs you (and what for), or failed. */
function StateTag({
  children,
  tone,
  brief,
}: {
  children: ReactNode;
  tone: 'warning' | 'error';
  /** Two lines at most, where the row says the whole of it below. */
  brief?: boolean;
}) {
  return (
    <p
      data-state-tag
      className={cn(
        'text-xs font-semibold',
        brief && 'line-clamp-2 break-words',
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

/**
 * What is typed in a row's note. `trim` reads it as it is now, not as it was drawn, so an answer held back for a second
 * confirmation takes the words typed meanwhile.
 */
function useNote() {
  const [value, setValue] = useState('');
  const latest = useRef(value);
  const write = (text: string) => {
    latest.current = text;
    setValue(text);
  };
  return { value, write, trim: () => latest.current.trim() };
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
  // Only the askers' names: the row draws again when one changes, not on every snapshot.
  const names = useOfficeView((snapshot) =>
    decision.asks.map((ask) => selectors.personById(snapshot, ask.task.staffId)?.name),
  );
  const note = useNote();
  const [picked, setPicked] = useState<boolean>();
  const { people, tasks } = attention.askers(decision.asks);
  const single = decision.asks.length === 1;
  const allowable = decision.asks.filter((ask) => whyNoAllow(ask.request) === undefined);
  // In a group these are cut ones: a request not read in full has a row of its own.
  const cut = decision.asks.length - allowable.length;
  const denyOnly = allowable.length === 0 ? whyNoAllow(decision.asks[0]!.request) : undefined;
  const mustChoose = decision.asks.some((ask) => needsChoice(ask.request));
  // Such a group starts one by one: that is where the card to choose on is opened.
  const oneByOne = !single && (picked ?? mustChoose);
  const first = decision.asks[0]!;
  const nameOf = (ask: Ask) => names[decision.asks.indexOf(ask)] ?? t('toast.someone');
  const shownTitle = cutText(t, decision.title, decision.titleCut);
  const rules = useInjection(SentenceRules);
  const unchecked = useOfficeView((snapshot) =>
    rules.uncheckedBlocks(
      snapshot,
      decision.asks.map((ask) => ask.request),
    ),
  );
  // Where rules that block were not fully checked, the person is the only check: nothing leads them to Allow.
  const careful = unchecked.length > 0;
  const { confirmFirst, confirmation } = useAllowConfirmation(
    decision.asks.map((ask) => ask.request.id).join(' '),
  );
  const guarded = (allows: boolean, act: () => void, button: HTMLElement) => {
    if (careful && allows) confirmFirst(act, button);
    else act();
  };

  const answer = async (asks: readonly Ask[], reply: Answer) => {
    const words = note.trim();
    for (const ask of asks) {
      const optionId = optionFor(ask.request, reply);
      if (optionId)
        await run('tasks.answer', {
          taskId: ask.task.id,
          cardId: ask.request.id,
          optionId,
          ...(words ? { note: words } : {}),
        });
    }
    if (words && attention.soundsStanding(words)) onStanding(words, first.task.floorId);
    note.write('');
  };
  const always = async () => {
    // The card may show the title cut: the office makes each rule from the request it holds.
    const title = cutName(t('rules.allowTitle', { title: decision.title }), RULE_TITLE_MAX);
    for (const ask of decision.asks) {
      await run('rules.allowCard', { taskId: ask.task.id, cardId: ask.request.id, title });
    }
    await answer(decision.asks, 'allow');
  };

  const denial = (
    <Button
      size="sm"
      variant="outline"
      data-action="deny"
      {...singlePress(() => void answer(decision.asks, 'deny'))}
    >
      {single ? t('attention.deny') : t('attention.denyAll')}
    </Button>
  );

  return (
    <Row icon={<ShieldQuestion />} tone="warning" task={first.task}>
      <StateTag tone="warning" brief>
        {t('state.needsYou')} · {t('need.approve', { title: oneLine(shownTitle) })}
      </StateTag>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="min-w-0 font-medium break-words whitespace-pre-wrap">
          {cutText(t, titleLines(decision.title), decision.titleCut)}
        </p>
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
      {decision.partlyUnread && (
        <p className="text-xs font-medium">{t('attention.partlyUnread')}</p>
      )}
      {decision.otherTitle && <p className="text-xs font-medium">{t('attention.otherTitle')}</p>}
      {decision.detailCutAt !== undefined && (
        <p className="text-xs font-medium">
          {t('drawer.middleLeftOut', { count: decision.detailCut })}
        </p>
      )}
      {decision.detail && (
        <pre
          className={cn(
            'overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words',
            !careful && 'max-h-32',
          )}
        >
          {cutText(t, decision.detail, decision.detailCut, decision.detailCutAt)}
        </pre>
      )}
      <PageAddresses
        page={decision.pageAddress}
        link={decision.linkAddress}
        form={decision.formAddress}
        unread={decision.pageUnread}
      />
      <Input
        data-action="reply"
        aria-label={single ? t('attention.note', { name: nameOf(first) }) : t('attention.noteAll')}
        placeholder={t('attention.notePlaceholder')}
        value={note.value}
        maxLength={4000}
        onChange={(event) => note.write(event.target.value)}
        className="h-8 text-sm"
      />
      {mustChoose && <p className="text-xs text-muted-foreground">{t('attention.chooseOnCard')}</p>}
      {careful && (
        <div className="rounded-md border border-warning bg-background p-2 text-sm font-medium">
          <UncheckedBlocks heading={t('ruleReview.uncheckedCard')} rules={unchecked} />
        </div>
      )}
      {cut > 0 && (
        <p className="text-sm font-medium">
          {denyOnly ? t(denyOnly) : t('attention.cutSome', { count: cut })}
        </p>
      )}
      {oneByOne ? (
        <ul className="flex flex-col gap-2">
          {decision.asks.map((ask) => (
            <li
              key={ask.request.id}
              className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
            >
              <span className="min-w-40 flex-1">
                {t('attention.asks', { name: nameOf(ask), task: ask.task.title })}
              </span>
              {needsChoice(ask.request) && <OpenTask task={ask.task} />}
              {ask.request.options
                .filter((option) => offered(ask.request, option))
                .map((option) => (
                  <Button
                    key={option.id}
                    size="sm"
                    variant={option.kind.startsWith('allow') && !careful ? 'default' : 'outline'}
                    {...singlePress((button) =>
                      guarded(
                        option.kind.startsWith('allow'),
                        () =>
                          void run('tasks.answer', {
                            taskId: ask.task.id,
                            cardId: ask.request.id,
                            optionId: option.id,
                            ...(note.trim() ? { note: note.trim() } : {}),
                          }),
                        button,
                      ),
                    )}
                  >
                    {/* A one-time answer reads "Allow" or "Deny" as on a single card, whatever the agent calls it. */}
                    {option.kind === 'allow_once' ? t('attention.allow') : t('attention.deny')}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      ) : null}
      {/* New cards are new buttons, so a key held on the ones before answers nothing. */}
      <div
        key={decision.asks.map((ask) => ask.request.id).join(' ')}
        className="flex flex-wrap gap-2"
      >
        {careful && denial}
        {allowable.length === 0 ? null : !mustChoose ? (
          <>
            <Button
              size="sm"
              variant={careful ? 'outline' : 'default'}
              data-action="allow"
              {...singlePress((button) =>
                guarded(true, () => void answer(allowable, 'allow'), button),
              )}
            >
              {single
                ? t('attention.allow')
                : t(cut > 0 ? 'attention.allowOthers' : 'attention.allowAll')}
            </Button>
            {decision.asks.every((ask) => ask.request.always) && (
              <Button
                size="sm"
                variant="secondary"
                title={t('attention.alwaysHint')}
                {...singlePress(() => void always())}
              >
                {t('attention.always')}
              </Button>
            )}
          </>
        ) : (
          single && <OpenTask task={first.task} />
        )}
        {!careful && denial}
        {!single && (
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={oneByOne}
            onClick={() => setPicked(!oneByOne)}
          >
            {oneByOne ? t('attention.together') : t('attention.oneByOne')}
          </Button>
        )}
      </div>
      {confirmation}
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

/** A message to a task that waits for one (it was rewound, and its next session starts from your words). */
function MessageBox({ task, name }: { task: TaskView; name: string }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [text, setText] = useState('');
  const words = text.trim();
  const send = async () => {
    const [, failure] = await run('tasks.send', { taskId: task.id, text: words });
    if (!failure) setText('');
  };
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (words) void send();
      }}
    >
      <Input
        data-action="reply"
        aria-label={t('attention.messageFor', { name })}
        placeholder={t('attention.messageHint')}
        value={text}
        maxLength={100000}
        onChange={(event) => setText(event.target.value)}
        className="h-8 text-sm"
      />
      <Button type="submit" size="sm" disabled={!words}>
        <Send />
        {t('attention.send')}
      </Button>
    </form>
  );
}

/** A failed task: try it again, read what went wrong in the task, or give the same work to someone else. */
function FailedActions({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { open } = useDrawer();
  const { openDialog } = useDialogs();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        data-action="allow"
        onClick={() => void run('tasks.restart', { taskId: task.id })}
      >
        {t('attention.retry')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => open({ staffId: task.staffId, taskId: task.id })}
      >
        {t('attention.readError')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          openDialog({
            kind: 'newTask',
            floorId: task.floorId,
            prompt: task.prompt,
            replaces: task.id,
          })
        }
      >
        {t('attention.giveElse')}
      </Button>
    </div>
  );
}

/** A tool an agent proposes, with the same card and choices its task shows. */
function ToolRow({
  decision,
  onDecided,
}: {
  decision: Extract<Decision, { kind: 'tool' }>;
  onDecided: (tool: string, state: Said) => void;
}) {
  const { t } = useTranslation();
  const { proposal } = decision;
  const asked = useOfficeView((snapshot) =>
    snapshot.tasks.find((task) => proposal.taskIds.includes(task.id)),
  );
  const failed = proposal.state === 'failed';
  const tone = failed ? 'error' : 'warning';
  return (
    <Row icon={<PackagePlus />} tone={tone} {...(asked ? { task: asked } : {})}>
      <StateTag tone={tone}>
        {t('state.needsYou')} ·{' '}
        {t(failed ? 'attention.toolFailed' : 'attention.tool', { tool: proposal.tool })}
      </StateTag>
      <p className="text-xs text-muted-foreground">
        <Waiting since={decision.since} />
      </p>
      <LazyToolProposalCard
        proposal={proposal}
        onDecided={(state) => onDecided(proposal.tool, state)}
        onApproved={() => onDecided(proposal.tool, 'approved')}
      />
    </Row>
  );
}

function DecisionRow({
  decision,
  onStanding,
  onDecided,
}: {
  decision: Decision;
  onStanding: (text: string, floorId: string) => void;
  onDecided: (tool: string, state: Said) => void;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const selectors = useInjection(OfficeSelectors);
  const held = useNameOf('task' in decision ? decision.task.staffId : undefined);
  const texts = useInjection(WrittenOutTexts);
  const name = held ?? t('toast.someone');
  switch (decision.kind) {
    case 'tool':
      return <ToolRow decision={decision} onDecided={onDecided} />;
    case 'permission':
      return <PermissionRow decision={decision} onStanding={onStanding} />;
    case 'question': {
      // A playbook step offers its own actions, the drawer's same buttons, beside opening its task.
      const actions = (
        <>
          {decision.display.need === 'step' && <PlaybookStepActions task={decision.task} />}
          <OpenTask task={decision.task} />
        </>
      );
      const asking = selectors.needsReply(decision.task);
      return (
        <Row icon={<MessageCircleQuestion />} tone="warning" task={decision.task}>
          <StateTag tone="warning">{stateText(t, decision.display)}</StateTag>
          <p className="text-xs text-muted-foreground">
            {t(ASKED[decision.display.need], { name, task: decision.task.title })} ·{' '}
            <Waiting since={decision.since} />
          </p>
          {/* A permission has its own row; a question row shows only the question the agent asks. */}
          {decision.task.pendingPermission?.question && (
            <RequestCard
              embedded
              request={decision.task.pendingPermission}
              personName={name}
              onAnswer={(optionId) =>
                void run('tasks.answer', {
                  taskId: decision.task.id,
                  cardId: decision.task.pendingPermission!.id,
                  optionId,
                })
              }
            />
          )}
          <NeedsQuestions task={decision.task} personName={name} embedded actions={actions} />
          {decision.display.need === 'message' && <MessageBox task={decision.task} name={name} />}
          {/* Questions on show carry the actions beside Send; otherwise they get their own row. */}
          {!asking && <div className="flex flex-wrap gap-2">{actions}</div>}
        </Row>
      );
    }
    case 'failed': {
      return (
        <Row icon={<AlertTriangle />} tone="error" task={decision.task}>
          {/* "Failed", then who and which task: the task's title is said once. */}
          <StateTag tone="error">{t('state.failed')}</StateTag>
          <p className="text-xs text-muted-foreground">
            {t('attention.asks', { name, task: decision.task.title })} ·{' '}
            <Waiting since={decision.since} />
          </p>
          {decision.task.failure && (
            <p className="text-sm break-words text-muted-foreground">
              {decision.task.failure.message}
            </p>
          )}
          <FailedActions task={decision.task} />
        </Row>
      );
    }
    case 'proposal':
      return (
        <Row icon={<Zap />} tone="warning" task={decision.task}>
          <StateTag tone="warning">{t('proposal.waits')}</StateTag>
          <p className="text-xs text-muted-foreground">
            {t('attention.asks', { name, task: decision.task.title })} ·{' '}
            <Waiting since={decision.since} />
          </p>
          <LazyEventProposalCard proposal={decision.proposal} />
          <div className="flex flex-wrap gap-2">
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
          {decision.rule.kind === 'sentence' ? (
            <p className="text-sm">
              <span className="font-medium">
                {t(OUTCOME_LABELS[decision.rule.outcome ?? 'ask'])}:{' '}
              </span>
              <Quoted text={decision.rule.text} />
            </p>
          ) : (
            <>
              <p className="font-medium">{texts.writtenOut(decision.rule.title)}</p>
              <p className="text-sm whitespace-pre-wrap">{texts.writtenOut(decision.rule.text)}</p>
            </>
          )}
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
    // A key held down answers one card, not each that takes its place.
    if (!event.repeat) act('allow')?.click();
  } else if (key === 'd') {
    if (!event.repeat) act('deny')?.click();
  } else if (key === 'r') {
    act('reply')?.focus();
  } else {
    return;
  }
  event.preventDefault();
}

/**
 * One packet ready for your review: merge it in one click where it is safe to, or open it in Review. Merge is busy while
 * it ships; a refused merge reads the packet's files again, as Review does (its worktree may have changed since), and
 * says why.
 */
function ReadyRow({ task, onOpened }: { task: TaskView; onOpened: () => void }) {
  const { t } = useTranslation();
  const review = useInjection(Review);
  const selectors = useInjection(OfficeSelectors);
  const office = useInjection(OfficeStore);
  const name = useNameOf(task.staffId);
  const change = useOfficeView((snapshot) => selectors.specChangeOf(snapshot, task.id));
  const [shipping, setShipping] = useState(false);
  const [refused, setRefused] = useState<string | undefined>(undefined);
  const merge = async () => {
    setShipping(true);
    setRefused(undefined);
    const [, failure] = await office.run('tasks.ship', { taskId: task.id, way: 'merge' });
    if (failure) {
      await office.files.taskFiles(task.id);
      setRefused(failureMessage(failure.view, t));
    }
    setShipping(false);
  };
  return (
    <Row icon={<Eye />} tone="info" task={task}>
      <p className="text-xs font-semibold text-success">{t('state.readyForReview')}</p>
      <p className="font-medium break-words">{task.title}</p>
      {task.staffId && <p className="text-xs text-muted-foreground">{name}</p>}
      <div className="flex flex-wrap gap-2">
        {review.mergesInOneClick(task, change) && (
          <Button size="sm" disabled={shipping} aria-busy={shipping} onClick={() => void merge()}>
            {shipping && <Loader2 className="animate-spin" aria-hidden />}
            {t('attention.merge')}
          </Button>
        )}
        <Button size="sm" variant="outline" asChild>
          <Link to={`/review?packet=${task.id}`} onClick={onOpened}>
            {t('attention.openReview')}
          </Link>
        </Button>
      </div>
      {refused && (
        <p role="alert" className="text-sm break-words text-destructive">
          {refused}
        </p>
      )}
    </Row>
  );
}

/** Work ready for your review, under the decisions: it blocks nobody, and opens its packet in Review. */
function ReadyForReview({ tasks, onOpened }: { tasks: readonly TaskView[]; onOpened: () => void }) {
  const { t } = useTranslation();
  // Its own id: the bell and the rail can both show the list at once.
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="border-t">
      <h3 id={heading} className="px-4 pt-3 text-xs font-medium text-muted-foreground">
        {t('state.readyForReview')} · {tasks.length}
      </h3>
      <ul>
        {tasks.map((task) => (
          <ReadyRow key={task.id} task={task} onOpened={onOpened} />
        ))}
      </ul>
    </section>
  );
}

/**
 * What blocks someone, the newest first; a reply that holds every time is offered as a rule. The work ready for
 * your review follows.
 */
export function DecideList({
  decisions,
  ready,
  onOpened,
  empty,
  label,
  onPick,
  listRef,
}: {
  decisions: readonly Decision[];
  ready: readonly TaskView[];
  onOpened: () => void;
  /** What the list says with nothing to decide; the bell's own words by default. */
  empty?: string;
  /** The list's name for screen readers; the bell's own by default. */
  label?: string;
  /** Picking a row: its task, for a list that shows where it is (the floor's rail). */
  onPick?: (task: TaskView) => void;
  /** Its scrolling list, for a holder that brings it back to the top. */
  listRef?: Ref<HTMLDivElement>;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [offer, setOffer] = useState<{ text: string; floorId: string } | undefined>(undefined);
  const decided = useRef<DecidedSay>(null);
  return (
    <PickContext.Provider value={onPick}>
      <div ref={listRef} data-decide-list className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {offer && (
          <div
            role="status"
            className="flex flex-col gap-2 border-b bg-primary/5 px-4 py-3 text-sm"
          >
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
        <DecidedNote ref={decided} className="mx-4 mt-3" />
        {decisions.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{empty ?? t('attention.decideEmpty')}</p>
        ) : (
          <ul aria-label={label ?? t('attention.decisions')} onKeyDown={onQueueKey}>
            {decisions.map((decision) => (
              <DecisionRow
                key={decision.key}
                decision={decision}
                onStanding={(text, floorId) => setOffer({ text, floorId })}
                onDecided={(tool, state) => decided.current?.say(tool, state)}
              />
            ))}
          </ul>
        )}
        {ready.length > 0 && <ReadyForReview tasks={ready} onOpened={onOpened} />}
      </div>
    </PickContext.Provider>
  );
}
