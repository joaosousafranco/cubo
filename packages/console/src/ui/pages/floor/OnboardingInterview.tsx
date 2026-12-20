import { type FailureView, STARTER_TEAM } from '@cubo/contract/contract/Commands';
import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { AUTONOMY_PRESETS } from '@cubo/contract/kernel/Autonomy';
import type { FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import {
  type InterviewAnswer,
  type InterviewReading,
  LOOP_MINUTES,
  MAX_STARTER_HIRES,
  type StarterHire,
  type StarterLoop,
  type StarterNote,
  type StarterRequirement,
  type StarterTask,
  type StarterTeam,
} from '@cubo/contract/kernel/Interview';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  BookOpen,
  FolderLock,
  KeyRound,
  Loader2,
  MessageCircleQuestion,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { FixCommand, SharedFixWarning } from '../../components/drawer/FolderAccessCard';
import { failureMessage } from '../../components/failures/failureMessage';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { NativeSelect } from '../../components/primitives/select';
import { Switch } from '../../components/primitives/switch';
import { Textarea } from '../../components/primitives/textarea';

const SKIPPED = z.object({
  folder: z.string(),
  paths: z.array(z.string()),
  more: z.number(),
  system: z.enum(['linux', 'mac', 'windows']),
  fix: z.string().optional(),
  shared: z.string().optional(),
});
const READING = z.object({
  found: z.string(),
  read: z.array(z.string()),
  questions: z.array(z.string()),
  skipped: SKIPPED.optional(),
});

const INTERVIEW_STEPS = ['read', 'ask', 'team'] as const;

type Busy = 'reading' | 'proposing' | 'settingUp';

/** Why the last step failed: the office's failure, when it said one, or an answer the page could not use. */
type Failed = { readonly view?: FailureView };

/** The team as the user edits it: the loop and the first task can be switched off and on again without losing them. */
type Draft = {
  readonly hires: readonly StarterHire[];
  readonly autonomy: StarterTeam['autonomy'];
  readonly loop: StarterLoop;
  readonly loopOn: boolean;
  readonly task: StarterTask;
  readonly taskOn: boolean;
  readonly notes: readonly (StarterNote & { readonly on: boolean })[];
  readonly spec: readonly (StarterRequirement & { readonly on: boolean })[];
};

const draftOf = (team: StarterTeam): Draft => ({
  hires: team.hires,
  autonomy: team.autonomy,
  loop: team.loop ?? { instruction: '', everyMinutes: 60, reason: '' },
  loopOn: team.loop !== undefined,
  task: team.firstTask ?? { title: '', prompt: '', reason: '' },
  taskOn: team.firstTask !== undefined,
  notes: (team.notes ?? []).map((note) => ({ ...note, on: true })),
  spec: (team.spec ?? []).map((requirement) => ({ ...requirement, on: true })),
});

const loopReady = (loop: StarterLoop) =>
  loop.instruction.trim().length > 0 &&
  Number.isInteger(loop.everyMinutes) &&
  loop.everyMinutes >= LOOP_MINUTES.min &&
  loop.everyMinutes <= LOOP_MINUTES.max;

const ready = (draft: Draft) =>
  draft.hires.every((hire) => hire.department.trim()) &&
  (!draft.loopOn || loopReady(draft.loop)) &&
  (!draft.taskOn || draft.task.prompt.trim().length > 0);

const teamOf = (draft: Draft) => ({
  hires: draft.hires.map((hire) => ({ ...hire, department: hire.department.trim() })),
  autonomy: draft.autonomy,
  ...(draft.loopOn ? { loop: draft.loop } : {}),
  ...(draft.taskOn ? { firstTask: draft.task } : {}),
  notes: draft.notes.filter((note) => note.on).map(({ kind, text }) => ({ kind, text })),
  ...(draft.spec.length > 0 ? { spec: [...draft.spec] } : {}),
});

function Why({ reason }: { reason: string }) {
  const { t } = useTranslation();
  return reason ? (
    <p className="text-xs text-muted-foreground">{t('interview.why', { reason })}</p>
  ) : null;
}

/**
 * A new floor's onboarding interview, in place of the empty floor: the office reads the folder, says what it found and
 * asks a few questions, then proposes a starter team the user sets the floor up with, edited or not, or skips.
 */
export function OnboardingInterview({ floor }: { floor: FloorView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const types = selectors.listedTypes(snapshot, floor.id);
  const playbooks = selectors.playbooksFor(snapshot, floor.id);
  const [busy, setBusy] = useState<Busy | undefined>('reading');
  const [failed, setFailed] = useState<Failed | undefined>(undefined);
  const [reading, setReading] = useState<InterviewReading | undefined>(undefined);
  const [answers, setAnswers] = useState<readonly InterviewAnswer[]>([]);
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const started = useRef(false);

  const read = async () => {
    setBusy('reading');
    setFailed(undefined);
    const [value, failure] = await run('floors.interview', { floorId: floor.id });
    const parsed = READING.safeParse(value);
    setBusy(undefined);
    if (failure || !parsed.success) return setFailed(failure ? { view: failure.view } : {});
    setReading(parsed.data);
    setAnswers(parsed.data.questions.map((question) => ({ question, answer: '' })));
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void read();
  });

  const propose = async (found: string) => {
    setBusy('proposing');
    setFailed(undefined);
    const [value, failure] = await run('floors.proposeTeam', {
      floorId: floor.id,
      found,
      answers: [...answers],
    });
    const parsed = STARTER_TEAM.safeParse(value);
    setBusy(undefined);
    if (failure || !parsed.success) return setFailed(failure ? { view: failure.view } : {});
    setDraft(draftOf(parsed.data));
  };

  const found = reading ? { found: reading.found } : {};
  const skip = () => void run('floors.skipInterview', { floorId: floor.id, ...found });
  const setUp = async (current: Draft) => {
    setBusy('settingUp');
    const [, failure] = await run('floors.setUp', {
      floorId: floor.id,
      team: teamOf(current),
      ...found,
    });
    if (failure) setBusy(undefined);
  };
  const change = (changes: Partial<Draft>) =>
    setDraft((current) => current && { ...current, ...changes });
  const changeHire = (index: number, changes: Partial<StarterHire>) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          hires: current.hires.map((hire, at) => (at === index ? { ...hire, ...changes } : hire)),
        },
    );
  const step = draft ? 2 : reading ? 1 : 0;
  const retry = () => void (reading ? propose(reading.found) : read());
  const signInTo =
    failed?.view?.name === 'HarnessAuthenticationFailure'
      ? harnessOf(failed.view, snapshot.settings.officeHarnessId)
      : undefined;

  return (
    <div className="h-full overflow-auto">
      <section
        aria-labelledby="interview-title"
        className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-8 sm:px-6"
        aria-busy={busy !== undefined}
      >
        <header className="flex flex-col gap-2">
          <h2 id="interview-title" className="text-lg font-semibold">
            {t('interview.title', { floor: floor.name })}
          </h2>
          <p className="text-sm text-muted-foreground">{t('interview.intro')}</p>
          <ol aria-label={t('interview.steps')} className="flex gap-4 text-xs">
            {INTERVIEW_STEPS.map((name, index) => (
              <li
                key={name}
                aria-current={index === step ? 'step' : undefined}
                className={index <= step ? 'font-medium text-foreground' : 'text-muted-foreground'}
              >
                {index + 1}. {t(`interview.step.${name}`)}
              </li>
            ))}
          </ol>
        </header>

        {busy && busy !== 'settingUp' && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t(`interview.${busy}`)}
          </p>
        )}

        {signInTo !== undefined ? (
          <SignInFirst harnessId={signInTo} step={reading ? 'propose' : 'read'} onRetry={retry} />
        ) : (
          failed && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span>{t(reading ? 'interview.failedPropose' : 'interview.failedRead')}</span>
                {failed.view && (
                  <span className="text-xs text-muted-foreground wrap-anywhere">
                    {failureMessage(failed.view, t)}
                  </span>
                )}
              </div>
              <Button size="sm" variant="outline" onClick={retry}>
                {t('interview.retry')}
              </Button>
            </div>
          )
        )}

        {reading && (
          <section
            aria-labelledby="interview-found"
            className="flex flex-col gap-2 rounded-lg border bg-card p-4"
          >
            <h3 id="interview-found" className="flex items-center gap-2 text-sm font-medium">
              <BookOpen className="size-4 text-muted-foreground" aria-hidden />
              {t('interview.found')}
            </h3>
            <p className="text-sm">{reading.found}</p>
            <p className="text-xs text-muted-foreground">
              {reading.read.length > 0
                ? t('interview.readFiles', { files: reading.read.join(', ') })
                : t('interview.readNothing')}
            </p>
            {reading.skipped && <SkippedFiles skipped={reading.skipped} />}
          </section>
        )}

        {reading && !draft && (
          <section aria-labelledby="interview-questions" className="flex flex-col gap-3">
            <h3 id="interview-questions" className="flex items-center gap-2 text-sm font-medium">
              <MessageCircleQuestion className="size-4 text-muted-foreground" aria-hidden />
              {t('interview.questions')}
            </h3>
            {answers.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('interview.noQuestions')}</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">{t('interview.questionsHint')}</p>
                {answers.map((each, index) => (
                  <label key={each.question} className="flex flex-col gap-1.5 text-sm">
                    {each.question}
                    <Textarea
                      rows={2}
                      value={each.answer}
                      onChange={(event) =>
                        setAnswers((current) =>
                          current.map((one, at) =>
                            at === index ? { ...one, answer: event.target.value } : one,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy !== undefined} onClick={() => void propose(reading.found)}>
                {t('interview.propose')}
              </Button>
              <Button variant="ghost" onClick={skip}>
                {t('interview.skip')}
              </Button>
            </div>
          </section>
        )}

        {draft && (
          <section aria-labelledby="interview-team" className="flex flex-col gap-5">
            <div>
              <h3 id="interview-team" className="flex items-center gap-2 text-sm font-medium">
                <Users className="size-4 text-muted-foreground" aria-hidden />
                {t('interview.team')}
              </h3>
              <p className="text-xs text-muted-foreground">{t('interview.teamHint')}</p>
            </div>
            <ul aria-label={t('interview.people')} className="flex flex-col gap-2">
              {draft.hires.length === 0 && (
                <li className="text-sm text-muted-foreground">{t('interview.noOne')}</li>
              )}
              {draft.hires.map((hire, index) => {
                const title =
                  types.find((type) => type.id === hire.agentTypeId)?.title ?? hire.agentTypeId;
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place and have no id of their own
                  <li key={index} className="flex flex-col gap-1.5 rounded-lg border bg-card p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        aria-label={t('interview.type')}
                        value={hire.agentTypeId}
                        className="w-44"
                        onChange={(event) => changeHire(index, { agentTypeId: event.target.value })}
                      >
                        {types.map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.title}
                          </option>
                        ))}
                      </NativeSelect>
                      <Input
                        aria-label={t('interview.department')}
                        value={hire.department}
                        maxLength={40}
                        className="min-w-32 flex-1"
                        onChange={(event) => changeHire(index, { department: event.target.value })}
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('interview.remove', { type: title })}
                        onClick={() =>
                          change({ hires: draft.hires.filter((_, at) => at !== index) })
                        }
                      >
                        <X />
                      </Button>
                    </div>
                    <Why reason={hire.reason} />
                  </li>
                );
              })}
            </ul>
            {types.length > 0 && draft.hires.length < MAX_STARTER_HIRES && (
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() =>
                  change({
                    hires: [
                      ...draft.hires,
                      { agentTypeId: types[0]!.id, department: types[0]!.title, reason: '' },
                    ],
                  })
                }
              >
                <Plus />
                {t('interview.addPerson')}
              </Button>
            )}

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">{t('interview.autonomy')}</legend>
              <Segmented
                type="single"
                aria-label={t('interview.autonomy')}
                value={draft.autonomy.preset}
                className="self-start"
                onValueChange={(value) => {
                  const preset = AUTONOMY_PRESETS.find((each) => each === value);
                  if (preset) change({ autonomy: { ...draft.autonomy, preset } });
                }}
              >
                {AUTONOMY_PRESETS.map((preset) => (
                  <SegmentedItem key={preset} value={preset}>
                    {t(`autonomy.${preset}`)}
                  </SegmentedItem>
                ))}
              </Segmented>
              <p className="text-xs text-muted-foreground">
                {t(`autonomy.${draft.autonomy.preset}Hint`)}
              </p>
              <Why reason={draft.autonomy.reason} />
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="interview-loop"
                  checked={draft.loopOn}
                  onCheckedChange={(loopOn) => change({ loopOn })}
                />
                <label htmlFor="interview-loop" className="text-sm font-medium">
                  {t('interview.loop')}
                </label>
              </div>
              <p className="text-xs text-muted-foreground">{t('interview.loopHint')}</p>
              {draft.loopOn && (
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    {t('interview.everyMinutes')}
                    <Input
                      type="number"
                      min={LOOP_MINUTES.min}
                      max={LOOP_MINUTES.max}
                      value={draft.loop.everyMinutes}
                      className="w-24"
                      onChange={(event) =>
                        change({
                          loop: { ...draft.loop, everyMinutes: Number(event.target.value) },
                        })
                      }
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm">
                    {t('interview.instruction')}
                    <Textarea
                      rows={2}
                      value={draft.loop.instruction}
                      onChange={(event) =>
                        change({ loop: { ...draft.loop, instruction: event.target.value } })
                      }
                    />
                  </label>
                  <Why reason={draft.loop.reason} />
                </div>
              )}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="interview-task"
                  checked={draft.taskOn}
                  onCheckedChange={(taskOn) => change({ taskOn })}
                />
                <label htmlFor="interview-task" className="text-sm font-medium">
                  {t('interview.firstTask')}
                </label>
              </div>
              {draft.taskOn && (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1.5 text-sm">
                    {draft.task.title || t('interview.prompt')}
                    <Textarea
                      rows={3}
                      value={draft.task.prompt}
                      onChange={(event) =>
                        change({ task: { ...draft.task, prompt: event.target.value } })
                      }
                    />
                  </label>
                  {playbooks.length > 0 && (
                    <label className="flex flex-col gap-1.5 text-sm">
                      {t('interview.playbook')}
                      <NativeSelect
                        value={draft.task.playbookId ?? ''}
                        onChange={(event) => {
                          const { title, prompt, reason } = draft.task;
                          const playbookId = event.target.value;
                          change({
                            task: { title, prompt, reason, ...(playbookId ? { playbookId } : {}) },
                          });
                        }}
                      >
                        <option value="">{t('interview.noPlaybook')}</option>
                        {playbooks.map((playbook) => (
                          <option key={playbook.id} value={playbook.id}>
                            {playbook.title}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                  )}
                  <Why reason={draft.task.reason} />
                </div>
              )}
            </fieldset>

            {draft.notes.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">{t('interview.notes')}</legend>
                <p className="text-xs text-muted-foreground">{t('interview.notesHint')}</p>
                <ul className="flex flex-col gap-2">
                  {draft.notes.map((note, index) => (
                    <li
                      key={`${note.kind}:${note.text}`}
                      className="flex items-start gap-2 text-sm"
                    >
                      <Switch
                        id={`interview-note-${index}`}
                        checked={note.on}
                        onCheckedChange={(on) =>
                          change({
                            notes: draft.notes.map((each, at) =>
                              at === index ? { ...each, on } : each,
                            ),
                          })
                        }
                      />
                      <label
                        htmlFor={`interview-note-${index}`}
                        className="flex flex-wrap items-baseline gap-x-2"
                      >
                        <span className="text-xs text-muted-foreground">
                          {t(`notebook.kinds.${note.kind}`)}
                        </span>
                        {note.text}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}

            {draft.spec.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">{t('interview.spec')}</legend>
                <p className="text-xs text-muted-foreground">{t('interview.specHint')}</p>
                <ul className="flex flex-col gap-2">
                  {draft.spec.map((requirement, index) => (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: the draft is never reordered and two requirements may read the same
                      key={`${index}:${requirement.capability}:${requirement.title}`}
                      className="flex items-start gap-2 text-sm"
                    >
                      <Switch
                        id={`interview-spec-${index}`}
                        checked={requirement.on}
                        onCheckedChange={(on) =>
                          change({
                            spec: draft.spec.map((each, at) =>
                              at === index ? { ...each, on } : each,
                            ),
                          })
                        }
                      />
                      <label htmlFor={`interview-spec-${index}`} className="flex flex-col gap-0.5">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-xs text-muted-foreground">
                            {requirement.capability}
                          </span>
                          <span className="font-medium">{requirement.title}</span>
                        </span>
                        <span>{requirement.statement}</span>
                        <span className="text-xs text-muted-foreground">
                          {t('interview.specScenario', {
                            when: requirement.when,
                            then: requirement.then,
                          })}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy !== undefined || !ready(draft)}
                onClick={() => void setUp(draft)}
              >
                {busy === 'settingUp' && <Loader2 className="animate-spin" aria-hidden />}
                {t(busy === 'settingUp' ? 'interview.settingUp' : 'interview.setUp')}
              </Button>
              <Button variant="ghost" onClick={skip}>
                {t('interview.skip')}
              </Button>
            </div>
          </section>
        )}

        {!reading && (
          <Button variant="ghost" className="self-start" onClick={skip}>
            {t('interview.skip')}
          </Button>
        )}
      </section>
    </div>
  );
}

/** The harness a sign-in failure names, which the person signs in to: the office's own when it names none. */
function harnessOf(view: FailureView, officeHarnessId: string): string {
  return typeof view.harnessId === 'string' ? view.harnessId : officeHarnessId;
}

/**
 * The office's agent needs a sign-in before the step can go on, which is not about the folder's access: the sign-ins
 * its harness offers, which try the step again once one works, or the way to Harnesses when it offers none here.
 */
function SignInFirst({
  harnessId,
  step,
  onRetry,
}: {
  harnessId: string;
  step: 'read' | 'propose';
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const harness = useSnapshot().harnesses.find((each) => each.id === harnessId);
  const { run } = useInjection(OfficeStore);
  const [signingIn, setSigningIn] = useState<string>();
  /** Signs the harness in with one of its agent's methods: a sign-in window may open, so the reader is told first. */
  const signIn = async (methodId: string): Promise<boolean> => {
    setSigningIn(methodId);
    toast.info(t('harnesses.signInHint'));
    const [, failure] = await run('harnesses.authenticate', { harnessId, methodId });
    setSigningIn(undefined);
    if (!failure) toast.success(t('harnesses.signedIn'));
    return !failure;
  };
  const methods = harness?.probe?.authMethods ?? [];
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-md border border-warning bg-warning/10 p-3 text-sm"
    >
      <p className="flex items-center gap-2 font-medium">
        <KeyRound className="size-4 shrink-0 text-warning" aria-hidden />
        {t(`interview.signIn.${step}`, { harness: harness?.name ?? harnessId })}
      </p>
      <p className="text-xs text-muted-foreground">{t('interview.signIn.hint')}</p>
      <div className="flex flex-wrap gap-2">
        {methods.map((method) => (
          <Button
            key={method.id}
            size="sm"
            disabled={signingIn !== undefined}
            title={method.description}
            onClick={async () => {
              if (await signIn(method.id)) onRetry();
            }}
          >
            <KeyRound />
            {signingIn === method.id
              ? t('harnesses.signingIn')
              : t('harnesses.signInWith', { method: method.name })}
          </Button>
        ))}
        {methods.length === 0 && (
          <Button asChild size="sm">
            <Link to="/harnesses">{t('interview.signIn.open')}</Link>
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={signingIn !== undefined} onClick={onRetry}>
          {t('interview.retry')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The files the office went on without because the person's account may not read them, and how to give the access back
 * (the office never changes it) before reading the folder again.
 */
function SkippedFiles({ skipped }: { skipped: FolderAccessQuestion }) {
  const { t } = useTranslation();
  const label = t('interview.skipped.paths');
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-warning bg-warning/10 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <FolderLock className="size-4 text-warning" aria-hidden />
        {label}
      </p>
      <ul aria-label={label} className="flex flex-col gap-0.5">
        {skipped.paths.map((path) => (
          <li key={path}>
            <code className="font-mono text-xs break-all">{path}</code>
          </li>
        ))}
        {skipped.more > 0 && (
          <li className="text-xs text-muted-foreground">
            {t('drawer.access.more', { count: skipped.more })}
          </li>
        )}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t(`interview.skipped.fix.${skipped.system}`)}
      </p>
      {skipped.fix && <FixCommand command={skipped.fix} />}
      {skipped.fix && skipped.shared && <SharedFixWarning folder={skipped.shared} />}
    </div>
  );
}
