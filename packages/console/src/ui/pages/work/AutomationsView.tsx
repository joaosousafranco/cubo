import type { RepeatView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import {
  type AutomationRound,
  TRIGGER_KINDS,
  type TriggerKind,
} from '@cubo/contract/kernel/Automations';
import {
  type EventCondition,
  MAX_EVENT_ROUNDS_PER_HOUR,
  MIN_EVENT_ROUNDS_PER_HOUR,
} from '@cubo/contract/kernel/EventSources';
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { Clock, Pause, Pencil, Play, Plus, Repeat2, X, Zap } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps } from '../../../domain/models/Apps';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Repeats } from '../../../domain/models/Repeats';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { NativeSelect } from '../../components/primitives/select';
import { Switch } from '../../components/primitives/switch';
import { Textarea } from '../../components/primitives/textarea';
import { cn } from '../../components/primitives/utils';
import { conditionsComplete, EventConditions } from '../../components/repeat/EventConditions';
import { EventFields } from '../../components/repeat/EventFields';
import { EventProposalCard } from '../../components/repeat/EventProposalCard';
import { everyText, repeatStatusText } from '../../components/repeat/repeatText';

/** The week as the user reads it, Monday first; 0 is Sunday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const WORKDAYS = [1, 2, 3, 4, 5];
const SUNDAY = new Date(2026, 0, 4);

const dayName = (day: number, language: string, weekday: 'short' | 'long' = 'short') =>
  new Date(SUNDAY.getFullYear(), SUNDAY.getMonth(), SUNDAY.getDate() + day).toLocaleDateString(
    language,
    { weekday },
  );

const timeOf = (at: string, language: string) =>
  new Date(at).toLocaleString(language, { weekday: 'short', hour: '2-digit', minute: '2-digit' });

type Draft = {
  readonly instruction: string;
  readonly minutes: string;
  readonly trigger: TriggerKind;
  readonly paths: string;
  readonly ruleId: string;
  /** The app command a round runs first, as "appId/command". */
  readonly appStep: string;
  readonly command: string;
  readonly hoursOn: boolean;
  readonly days: readonly number[];
  readonly from: string;
  readonly to: string;
  readonly who: string;
  /** Rounds also start when an event arrives. */
  readonly eventOn: boolean;
  readonly eventSource: string;
  /** The event types, comma separated; empty for every type. */
  readonly eventTypes: string;
  /** The data fields the user let through; kept as they are while editing. */
  readonly eventFields: readonly string[] | undefined;
  /** What an event's data must meet to start a round. */
  readonly eventConditions: readonly EventCondition[];
  /** Rounds an hour events may start, as typed; empty for the office's twelve. */
  readonly eventRounds: string;
};

function draftOf(
  officeClock: OfficeClock,
  repeat: RepeatView | undefined,
  firstCheck: string,
  firstStep: string,
  firstSource: string,
): Draft {
  const trigger = repeat?.trigger;
  return {
    instruction: repeat?.instruction ?? '',
    minutes: String(repeat ? Math.max(1, Math.round(repeat.everySeconds / 60)) : 60),
    trigger: trigger?.kind ?? 'schedule',
    paths: trigger?.kind === 'files' ? trigger.paths.join(', ') : '',
    ruleId: trigger?.kind === 'failingCheck' ? trigger.ruleId : firstCheck,
    appStep: trigger?.kind === 'app' ? `${trigger.appId}/${trigger.command}` : firstStep,
    command: repeat?.check ?? '',
    hoursOn: repeat?.hours !== undefined,
    days: repeat?.hours?.days ?? WORKDAYS,
    from: officeClock.clockText(repeat?.hours?.from ?? 540),
    to: officeClock.clockText(repeat?.hours?.to ?? 1080),
    who: 'auto',
    eventOn: repeat?.onEvent !== undefined,
    eventSource: repeat?.onEvent?.sourceId ?? firstSource,
    eventTypes: repeat?.onEvent?.types.join(', ') ?? '',
    eventFields: repeat?.onEvent?.fields,
    eventConditions: repeat?.onEvent?.conditions ?? [],
    eventRounds: repeat?.onEvent?.roundsPerHour?.toString() ?? '',
  };
}

/** The rounds an hour typed: none (the office's twelve), or a whole number from 1 to 60. */
function roundsReady(typed: string): boolean {
  const rounds = Number(typed);
  return (
    typed.trim() === '' ||
    (Number.isInteger(rounds) &&
      rounds >= MIN_EVENT_ROUNDS_PER_HOUR &&
      rounds <= MAX_EVENT_ROUNDS_PER_HOUR)
  );
}

/** Office hours with a day and a start before their end. */
function hoursReady(repeats: Repeats, draft: Draft): boolean {
  const from = repeats.minutesOf(draft.from);
  const to = repeats.minutesOf(draft.to);
  return draft.days.length > 0 && from !== undefined && to !== undefined && from < to;
}

/** The event types the draft names: each trimmed, none empty. */
function eventTypesOf(draft: Draft): string[] {
  return draft.eventTypes
    .split(',')
    .map((type) => type.trim())
    .filter((type) => type !== '');
}

/** What the draft asks the office to keep; the office checks the rest and says what it cannot keep. */
function repeatOf(repeats: Repeats, draft: Draft) {
  const trigger =
    draft.trigger === 'files'
      ? { kind: 'files' as const, paths: draft.paths.split(',').map((path) => path.trim()) }
      : draft.trigger === 'failingCheck'
        ? { kind: 'failingCheck' as const, ruleId: draft.ruleId }
        : draft.trigger === 'app'
          ? {
              kind: 'app' as const,
              appId: draft.appStep.slice(0, draft.appStep.indexOf('/')),
              command: draft.appStep.slice(draft.appStep.indexOf('/') + 1),
            }
          : undefined;
  return {
    instruction: draft.instruction,
    everySeconds: Number(draft.minutes) * 60,
    ...(draft.command.trim() ? { check: draft.command.trim() } : {}),
    ...(trigger ? { trigger } : {}),
    ...(draft.eventOn
      ? {
          onEvent: {
            sourceId: draft.eventSource,
            types: eventTypesOf(draft),
            ...(draft.eventConditions.length > 0 ? { conditions: [...draft.eventConditions] } : {}),
            ...(draft.eventFields ? { fields: [...draft.eventFields] } : {}),
            ...(draft.eventRounds.trim() ? { roundsPerHour: Number(draft.eventRounds) } : {}),
          },
        }
      : {}),
    ...(draft.hoursOn
      ? {
          hours: {
            days: [...draft.days],
            from: repeats.minutesOf(draft.from)!,
            to: repeats.minutesOf(draft.to)!,
          },
        }
      : {}),
  };
}

function AutomationForm({
  floorId,
  task,
  onDone,
}: {
  floorId: string;
  task?: TaskView;
  onDone: () => void;
}) {
  const repeats = useInjection(Repeats);
  const officeClock = useInjection(OfficeClock);
  const floorApps = useInjection(Apps);
  const selectors = useInjection(OfficeSelectors);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const checks = repeats.floorChecks(snapshot, floorId);
  const steps = floorApps.appSteps(snapshot, floorId);
  const sources = snapshot.eventSources;
  const [draft, setDraft] = useState(() =>
    draftOf(
      officeClock,
      task?.repeat,
      checks[0]?.id ?? '',
      steps[0]?.key ?? '',
      sources[0]?.id ?? '',
    ),
  );
  const [saving, setSaving] = useState(false);
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));
  const label = task ? t('automations.edit', { title: task.title }) : t('automations.form');
  const minutes = Number(draft.minutes);
  const ready =
    draft.instruction.trim() !== '' &&
    Number.isInteger(minutes) &&
    minutes >= 1 &&
    minutes <= 1440 &&
    (draft.trigger !== 'failingCheck' || draft.ruleId !== '') &&
    (draft.trigger !== 'app' || draft.appStep !== '') &&
    (!draft.eventOn ||
      (draft.eventSource !== '' &&
        eventTypesOf(draft).length > 0 &&
        conditionsComplete(draft.eventConditions) &&
        roundsReady(draft.eventRounds))) &&
    (!draft.hoursOn || hoursReady(repeats, draft));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const repeat = repeatOf(repeats, draft);
    const [, failure] = await (task
      ? run('automations.update', { taskId: task.id, ...repeat })
      : run('automations.create', {
          floorId,
          target:
            draft.who === 'auto' ? { kind: 'auto' } : { kind: 'agentType', agentTypeId: draft.who },
          ...repeat,
        }));
    // Saved, the form goes away; refused, it stays as it was for another try.
    if (failure) setSaving(false);
    else onDone();
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="automation-instruction">{t('automations.instruction')}</Label>
        <Textarea
          id="automation-instruction"
          value={draft.instruction}
          maxLength={2000}
          placeholder={t('automations.instructionPlaceholder')}
          onChange={(event) => set({ instruction: event.target.value })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-trigger">{t('automations.trigger')}</Label>
          <NativeSelect
            id="automation-trigger"
            value={draft.trigger}
            onChange={(event) =>
              set({
                trigger: TRIGGER_KINDS.find((kind) => kind === event.target.value) ?? 'schedule',
              })
            }
          >
            <option value="schedule">{t('automations.triggers.schedule')}</option>
            <option value="files">{t('automations.triggers.files')}</option>
            {checks.length > 0 && (
              <option value="failingCheck">{t('automations.triggers.failingCheck')}</option>
            )}
            {(steps.length > 0 || draft.trigger === 'app') && (
              <option value="app">{t('automations.triggers.app')}</option>
            )}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-every">{t('automations.every')}</Label>
          <Input
            id="automation-every"
            type="number"
            min={1}
            max={1440}
            value={draft.minutes}
            onChange={(event) => set({ minutes: event.target.value })}
          />
          {draft.trigger !== 'schedule' && (
            <p className="text-xs text-muted-foreground">{t('automations.everyHint')}</p>
          )}
        </div>
      </div>
      {draft.trigger === 'files' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-paths">{t('automations.paths')}</Label>
          <Input
            id="automation-paths"
            value={draft.paths}
            placeholder="src, docs"
            onChange={(event) => set({ paths: event.target.value })}
          />
        </div>
      )}
      {draft.trigger === 'failingCheck' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-check">{t('automations.check')}</Label>
          <NativeSelect
            id="automation-check"
            value={draft.ruleId}
            onChange={(event) => set({ ruleId: event.target.value })}
          >
            {checks.map((rule) => (
              <option key={rule.id} value={rule.id}>
                {rule.title}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {draft.trigger === 'app' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-app">{t('automations.appStep')}</Label>
          <NativeSelect
            id="automation-app"
            value={draft.appStep}
            onChange={(event) => set({ appStep: event.target.value })}
          >
            {steps.map((step) => (
              <option key={step.key} value={step.key}>
                {step.label}
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{t('automations.appStepHint')}</p>
        </div>
      )}
      {draft.trigger === 'schedule' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-command">{t('automations.command')}</Label>
          <Input
            id="automation-command"
            value={draft.command}
            maxLength={2000}
            className="font-mono"
            onChange={(event) => set({ command: event.target.value })}
          />
          <p className="text-xs text-muted-foreground">{t('automations.commandHint')}</p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label className="flex items-center gap-2 font-normal">
          <Switch checked={draft.eventOn} onCheckedChange={(eventOn) => set({ eventOn })} />
          {t('automations.eventOn')}
        </Label>
        {draft.eventOn && (
          <div className="flex flex-col gap-3 pl-11">
            {sources.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('automations.eventSourceNone')}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="automation-event-source">{t('automations.eventSource')}</Label>
                <NativeSelect
                  id="automation-event-source"
                  value={draft.eventSource}
                  onChange={(event) => set({ eventSource: event.target.value })}
                >
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="automation-event-types">{t('automations.eventTypes')}</Label>
              <Input
                id="automation-event-types"
                value={draft.eventTypes}
                placeholder="deploy.failed, alert"
                onChange={(event) => set({ eventTypes: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">{t('automations.eventTypesHint')}</p>
            </div>
            <EventConditions
              conditions={draft.eventConditions}
              onChange={(eventConditions) => set({ eventConditions })}
            />
            <EventFields
              known={sources.find((source) => source.id === draft.eventSource)?.dataFields ?? []}
              picked={draft.eventFields}
              onChange={(eventFields) => set({ eventFields })}
            />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="automation-event-rounds">{t('automations.eventRounds')}</Label>
              <Input
                id="automation-event-rounds"
                type="number"
                inputMode="numeric"
                min={MIN_EVENT_ROUNDS_PER_HOUR}
                max={MAX_EVENT_ROUNDS_PER_HOUR}
                step={1}
                value={draft.eventRounds}
                placeholder="12"
                onChange={(event) => set({ eventRounds: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">{t('automations.eventRoundsHint')}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('automations.eventMode')}: {t('automations.eventModeCareful')}
            </p>
            <p className="text-xs text-muted-foreground">{t('automations.eventCareful')}</p>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label className="flex items-center gap-2 font-normal">
          <Switch checked={draft.hoursOn} onCheckedChange={(hoursOn) => set({ hoursOn })} />
          {t('automations.hoursOn')}
        </Label>
        {draft.hoursOn && (
          <div className="flex flex-wrap items-end gap-3 pl-11">
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-xs text-muted-foreground">
                {t('automations.days')}
              </legend>
              <div className="flex gap-1">
                {WEEK.map((day) => {
                  const on = draft.days.includes(day);
                  return (
                    <Button
                      key={day}
                      type="button"
                      size="sm"
                      variant={on ? 'default' : 'outline'}
                      aria-pressed={on}
                      aria-label={dayName(day, i18n.language, 'long')}
                      className="w-11 px-0"
                      onClick={() =>
                        set({
                          days: on
                            ? draft.days.filter((other) => other !== day)
                            : [...draft.days, day],
                        })
                      }
                    >
                      {dayName(day, i18n.language)}
                    </Button>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="automation-from" className="text-xs text-muted-foreground">
                {t('automations.from')}
              </Label>
              <Input
                id="automation-from"
                type="time"
                value={draft.from}
                className="w-28"
                onChange={(event) => set({ from: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="automation-to" className="text-xs text-muted-foreground">
                {t('automations.to')}
              </Label>
              <Input
                id="automation-to"
                type="time"
                value={draft.to}
                className="w-28"
                onChange={(event) => set({ to: event.target.value })}
              />
            </div>
          </div>
        )}
        {draft.hoursOn && draft.eventOn && (
          <p className="pl-11 text-xs text-muted-foreground">{t('automations.eventHoursHint')}</p>
        )}
      </div>
      {!task && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="automation-who">{t('automations.who')}</Label>
          <NativeSelect
            id="automation-who"
            value={draft.who}
            onChange={(event) => set({ who: event.target.value })}
          >
            <option value="auto">{t('automations.whoAuto')}</option>
            {selectors.listedTypes(snapshot, floorId).map((type) => (
              <option key={type.id} value={type.id}>
                {type.title}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!task && (
          <p className="mr-auto text-xs text-muted-foreground">{t('automations.createHint')}</p>
        )}
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !ready}>
          {task ? t('dialogs.save') : t('automations.create')}
        </Button>
      </div>
    </form>
  );
}

/** What starts the automation's round, in the reader's words. */
function triggerText(
  repeat: RepeatView,
  checkTitle: (ruleId: string) => string | undefined,
  stepLabel: (appId: string, command: string) => string | undefined,
  sourceName: (sourceId: string) => string | undefined,
  t: TFunction,
): string {
  const text = scheduleText(repeat, checkTitle, stepLabel, t);
  return repeat.onEvent
    ? `${text} · ${t('automations.onEvent', {
        source: sourceName(repeat.onEvent.sourceId) ?? t('automations.goneSource'),
      })}`
    : text;
}

function scheduleText(
  repeat: RepeatView,
  checkTitle: (ruleId: string) => string | undefined,
  stepLabel: (appId: string, command: string) => string | undefined,
  t: TFunction,
): string {
  const every = everyText(repeat.everySeconds, t);
  const trigger = repeat.trigger;
  if (trigger?.kind === 'app') {
    return t('automations.onApp', {
      step: stepLabel(trigger.appId, trigger.command) ?? t('automations.goneApp'),
      every,
    });
  }
  if (trigger?.kind === 'files')
    return t('automations.onFiles', { paths: trigger.paths.join(', '), every });
  if (trigger?.kind === 'failingCheck') {
    return t('automations.onCheck', {
      check: checkTitle(trigger.ruleId) ?? t('automations.goneCheck'),
      every,
    });
  }
  return t('automations.onSchedule', { every });
}

function roundText(
  tokenUsage: TokenUsage,
  round: AutomationRound,
  language: string,
  t: TFunction,
): string {
  const at = timeOf(round.at, language);
  if (round.outcome === 'worked' && round.tokens !== undefined) {
    return t('automations.round.workedTokens', {
      at,
      tokens: tokenUsage.formatTokens(round.tokens, language),
    });
  }
  return t(`automations.round.${round.outcome}`, { at });
}

/** The last rounds as dots, oldest first: grey for quiet, filled for work done, hollow for missed. */
function RoundDots({ rounds }: { rounds: readonly AutomationRound[] }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  if (rounds.length === 0)
    return <p className="text-xs text-muted-foreground">{t('automations.noRounds')}</p>;
  const count = (outcome: AutomationRound['outcome']) =>
    rounds.filter((round) => round.outcome === outcome).length;
  const summary = t('automations.rounds', {
    worked: count('worked'),
    quiet: count('quiet'),
    missed: count('missed'),
  });
  const events = count('event');
  return (
    <ol
      aria-label={events > 0 ? t('automations.roundsEvents', { rounds: summary, events }) : summary}
      className="flex flex-wrap items-center gap-1"
    >
      {rounds.map((round) => (
        <li
          key={`${round.at}-${round.outcome}`}
          title={roundText(tokenUsage, round, i18n.language, t)}
          data-outcome={round.outcome}
          className={cn(
            'size-2.5 rounded-full',
            round.outcome === 'worked' && 'bg-primary',
            round.outcome === 'event' && 'bg-brand',
            round.outcome === 'quiet' && 'bg-muted-foreground/30',
            round.outcome === 'missed' && 'border border-muted-foreground/60',
          )}
        />
      ))}
    </ol>
  );
}

function AutomationCard({ task, onOpen }: { task: TaskView; onOpen: (task: TaskView) => void }) {
  const repeats = useInjection(Repeats);
  const officeClock = useInjection(OfficeClock);
  const floorApps = useInjection(Apps);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const now = useNow(1000);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const repeat = repeats.openRepeat(task)!;
  const tokens = repeats.roundTokens(repeat);
  const checkTitle = (ruleId: string) => snapshot.rules.find((rule) => rule.id === ruleId)?.title;
  const stepLabel = (appId: string, command: string) =>
    floorApps
      .appSteps(snapshot, task.floorId, true)
      .find((step) => step.key === `${appId}/${command}`)?.label;
  const sourceName = (sourceId: string) =>
    snapshot.eventSources.find((source) => source.id === sourceId)?.name;
  const hours = repeat.hours;

  if (editing)
    return <AutomationForm floorId={task.floorId} task={task} onDone={() => setEditing(false)} />;

  return (
    <li
      aria-label={task.title}
      className={cn(
        'flex flex-col gap-2 rounded-lg border bg-card p-4',
        repeat.paused && 'border-dashed bg-muted/30',
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <Repeat2 aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-medium">
            <button
              type="button"
              className="cursor-pointer text-left hover:underline"
              aria-label={t('automations.open', { title: task.title })}
              onClick={() => onOpen(task)}
            >
              {task.title}
            </button>
          </h3>
          <p className="text-sm">{triggerText(repeat, checkTitle, stepLabel, sourceName, t)}</p>
          {hours && (
            <p className="text-xs text-muted-foreground">
              {t('automations.hours', {
                days: WEEK.filter((day) => hours.days.includes(day))
                  .map((day) => dayName(day, i18n.language))
                  .join(', '),
                from: officeClock.clockText(hours.from),
                to: officeClock.clockText(hours.to),
              })}
            </p>
          )}
          <p className="truncate text-sm text-muted-foreground" title={repeat.instruction}>
            {repeat.instruction}
          </p>
        </div>
        <span className="flex items-center gap-1 text-xs text-brand tabular-nums">
          <Clock aria-hidden className="size-3" />
          {repeatStatusText(repeats, task, now, t)}
        </span>
      </div>
      <div className="flex flex-col gap-1 pl-6">
        <RoundDots rounds={repeat.rounds ?? []} />
        {tokens !== undefined && (
          <p className="text-xs text-muted-foreground">
            {t('automations.tokens', { tokens: tokenUsage.formatTokens(tokens, i18n.language) })}
          </p>
        )}
      </div>
      {confirming ? (
        <fieldset
          aria-label={t('repeat.stopAsk')}
          className="m-0 flex flex-wrap items-center gap-2 border-0 p-0 pl-6"
        >
          <span className="text-xs">{t('repeat.stopAsk')}</span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('tasks.repeatStop', { taskId: task.id })}
          >
            {t('repeat.stop')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('repeat.keep')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          <Button
            size="sm"
            variant="outline"
            disabled={!repeats.canRunNow(task)}
            title={repeats.canRunNow(task) ? t('repeat.runNowHint') : t('repeat.runNowBusy')}
            onClick={() => void run('tasks.repeatRunNow', { taskId: task.id })}
          >
            <Zap />
            {t('repeat.runNow')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void run('tasks.repeatPause', { taskId: task.id, paused: !repeat.paused })
            }
          >
            {repeat.paused ? <Play /> : <Pause />}
            {repeat.paused ? t('repeat.resume') : t('repeat.pause')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil />
            {t('automations.editShort')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title={t('repeat.stopHint')}
            onClick={() => setConfirming(true)}
          >
            <X />
            {t('repeat.stop')}
          </Button>
        </div>
      )}
    </li>
  );
}

/** The floor's automations: what each does, what starts it, how its last rounds went, and a form for a new one. */
export function AutomationsView({
  floorId,
  onOpen,
}: {
  floorId: string;
  onOpen: (task: TaskView) => void;
}) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const [adding, setAdding] = useState(false);
  const automations = repeats.automationsOn(snapshot, floorId);

  return (
    <div className="flex w-full flex-col gap-4 overflow-y-auto p-5">
      <div className="flex flex-wrap items-start gap-3">
        <p className="flex-1 text-sm text-muted-foreground">{t('automations.about')}</p>
        {!adding && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus />
            {t('automations.add')}
          </Button>
        )}
      </div>
      {snapshot.eventTriggerProposals
        .filter((proposal) => automations.some((task) => task.id === proposal.taskId))
        .map((proposal) => (
          <div key={proposal.id} className="rounded-lg border border-l-2 border-l-warning p-4">
            <EventProposalCard proposal={proposal} />
          </div>
        ))}
      {adding && <AutomationForm floorId={floorId} onDone={() => setAdding(false)} />}
      {automations.length === 0 ? (
        !adding && <p className="text-sm text-muted-foreground">{t('automations.none')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {automations.map((task) => (
            <AutomationCard key={task.id} task={task} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </div>
  );
}
