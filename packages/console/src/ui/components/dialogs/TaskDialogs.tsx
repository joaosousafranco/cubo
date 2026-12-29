import { MAX_ATTEMPTS } from '@cubo/contract/kernel/Rewind';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { TEAMWORK_MODES, type TeamworkMode } from '@cubo/contract/kernel/Teamwork';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { TrackRecord } from '../../../domain/models/TrackRecord';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useStepWho } from '../../pages/library/PlaybooksTab';
import { AttachButton, AttachmentChips } from '../attachments/AttachmentChips';
import { insertAt, useAttachments } from '../attachments/useAttachments';
import { CompactionFields, compactionDraft, compactionFrom } from '../CompactionFields';
import { RunModeSelect } from '../drawer/RunModeSelect';
import { FinishSwitch } from '../FinishSwitch';
import { tellStartFailures } from '../failures/startFailures';
import { InfoTip } from '../InfoTip';
import { NoChecksNote } from '../NoChecksNote';
import { Button } from '../primitives/button';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { NativeSelect } from '../primitives/select';
import { Textarea } from '../primitives/textarea';
import { MicButton } from '../speech/MicButton';
import { Field, FormDialog } from './FormDialog';

import {
  type CheckState,
  type CheckTarget,
  describeCheck,
  StaffingCheckPanel,
} from './StaffingCheck';

type Target = 'auto' | 'agentType' | 'person' | 'skills';

const TARGETS: readonly string[] = ['auto', 'agentType', 'person', 'skills'];

const isTarget = (value: string): value is Target => TARGETS.includes(value);

/** The most skills a skills-only task may pick. */
export const MAX_TASK_SKILLS = 10;

/**
 * Gives a task: to whoever the office picks after reading it, to someone of an agent type, or to a chosen person. For a type
 * or a person it shows, before you start, who takes the task: someone free, a new hire or the queue. It closes at once; the
 * task shows among the starting ones until the office has found its person. Given a failed task to take over (`replaces`),
 * it says so and closes that task once the new one starts, so its card goes; a task that works again meanwhile, retried,
 * stays open, and the dialog, or a toast once it has closed, says why.
 */
export function NewTaskDialog({
  floorId,
  staffId,
  prompt: brief,
  replaces,
}: {
  floorId: string;
  staffId?: string | undefined;
  prompt?: string | undefined;
  replaces?: string | undefined;
}) {
  const selectors = useInjection(OfficeSelectors);
  const trackRecords = useInjection(TrackRecord);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const office = useInjection(OfficeStore);
  const people = selectors.staffOnFloor(snapshot, floorId);
  const forPerson = selectors.personById(snapshot, staffId);
  const [prompt, setPrompt] = useState(brief ?? '');
  const promptBox = useRef<HTMLTextAreaElement>(null);
  const draft = useAttachments(prompt, setPrompt, promptBox);
  const [target, setTarget] = useState<Target>(forPerson ? 'person' : 'auto');
  const [personId, setPersonId] = useState(forPerson?.id ?? people[0]?.id ?? '');
  const [agentTypeId, setAgentTypeId] = useState(
    selectors.listedTypes(snapshot, floorId)[0]?.id ?? '',
  );
  const [skillIds, setSkillIds] = useState<readonly string[]>([]);
  const playbooks = selectors.playbooksFor(snapshot, floorId);
  // A new task lets the office choose its playbook unless the user picks one, or none.
  const [playbookId, setPlaybookId] = useState('auto');
  const [attempts, setAttempts] = useState(1);
  const [finishOnItsOwn, setFinishOnItsOwn] = useState(snapshot.settings.finishOnItsOwn);
  const playbook = playbooks.find((one) => one.id === playbookId);
  const who = useStepWho();
  const pickSkill = (id: string, on: boolean) =>
    setSkillIds((now) =>
      on ? [...now, id].slice(0, MAX_TASK_SKILLS) : now.filter((one) => one !== id),
    );
  const chosenPerson = people.find((p) => p.id === personId);
  const chosenType =
    target === 'person'
      ? selectors.agentTypeById(snapshot, chosenPerson?.agentTypeId)
      : target === 'agentType'
        ? selectors.agentTypeById(snapshot, agentTypeId)
        : undefined;
  const { run } = useInjection(OfficeStore);
  const [runMode, setRunMode] = useState<RunMode | undefined>(undefined);
  const effectiveRunMode =
    runMode ??
    trackRecords.earnedRunMode(selectors.floorById(snapshot, floorId), chosenType?.id) ??
    chosenType?.defaultRunMode ??
    snapshot.settings.defaultRunMode;
  const checkTarget: CheckTarget | undefined =
    target === 'person' && personId
      ? { kind: 'person', staffId: personId }
      : target === 'agentType' && agentTypeId
        ? { kind: 'agentType', agentTypeId }
        : undefined;
  const typeTitle = chosenType?.title ?? '';
  const usual = chosenType ? tokenUsage.usualRange(snapshot, chosenType.id) : undefined;
  // A race runs each attempt in its own worktree, or its own copy on a floor without git.
  const raceable = !playbook && target !== 'skills';
  const racing = raceable && attempts > 1;
  const oneAttempt = usual ?? tokenUsage.usualOnFloor(snapshot, floorId);
  // Who would take the task, asked again when the choice changes or the office does; the last answer stays meanwhile.
  const checkKind = checkTarget?.kind;
  const checkId = checkTarget?.kind === 'person' ? checkTarget.staffId : checkTarget?.agentTypeId;
  const { data: checked, fetching: checking } = useService<CheckState | undefined>(
    {
      service: async () => {
        if (!checkKind || !checkId) return undefined;
        const asked =
          checkKind === 'person'
            ? { kind: checkKind, staffId: checkId }
            : { kind: checkKind, agentTypeId: checkId };
        const [answer, failure] = await office.checkStaffing({ floorId, target: asked });
        return failure
          ? { kind: 'failed', failure: failure.view }
          : { kind: 'ready', check: answer };
      },
      staleData: true,
    },
    [office, floorId, checkKind, checkId, snapshot],
  );
  const check: CheckState =
    !checked || (checking && checked.kind !== 'ready') ? { kind: 'checking' } : checked;
  const ready = check.kind === 'ready' ? describeCheck(check.check, typeTitle) : undefined;
  const hireName =
    check.kind === 'ready' && check.check.decision.kind === 'hire'
      ? check.check.decision.name
      : undefined;

  const start = async () => {
    void office
      .startTask({
        floorId,
        prompt,
        runMode: effectiveRunMode,
        target: playbook
          ? { kind: 'auto' }
          : target === 'skills'
            ? { kind: 'skills', skillIds: [...skillIds] }
            : (checkTarget ?? { kind: 'auto' }),
        ...(playbookId && playbooks.length > 0 ? { playbookId } : {}),
        ...(hireName && !playbook ? { hireName } : {}),
        ...(draft.attachments.length > 0 ? { attachments: [...draft.attachments] } : {}),
        ...(racing ? { attempts } : {}),
        finishOnItsOwn,
      })
      .then(async (result) => {
        tellStartFailures(result, t);
        if (result[1]) return;
        // Only a task still failed is closed: one retried, or closed, while the dialog was open is left as it is now. The
        // office is read as it is now, not as the dialog drew it; a task was given from a loaded office.
        const now = office.getState().snapshot!;
        const still = selectors.taskById(now, replaces);
        if (!still) return;
        if (selectors.displayStateOf(now, still).state === 'failed') {
          await run('tasks.close', { taskId: still.id });
          return;
        }
        toast.info(t('dialogs.newTask.leftOpen', { title: still.title }));
      });
    return true;
  };
  const replaced = selectors.taskById(snapshot, replaces);
  const replacedWorks = replaced && selectors.displayStateOf(snapshot, replaced).state !== 'failed';

  const canSubmit =
    prompt.trim().length > 0 &&
    (playbook !== undefined ||
      target === 'auto' ||
      (target === 'skills' && skillIds.length > 0) ||
      (checkTarget !== undefined && check.kind !== 'failed'));
  return (
    <FormDialog
      title={
        forPerson
          ? t('dialogs.newTask.titleFor', { name: forPerson.name })
          : t('dialogs.newTask.title')
      }
      submitLabel={
        !playbook && target !== 'auto' && ready
          ? t(ready.submit.key, ready.submit.params)
          : t('dialogs.newTask.submit')
      }
      {...(replaced
        ? {
            description: t(
              replacedWorks ? 'dialogs.newTask.staysOpen' : 'dialogs.newTask.replaces',
              { title: replaced.title },
            ),
          }
        : {})}
      canSubmit={canSubmit}
      onSubmit={start}
      wide
    >
      <Field label={t('dialogs.newTask.prompt')} htmlFor="task-prompt">
        <div className="flex flex-col gap-2" onDrop={draft.onDrop} onDragOver={draft.onDragOver}>
          <div className="flex items-start gap-2">
            <Textarea
              id="task-prompt"
              ref={promptBox}
              value={prompt}
              placeholder={t('dialogs.newTask.promptPlaceholder')}
              onChange={(event) => setPrompt(event.target.value)}
              onPaste={draft.onPaste}
              className="min-h-32"
              autoFocus
            />
            <div className="flex flex-col gap-2">
              <AttachButton draft={draft} />
              <MicButton
                onText={(words) =>
                  setPrompt(insertAt(prompt, promptBox.current?.selectionStart, words))
                }
              />
            </div>
          </div>
          <AttachmentChips draft={draft} />
        </div>
      </Field>
      {playbooks.length > 0 && (
        <Field
          label={t('dialogs.newTask.playbook')}
          htmlFor="task-playbook"
          hint={
            playbook
              ? t('dialogs.newTask.playbookHint')
              : playbookId
                ? t('dialogs.newTask.playbookAutoHint')
                : undefined
          }
        >
          <NativeSelect
            id="task-playbook"
            value={playbookId}
            onChange={(event) => setPlaybookId(event.target.value)}
          >
            <option value="">{t('dialogs.newTask.playbookNone')}</option>
            <option value="auto">{t('dialogs.newTask.playbookAuto')}</option>
            {playbooks.map((one) => (
              <option key={one.id} value={one.id}>
                {one.title}
              </option>
            ))}
          </NativeSelect>
          {playbook && (
            <ol
              aria-label={t('dialogs.newTask.playbookSteps', { title: playbook.title })}
              className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
            >
              {playbook.steps.map((step, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: a playbook's steps are fixed and may share a title
                  key={`${index}-${step.title}`}
                >
                  {index + 1}. {step.title} <span className="text-foreground">{who(step)}</span>
                </li>
              ))}
            </ol>
          )}
        </Field>
      )}
      {!playbook && (
        <div className="flex flex-col gap-2">
          <span id="task-send-to" className="text-sm font-medium">
            {t('dialogs.newTask.sendTo')}
          </span>
          <Segmented
            type="single"
            aria-labelledby="task-send-to"
            value={target === 'skills' ? '' : target}
            onValueChange={(value) => isTarget(value) && setTarget(value)}
            className="self-start"
          >
            <SegmentedItem value="auto">
              <Sparkles />
              {t('dialogs.newTask.toAuto')}
            </SegmentedItem>
            <SegmentedItem value="agentType">{t('dialogs.newTask.toType')}</SegmentedItem>
            <SegmentedItem value="person">{t('dialogs.newTask.toPerson')}</SegmentedItem>
          </Segmented>
          {target === 'auto' && (
            <p className="text-xs text-muted-foreground">{t('dialogs.newTask.toAutoHint')}</p>
          )}
          {target === 'agentType' && (
            <>
              <p className="text-xs text-muted-foreground">{t('dialogs.newTask.toTypeHint')}</p>
              <fieldset aria-labelledby="task-send-to" className="grid gap-2 sm:grid-cols-2">
                {selectors.listedTypes(snapshot, floorId).map((type) => (
                  <label
                    key={type.id}
                    className="flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      name="task-agent-type"
                      value={type.id}
                      checked={type.id === agentTypeId}
                      onChange={() => setAgentTypeId(type.id)}
                      className="sr-only"
                    />
                    <span className="text-sm font-medium">{type.title}</span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {type.description}
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {target === 'person' &&
            (people.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('dialogs.newTask.noPeople')}</p>
            ) : (
              <NativeSelect
                aria-label={t('dialogs.newTask.person')}
                value={personId}
                onChange={(event) => setPersonId(event.target.value)}
              >
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} · {selectors.agentTypeById(snapshot, person.agentTypeId)?.title}
                  </option>
                ))}
              </NativeSelect>
            ))}
        </div>
      )}
      {!playbook && selectors.skillsOnFloor(snapshot, floorId).length > 0 && (
        <details className="flex flex-col gap-2">
          <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
            {t('dialogs.newTask.moreOptions')}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={target === 'skills'}
                onChange={(event) => setTarget(event.target.checked ? 'skills' : 'auto')}
              />
              {t('dialogs.newTask.toSkills')}
            </label>
            {target === 'skills' && (
              <fieldset
                aria-label={t('dialogs.newTask.toSkills')}
                className="flex flex-col gap-1.5"
              >
                <p className="text-xs text-muted-foreground">
                  {t('dialogs.newTask.toSkillsHint', {
                    count: skillIds.length,
                    max: MAX_TASK_SKILLS,
                  })}
                </p>
                {selectors.skillsOnFloor(snapshot, floorId).map((skill) => (
                  <label
                    key={skill.id}
                    className="flex items-start gap-2 text-sm"
                    title={skill.description}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-primary"
                      checked={skillIds.includes(skill.id)}
                      disabled={!skillIds.includes(skill.id) && skillIds.length >= MAX_TASK_SKILLS}
                      onChange={(event) => pickSkill(skill.id, event.target.checked)}
                    />
                    <span className="font-mono text-xs leading-5">{skill.id}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </details>
      )}
      {raceable && (
        <div className="flex flex-col gap-2">
          <span id="task-attempts" className="text-sm font-medium">
            {t('dialogs.newTask.attempts')}
          </span>
          <Segmented
            type="single"
            aria-labelledby="task-attempts"
            value={String(attempts)}
            onValueChange={(value) => value && setAttempts(Number(value))}
            className="self-start"
          >
            {Array.from({ length: MAX_ATTEMPTS }, (_, index) => index + 1).map((count) => (
              <SegmentedItem key={count} value={String(count)}>
                {count === 1
                  ? t('dialogs.newTask.oneAttempt')
                  : t('dialogs.newTask.race', { count })}
              </SegmentedItem>
            ))}
          </Segmented>
          <p className="text-xs text-muted-foreground">
            {racing
              ? oneAttempt
                ? t('dialogs.newTask.raceCost', {
                    count: attempts,
                    low: tokenUsage.formatTokens(oneAttempt.low * attempts, i18n.language),
                    high: tokenUsage.formatTokens(oneAttempt.high * attempts, i18n.language),
                  })
                : t('dialogs.newTask.raceCostUnknown', { count: attempts })
              : t('dialogs.newTask.attemptsHint')}
          </p>
        </div>
      )}
      {!playbook && checkTarget && <StaffingCheckPanel state={check} type={typeTitle} />}
      {!playbook && usual && (
        <p className="text-xs text-muted-foreground">
          {t('dialogs.newTask.usually', {
            type: typeTitle,
            low: tokenUsage.formatTokens(usual.low, i18n.language),
            high: tokenUsage.formatTokens(usual.high, i18n.language),
          })}
        </p>
      )}
      <Field
        label={t('runMode.label')}
        htmlFor="task-run-mode"
        hint={t(`runMode.${effectiveRunMode}Hint`)}
      >
        <div className="flex items-center gap-2">
          <RunModeSelect id="task-run-mode" value={effectiveRunMode} onChange={setRunMode} />
          {effectiveRunMode !== snapshot.settings.defaultRunMode && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="shrink-0"
              onClick={() => void run('settings.update', { defaultRunMode: effectiveRunMode })}
            >
              {t('runMode.makeDefault', { mode: t(`runMode.${effectiveRunMode}`) })}
            </Button>
          )}
        </div>
      </Field>
      <FinishSwitch id="task-finish" checked={finishOnItsOwn} onCheckedChange={setFinishOnItsOwn} />
      {finishOnItsOwn && <NoChecksNote floorId={floorId} agentTypeId={chosenType?.id} />}
    </FormDialog>
  );
}

export function SettingsDialog() {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const { settings, harnesses } = snapshot;
  const ruleChecks = useInjection(SentenceRules).inForce(snapshot);
  const [defaultRunMode, setDefaultRunMode] = useState(settings.defaultRunMode);
  const [officeHarnessId, setOfficeHarnessId] = useState(settings.officeHarnessId);
  const [teamwork, setTeamwork] = useState<TeamworkMode>(settings.teamwork);
  const [finishOnItsOwn, setFinishOnItsOwn] = useState(settings.finishOnItsOwn);
  const [compaction, setCompaction] = useState(() => compactionDraft(settings.compaction));
  const save = async () => {
    const [, failure] = await run('settings.update', {
      defaultRunMode,
      officeHarnessId,
      teamwork,
      finishOnItsOwn,
      compaction: compactionFrom(compaction, settings.compaction),
    });
    return !failure;
  };
  return (
    <FormDialog
      title={t('settings.title')}
      description={t('settings.description')}
      submitLabel={t('dialogs.save')}
      onSubmit={save}
    >
      <Field label={t('settings.defaultRunMode')} htmlFor="settings-run-mode">
        <RunModeSelect id="settings-run-mode" value={defaultRunMode} onChange={setDefaultRunMode} />
      </Field>
      <FinishSwitch
        id="settings-finish"
        checked={finishOnItsOwn}
        onCheckedChange={setFinishOnItsOwn}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 flex items-center gap-1 text-sm font-medium">
          {t('settings.teamwork')}
          <InfoTip topic={t('settings.teamwork')}>{t('settings.teamworkAbout')}</InfoTip>
        </legend>
        {TEAMWORK_MODES.map((mode) => (
          <label
            key={mode}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-accent/50 has-checked:border-primary has-checked:bg-primary/5"
          >
            <input
              type="radio"
              name="settings-teamwork"
              value={mode}
              checked={teamwork === mode}
              onChange={() => setTeamwork(mode)}
              className="mt-0.5 size-4 accent-primary"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t(`settings.teamworkMode.${mode}`)}</span>
              <span className="text-xs text-pretty text-muted-foreground">
                {t(`settings.teamworkHint.${mode}`)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        label={t('settings.officeHarness')}
        htmlFor="settings-office-harness"
        hint={[
          t('settings.officeHarnessHint'),
          ...(ruleChecks ? [t('settings.officeHarnessRulesHint')] : []),
        ].join(' ')}
      >
        <NativeSelect
          id="settings-office-harness"
          value={officeHarnessId}
          onChange={(event) => setOfficeHarnessId(event.target.value)}
        >
          {harnesses.map((harness) => (
            <option key={harness.id} value={harness.id}>
              {harness.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <CompactionFields value={compaction} onChange={setCompaction} />
    </FormDialog>
  );
}
