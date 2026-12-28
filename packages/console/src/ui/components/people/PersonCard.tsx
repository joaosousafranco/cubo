import type {
  FloorChatView,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Archive,
  ClipboardPlus,
  ExternalLink,
  MessageCircleQuestion,
  Pause,
  Pencil,
  RotateCcw,
  SendHorizontal,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Attention } from '../../../domain/models/Attention';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { ModelChoices } from '../../../domain/models/ModelChoices';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PersonCards } from '../../../domain/models/PersonCards';
import { PersonContexts } from '../../../domain/models/PersonContexts';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeSelector, useOfficeView } from '../../app/OfficeHooks';
import { canClose, useCloseTask } from '../../app/useCloseTask';
import { useNow } from '../../app/useNow';
import { useDialogs } from '../dialogs/DialogsContext';
import { ChatComposer } from '../dock/ChatDock';
import { Composer } from '../drawer/Composer';
import { NeedsQuestions } from '../drawer/NeedsQuestions';
import { PermissionCard } from '../drawer/PermissionCard';
import { QueuedMessages } from '../drawer/QueuedMessages';
import { TranscriptEntryView } from '../drawer/TranscriptEntryView';
import { tellStartFailures } from '../failures/startFailures';
import { IconButton } from '../IconButton';
import { Button } from '../primitives/button';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';
import { CheckingRules } from '../rules/CheckingRules';
import { Avatar } from './Avatar';
import { ContextSummary } from './ContextSummary';
import { LeadBadge, LeadSeat } from './LeadSeat';
import { StatusBadge, TaskStatusBadge } from './StatusBadge';
import { PersonFlow, TaskDesigns, TaskLineage } from './TaskLineage';

const startedChat = z.object({ id: z.string() });

const ACTIVE = new Set(['starting', 'working', 'waiting']);
const RESTARTABLE = new Set(['stopped', 'failed']);

/** How many of a task's latest entries the person's tab shows; the task's page has them all. */
export const LATEST_ENTRIES = 6;

/** The question not asked yet: its first message starts a chat. */
const NEW_QUESTION = 'new';

/** A person's role, department, model and effort, in a line or two. */
function useRole(person: StaffMemberView) {
  const selectors = useInjection(OfficeSelectors);
  const modelChoices = useInjection(ModelChoices);
  const { t } = useTranslation();
  return useOfficeView((snapshot) => {
    const type = selectors.agentTypeById(snapshot, person.agentTypeId);
    const department = selectors
      .floorById(snapshot, person.floorId)
      ?.departments.find((each) => each.id === person.departmentId);
    const harness = selectors.harnessById(snapshot, type?.harnessId);
    const model = person.modelId
      ? modelChoices.modelName(person.modelId, harness, (tier) => t(`models.tier.${tier}`))
      : undefined;
    const effort = person.effort ? modelChoices.effortName(person.effort, harness) : undefined;
    return {
      role: [type?.title ?? person.agentTypeId, department?.name].filter(Boolean).join(' · '),
      model,
      effort,
    };
  });
}

/** How long a task has been going, in the largest whole unit. */
function OnItFor({ task }: { task: TaskView }) {
  const personCards = useInjection(PersonCards);
  const attention = useInjection(Attention);
  const { t } = useTranslation();
  const { unit, count } = personCards.elapsed(
    attention.minutesSince(task.createdAt, useNow(60_000)),
  );
  return <>{t(`card.for.${unit}`, { count })}</>;
}

/**
 * Work for someone without a task, written to them where you would talk to them: it starts as a new task given to them,
 * so they can change things. For the floor's director it is a message to them, which the office takes to their desk.
 */
function GiveWork({ person, director }: { person: StaffMemberView; director: boolean }) {
  const { t } = useTranslation();
  const office = useInjection(OfficeStore);
  const [text, setText] = useState('');
  const give = (event?: FormEvent) => {
    event?.preventDefault();
    const prompt = text.trim();
    if (!prompt) return;
    setText('');
    void office
      .startTask({
        floorId: person.floorId,
        prompt,
        target: { kind: 'person', staffId: person.id },
      })
      .then((result) => tellStartFailures(result, t));
  };
  const label = director ? t('lead.message') : t('card.giveWork', { name: person.name });
  return (
    <form onSubmit={give} className="flex flex-col gap-1.5 border-t bg-background p-4">
      <div className="flex items-end gap-2">
        <Textarea
          aria-label={label}
          placeholder={label}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) give(event);
          }}
          className="max-h-48 min-h-11 resize-none"
        />
        <Button
          type="submit"
          size="icon"
          aria-label={t('card.giveWorkSend')}
          disabled={!text.trim()}
        >
          <SendHorizontal />
        </Button>
      </div>
      {!director && (
        <p className="text-xs text-muted-foreground">
          {t('card.giveWorkHint', { name: person.name })}
        </p>
      )}
    </form>
  );
}

/** The task a person is on: its step, how long it has been going, and what you can do about it. */
function CurrentWork({ task }: { task: TaskView }) {
  const personCards = useInjection(PersonCards);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { close, closing } = useCloseTask();
  const navigate = useNavigate();
  const step = personCards.currentStep(task);
  // The floor director's desk does not stop: it only restarts.
  const active = ACTIVE.has(task.status) && !task.desk;
  return (
    <section
      aria-label={t('card.current')}
      className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3"
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium break-words">{task.title}</p>
        <TaskStatusBadge task={task} className="shrink-0" />
      </div>
      <p className="text-xs text-muted-foreground">
        {step ? t('card.step', { step }) : t('card.noStep')} · <OnItFor task={task} />
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => navigate(`/floors/${task.floorId}/tasks/${task.id}`)}>
          <ExternalLink />
          {t('card.openTask')}
        </Button>
        {RESTARTABLE.has(task.status) && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void run('tasks.restart', { taskId: task.id })}
          >
            <RotateCcw />
            {t('drawer.restart')}
          </Button>
        )}
        {active && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void run('tasks.stop', { taskId: task.id })}
          >
            <Pause />
            {t('card.pause')}
          </Button>
        )}
        {canClose(task) && (
          <Button size="sm" variant="ghost" disabled={closing} onClick={() => close(task)}>
            <Archive />
            {t('drawer.close')}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Tokens today and the last tasks, and how each ended. */
export function PersonRecord({ person }: { person: StaffMemberView }) {
  const personCards = useInjection(PersonCards);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const recent = useOfficeView((snapshot) => personCards.recentTasksOf(snapshot, person.id));
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{t('card.tokensToday')}</span>
        <span className="font-medium tabular-nums">
          {tokenUsage.formatTokens(person.tokensToday ?? 0, i18n.language)}
        </span>
      </p>
      <section aria-label={t('card.recent')} className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground">{t('card.recent')}</h3>
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('card.noRecent')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {recent.map((task) => (
              <li key={task.id} className="flex items-baseline gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{task.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t(`card.ended.${task.outcome ?? (task.failure ? 'failed' : 'closed')}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** A chat with the person, kept short: what each side said, and nothing else. */
function AskConversation({ chat }: { chat: FloorChatView }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const entries = useOfficeSelector((state) => state.transcripts[chat.id]);
  useEffect(() => {
    void store.openTranscript(chat.id);
  }, [store, chat.id]);
  const said = (entries ?? []).filter((entry) => entry.kind === 'user' || entry.kind === 'agent');
  return (
    <div className="flex max-h-56 flex-col gap-2 overflow-y-auto" aria-live="polite">
      {said.map((entry) => (
        <TranscriptEntryView key={entry.id} entry={entry} />
      ))}
      {chat.working && <p className="text-xs text-muted-foreground">{t('dock.chat.thinking')}</p>}
    </div>
  );
}

/** Ask the person anything: it starts no task and changes nothing; "Make it a task" carries the conversation over. */
export function PersonAsk({ person }: { person: StaffMemberView }) {
  const personCards = useInjection(PersonCards);
  const floorLeads = useInjection(FloorLeads);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const { current, director } = useOfficeView((snapshot) => ({
    current:
      chosen === NEW_QUESTION
        ? undefined
        : (snapshot.floorChats.find((chat) => chat.id === chosen) ??
          personCards.latestChatOf(snapshot, person.id)),
    director: floorLeads.isLead(snapshot, person),
  }));
  const said = useOfficeSelector((state) => (current ? state.transcripts[current.id] : undefined));

  const send = async (text: string) => {
    if (current) {
      const [, failure] = await run('chats.send', { chatId: current.id, text });
      return !failure;
    }
    const [value, failure] = await run('chats.start', {
      floorId: person.floorId,
      text,
      staffId: person.id,
    });
    const started = startedChat.safeParse(value);
    if (failure || !started.success) return false;
    setChosen(started.data.id);
    return true;
  };
  // The floor director takes work as a message at their desk, never as a new task.
  const makeTask = (from: readonly TranscriptEntry[]) => {
    const prompt = personCards.conversationBrief(from, { you: t('card.you'), person: person.name });
    openDialog(
      director
        ? { kind: 'messageDirector', staffId: person.id, prompt }
        : { kind: 'newTask', floorId: person.floorId, staffId: person.id, prompt },
    );
  };

  return (
    <section aria-label={t('card.ask', { name: person.name })} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <MessageCircleQuestion className="size-4 text-muted-foreground" aria-hidden />
        <h3 className="flex-1 text-sm font-medium">{t('card.ask', { name: person.name })}</h3>
        {current && (
          <Button size="sm" variant="ghost" onClick={() => setChosen(NEW_QUESTION)}>
            {t('card.newQuestion')}
          </Button>
        )}
      </div>
      {current ? (
        <AskConversation key={current.id} chat={current} />
      ) : (
        <p className="text-xs text-pretty text-muted-foreground">{t('card.askHint')}</p>
      )}
      <div className="-mx-3 -mb-3">
        <ChatComposer
          key={current?.id ?? 'new'}
          working={current?.working ?? false}
          onSend={send}
          label={t('card.message', { name: person.name })}
          note={t('card.note', { name: person.name })}
          {...(current ? { onStop: () => void run('chats.stop', { chatId: current.id }) } : {})}
        />
      </div>
      {current && !current.working && said && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => makeTask(said)}>
          <ClipboardPlus />
          {t('card.makeTask')}
        </Button>
      )}
    </section>
  );
}

/**
 * What the task is doing now, without leaving the floor: its latest entries in one framed conversation that scrolls with
 * the card (a scroller of its own would trap touch scrolling on a phone) and keeps the newest in view, then what waits on the user (a failure, a permission, a question), answered right
 * here. The task's page has the whole conversation.
 */
function LatestActivity({ task, person }: { task: TaskView; person: StaffMemberView }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const navigate = useNavigate();
  const entries = useOfficeSelector((state) => state.transcripts[task.id]);
  const latest = entries?.slice(-LATEST_ENTRIES);
  const newest = latest?.at(-1)?.id;
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void store.openTranscript(task.id);
  }, [store, task.id]);
  // Each new entry brings the end of the conversation, where the newest is, into view in the card's scroll.
  useEffect(() => {
    if (newest) end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [newest]);

  return (
    <section aria-label={t('card.latest')} className="flex flex-col gap-3">
      <div className="flex flex-col overflow-hidden rounded-md border bg-card">
        <div className="flex items-center gap-2 border-b px-3 py-1.5">
          <h3 className="flex-1 text-sm font-medium">{t('card.latest')}</h3>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => navigate(`/floors/${task.floorId}/tasks/${task.id}`)}
          >
            {t('card.wholeConversation')}
          </Button>
        </div>
        <div aria-live="polite" className="flex flex-col gap-3 p-3">
          {latest === undefined ? (
            <p className="text-xs text-muted-foreground">{t('drawer.loading')}</p>
          ) : latest.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('card.nothingYet')}</p>
          ) : (
            latest.map((entry) => <TranscriptEntryView key={entry.id} entry={entry} />)
          )}
          {task.status === 'working' && (
            <p className="text-xs text-muted-foreground">
              {t('drawer.working', { name: person.name })}
            </p>
          )}
          <div ref={end} />
        </div>
      </div>
      {task.failure && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs"
        >
          {t('drawer.failed', { message: task.failure.message })}
        </p>
      )}
      <CheckingRules task={task} />
      {task.pendingPermission && (
        <PermissionCard
          taskId={task.id}
          request={task.pendingPermission}
          personName={person.name}
        />
      )}
      <NeedsQuestions task={task} personName={person.name} />
    </section>
  );
}

/** The open tasks of someone on several at once, to pick the one the tab shows. */
function TaskPicker({
  tasks,
  shown,
  pick,
}: {
  tasks: readonly TaskView[];
  shown: TaskView;
  pick: (task: TaskView) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('drawer.tasks')} className="flex flex-wrap gap-1.5">
      {tasks.map((task) => (
        <button
          key={task.id}
          type="button"
          aria-current={task.id === shown.id ? 'true' : undefined}
          onClick={() => pick(task)}
          className={cn(
            'flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs',
            task.id === shown.id ? 'border-primary bg-primary/10' : 'hover:bg-accent',
          )}
        >
          <TaskStatusBadge task={task} className="shrink-0 bg-transparent px-0" />
          <span className="truncate">{task.title}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * A person in their tab of the side pane: who they are, the task they are on with what it is doing now, how their work
 * went, and a way to ask them. Only when this is not enough does the user open the task's page.
 */
export function PersonCard({ person }: { person: StaffMemberView }) {
  const selectors = useInjection(OfficeSelectors);
  const personContexts = useInjection(PersonContexts);
  const floorLeads = useInjection(FloorLeads);
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const { role, model, effort } = useRole(person);
  const [picked, pick] = useState<string>();
  // Only this person's part of the office: the card draws again when it changes, not when someone else's does.
  const { tasks, current, context, director } = useOfficeView((snapshot) => ({
    tasks: selectors.openTasksOf(snapshot, person.id),
    current: selectors.currentTaskOf(snapshot, person.id),
    context: personContexts.personContext(snapshot, person),
    // Work for the floor's director goes to their desk, as a message: the office sends it there.
    director: floorLeads.isLead(snapshot, person),
  }));
  const task = tasks.find((each) => each.id === picked) ?? current;
  return (
    <article aria-label={person.name} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <header className="flex items-center gap-3 border-b p-3">
          <Avatar look={person.look} name={person.name} size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate font-display text-base font-semibold">{person.name}</h2>
              {director && <LeadBadge />}
            </div>
            <p className="truncate text-xs text-muted-foreground">{role}</p>
            {model && (
              <p className="truncate text-xs text-muted-foreground">
                {t('drawer.personModel', { model })}
              </p>
            )}
            {effort && (
              <p className="truncate text-xs text-muted-foreground">
                {t('drawer.personEffort', { effort })}
              </p>
            )}
          </div>
          <IconButton
            label={t('card.edit')}
            onClick={() => openDialog({ kind: 'person', staffId: person.id })}
          >
            <Pencil aria-hidden />
          </IconButton>
        </header>
        <div className="flex flex-col gap-3 p-3">
          {context && <ContextSummary context={context} />}
          {task && tasks.length > 1 && (
            <TaskPicker tasks={tasks} shown={task} pick={(each) => pick(each.id)} />
          )}
          {task ? (
            <>
              <CurrentWork task={task} />
              <TaskLineage task={task} />
              <PersonFlow task={task} />
              <TaskDesigns task={task} />
              <LatestActivity key={task.id} task={task} person={person} />
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <StatusBadge status="noTask" />
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  openDialog(
                    director
                      ? { kind: 'messageDirector', staffId: person.id }
                      : { kind: 'newTask', floorId: person.floorId, staffId: person.id },
                  )
                }
              >
                <ClipboardPlus />
                {director ? t('lead.message') : t('drawer.giveTask')}
              </Button>
            </div>
          )}
          <PersonRecord person={person} />
          <LeadSeat person={person} />
        </div>
      </div>
      {/* Talking to them here reaches their work: a message to the task (queued, or steering it), or a new task. */}
      {task ? (
        <>
          <QueuedMessages task={task} personName={person.name} />
          <Composer key={task.id} task={task} personName={person.name} />
        </>
      ) : (
        <GiveWork person={person} director={director} />
      )}
    </article>
  );
}

/** What hovering a person shows: who they are and what they are on. */
export function PersonMiniCard({ person }: { person: StaffMemberView }) {
  const selectors = useInjection(OfficeSelectors);
  const personCards = useInjection(PersonCards);
  const personContexts = useInjection(PersonContexts);
  const floorLeads = useInjection(FloorLeads);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { role } = useRole(person);
  const { task, context, leads, status, oneTask } = useOfficeView((snapshot) => ({
    task: selectors.currentTaskOf(snapshot, person.id),
    context: personContexts.personContext(snapshot, person),
    leads: floorLeads.isLead(snapshot, person),
    status: selectors.personState(snapshot, person.id),
    oneTask: selectors.hereForOneTask(snapshot, person),
  }));
  const step = task ? personCards.currentStep(task) : undefined;
  const tokens = person.tokensToday ?? 0;
  return (
    <div className="flex w-60 flex-col gap-1.5 p-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{person.name}</span>
        {leads && <LeadBadge />}
        <StatusBadge status={status} />
      </div>
      <p className="truncate text-xs text-muted-foreground">
        {role}
        {oneTask && ` (${t('drawer.oneTask')})`}
      </p>
      {task && <p className="line-clamp-2 text-xs">{task.title}</p>}
      {step && <p className="truncate text-xs text-muted-foreground">{t('card.step', { step })}</p>}
      {tokens > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {t('card.tokensTodayShort', { tokens: tokenUsage.formatTokens(tokens, i18n.language) })}
        </p>
      )}
      {context && <ContextSummary context={context} />}
    </div>
  );
}
