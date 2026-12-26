import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TierMap } from '@cubo/contract/kernel/Models';
import { type OfficeToolName, OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { RUN_MODES, type RunMode } from '@cubo/contract/kernel/RunMode';
import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { RunModeSelect } from '../drawer/RunModeSelect';
import {
  type CompactionChoice,
  compactionChoice,
  compactionOf,
  HarnessCompactionField,
} from '../HarnessCompactionField';
import { HarnessLaunchLine } from '../harness/HarnessLaunchLine';
import { EffortPicker } from '../models/EffortPicker';
import { ModelPicker } from '../models/ModelPicker';
import { TierMapFields } from '../models/TierMapFields';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';
import { Switch } from '../primitives/switch';
import { Textarea } from '../primitives/textarea';
import { useDialogs } from './DialogsContext';
import { Field, FormDialog } from './FormDialog';

/** From how many library skills on the dialog offers a filter. */
export const SKILL_FILTER_FROM = 6;

/** How many library skills the dialog shows at once, the rest a page away. */
export const SKILLS_PER_PAGE = 6;

/** What `skills.suggest` answers. */
const suggestedSkills = z.object({ skillIds: z.array(z.string()) });

/** What `workshops.start` answers. */
const startedWorkshop = z.object({ id: z.string() });

export function AgentTypeDialog({ agentTypeId }: { agentTypeId?: string }) {
  const officeTools = useInjection(OfficeTools);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const floorSkills = selectors.skillsOnFloor(snapshot, floor?.id);
  const existing = selectors.agentTypeById(snapshot, agentTypeId);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [instructions, setInstructions] = useState(existing?.instructions ?? '');
  /** '' is any harness: the type's people run on the office's. */
  const [harnessId, setHarnessId] = useState(
    existing && !existing.anyHarness ? existing.harnessId : '',
  );
  const officeHarnessId = snapshot.settings.officeHarnessId;
  const officeHarness = selectors.harnessById(snapshot, officeHarnessId);
  const typeHarness = harnessId ? selectors.harnessById(snapshot, harnessId) : officeHarness;
  const [defaultRunMode, setDefaultRunMode] = useState<RunMode>(
    existing?.defaultRunMode ?? snapshot.settings.defaultRunMode,
  );
  const [model, setModel] = useState(existing?.model ?? '');
  const [effort, setEffort] = useState(existing?.effort ?? '');
  const [tools, setTools] = useState<readonly OfficeToolName[]>(() =>
    existing
      ? officeTools.officeToolsOf(existing)
      : officeTools.officeToolsOf({ id: '', builtIn: false }),
  );
  const [skills, setSkills] = useState<readonly string[]>(existing?.skills ?? []);
  const [recurrent, setRecurrent] = useState(existing?.recurrent ?? false);
  const [mayWrite, setMayWrite] = useState(existing?.mayWrite ?? true);
  const [mayRun, setMayRun] = useState(existing?.mayRun ?? true);
  const [suggesting, setSuggesting] = useState(false);
  const [noneFits, setNoneFits] = useState(false);
  const suggestSkills = async () => {
    setSuggesting(true);
    const [value] = await run('skills.suggest', { title, description, instructions });
    setSuggesting(false);
    const suggested = suggestedSkills.safeParse(value);
    if (!suggested.success) return;
    const { skillIds } = suggested.data;
    setNoneFits(skillIds.length === 0);
    setSkills((now) => [...new Set([...now, ...skillIds])]);
  };
  const [skillFilter, setSkillFilter] = useState('');
  const [skillPage, setSkillPage] = useState(0);
  const known = new Set(snapshot.skills.map((skill) => skill.id));
  const wantedSkill = skillFilter.trim().toLowerCase();
  const listedSkills = floorSkills.filter(
    (skill) =>
      !wantedSkill || `${skill.id} ${skill.description}`.toLowerCase().includes(wantedSkill),
  );
  const skillPages = Math.max(1, Math.ceil(listedSkills.length / SKILLS_PER_PAGE));
  const currentSkillPage = Math.min(skillPage, skillPages - 1);
  const shownSkills = listedSkills.slice(
    currentSkillPage * SKILLS_PER_PAGE,
    (currentSkillPage + 1) * SKILLS_PER_PAGE,
  );
  const pickSkill = (id: string, on: boolean) =>
    setSkills((now) => (on ? [...now, id] : now.filter((one) => one !== id)));
  const toggle = (tool: OfficeToolName, on: boolean) =>
    setTools((now) =>
      officeTools.chosenTools(on ? [...now, tool] : now.filter((one) => one !== tool)),
    );

  const save = async () => {
    const settings = {
      defaultRunMode,
      ...(model.trim() ? { model: model.trim() } : {}),
      ...(effort.trim() ? { effort: effort.trim() } : {}),
      tools: [...tools],
      skills: [...skills],
      recurrent,
      mayWrite,
      mayRun,
    };
    if (!existing) {
      /** Only what the user changed from the defaults: the proposal is not pinned to choices they never made. */
      const defaultTools = officeTools.officeToolsOf({ id: '', builtIn: false });
      const sameTools = (a: readonly string[], b: readonly string[]) =>
        [...a].sort().join() === [...b].sort().join();
      const chosen = {
        ...(defaultRunMode !== snapshot.settings.defaultRunMode ? { defaultRunMode } : {}),
        ...(settings.model ? { model: settings.model } : {}),
        ...(settings.effort ? { effort: settings.effort } : {}),
        ...(sameTools(tools, defaultTools) ? {} : { tools: [...tools] }),
        ...(skills.length > 0 ? { skills: [...skills] } : {}),
        ...(recurrent ? { recurrent } : {}),
        ...(mayWrite ? {} : { mayWrite }),
        ...(mayRun ? {} : { mayRun }),
      };
      /** A new type is proposed from its instructions in a workshop, to iterate on before it is saved. */
      const [started, failure] = await run('workshops.start', {
        kind: 'agentType',
        text: instructions,
        ...(floor ? { floorId: floor.id } : {}),
        ...(Object.keys(chosen).length > 0 ? { preferences: chosen } : {}),
      });
      const workshop = startedWorkshop.safeParse(started);
      if (failure || !workshop.success) return false;
      // The workshop replaces this dialog: return false so the form does not close it again.
      openDialog({ kind: 'workshop', workshopKind: 'agentType', workshopId: workshop.data.id });
      return false;
    }
    const [, failure] = await run('agentTypes.update', {
      agentTypeId: existing.id,
      title,
      description,
      instructions,
      ...(harnessId ? { harnessId } : {}),
      ...settings,
    });
    return !failure;
  };

  return (
    <FormDialog
      title={existing ? t('agentTypes.edit') : t('agentTypes.create')}
      submitLabel={existing ? t('dialogs.save') : t('dialogs.create')}
      canSubmit={
        instructions.trim().length > 0 || (existing !== undefined && title.trim().length > 0)
      }
      onSubmit={save}
      wide
    >
      {existing && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('agentTypes.titleLabel')} htmlFor="type-title">
              <Input
                id="type-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                autoFocus
              />
            </Field>
            <Field label={t('agentTypes.harness')} htmlFor="type-harness">
              <NativeSelect
                id="type-harness"
                value={harnessId}
                onChange={(event) => setHarnessId(event.target.value)}
              >
                <option value="">
                  {t('agentTypes.anyHarness', { name: officeHarness?.name ?? officeHarnessId })}
                </option>
                {snapshot.harnesses.map((harness) => (
                  <option key={harness.id} value={harness.id}>
                    {harness.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label={t('agentTypes.description')} htmlFor="type-description">
            <Input
              id="type-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
        </>
      )}
      <Field
        label={t('agentTypes.instructions')}
        htmlFor="type-instructions"
        hint={t('agentTypes.instructionsHint')}
      >
        <Textarea
          id="type-instructions"
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          className="min-h-40 font-mono text-xs"
          autoFocus={!existing}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('agentTypes.defaultRunMode')} htmlFor="type-run-mode">
          <RunModeSelect id="type-run-mode" value={defaultRunMode} onChange={setDefaultRunMode} />
        </Field>
        <Field label={t('models.label')} htmlFor="type-model" hint={t('agentTypes.modelHint')}>
          <ModelPicker
            id="type-model"
            value={model}
            onChange={setModel}
            harness={typeHarness}
            defaultLabel={t('models.harnessDefault')}
          />
        </Field>
        <Field label={t('efforts.label')} htmlFor="type-effort" hint={t('efforts.hint')}>
          <EffortPicker
            id="type-effort"
            value={effort}
            onChange={setEffort}
            harness={typeHarness}
            defaultLabel={t('efforts.harnessDefault')}
          />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t('agentTypes.abilities')}</legend>
        <p className="-mt-1 text-xs text-muted-foreground">{t('agentTypes.abilitiesHint')}</p>
        {(
          [
            ['write', mayWrite, setMayWrite],
            ['run', mayRun, setMayRun],
          ] as const
        ).map(([ability, on, set]) => (
          <div key={ability} className="flex items-center justify-between gap-4">
            <label htmlFor={`type-may-${ability}`} className="text-sm">
              {t(`agentTypes.may.${ability}`)}
            </label>
            <Switch id={`type-may-${ability}`} checked={on} onCheckedChange={set} />
          </div>
        ))}
        {(!mayWrite || !mayRun) && (
          <p className="text-xs text-warning">{t('agentTypes.abilitiesWarning')}</p>
        )}
      </fieldset>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="type-recurrent" className="text-sm font-medium">
            {t('agentTypes.recurrent')}
          </label>
          <p className="text-xs text-muted-foreground">{t('agentTypes.recurrentHint')}</p>
        </div>
        <Switch id="type-recurrent" checked={recurrent} onCheckedChange={setRecurrent} />
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t('agentTypes.tools')}</legend>
        <p className="-mt-1 text-xs text-muted-foreground">{t('agentTypes.toolsHint')}</p>
        {TOOL_ORDER.map((tool) => (
          <div key={tool} className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor={`type-tool-${tool}`} className="text-sm">
                {t(`agentTypes.tool.${tool}`)}
              </label>
              <p className="text-xs text-muted-foreground">{t(`agentTypes.tool.${tool}Hint`)}</p>
            </div>
            <Switch
              id={`type-tool-${tool}`}
              checked={tools.includes(tool)}
              onCheckedChange={(on) => toggle(tool, on)}
            />
          </div>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 flex w-full items-center justify-between gap-2 text-sm font-medium">
          {t('agentTypes.skills')}
          {floorSkills.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={suggesting || (!title.trim() && !instructions.trim())}
              onClick={() => void suggestSkills()}
            >
              {suggesting ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
              {t('agentTypes.suggestSkills')}
            </Button>
          )}
        </legend>
        <p className="text-xs text-muted-foreground">
          {floorSkills.length > 0 ? t('agentTypes.skillsHint') : t('agentTypes.noSkills')}
        </p>
        {noneFits && <p className="text-xs text-muted-foreground">{t('agentTypes.noSkillFits')}</p>}
        {skills.length > 0 && (
          <ul aria-label={t('agentTypes.pickedSkills')} className="flex flex-wrap gap-1.5">
            {skills.map((id) => (
              <li key={id}>
                <Badge variant={known.has(id) ? 'secondary' : 'warning'} className="font-mono">
                  {id}
                  {!known.has(id) && (
                    <span className="font-sans">({t('agentTypes.notInLibrary')})</span>
                  )}
                  <button
                    type="button"
                    aria-label={t('agentTypes.dropSkill', { id })}
                    className="rounded-sm opacity-70 hover:opacity-100"
                    onClick={() => pickSkill(id, false)}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {floorSkills.length > SKILL_FILTER_FROM && (
          <Input
            type="search"
            aria-label={t('agentTypes.filterSkills')}
            placeholder={t('agentTypes.filterSkills')}
            value={skillFilter}
            onChange={(event) => {
              setSkillFilter(event.target.value);
              setSkillPage(0);
            }}
          />
        )}
        {shownSkills.map((skill) => (
          <div
            key={skill.id}
            className="flex items-center justify-between gap-3 text-sm"
            title={skill.description}
          >
            <label
              htmlFor={`type-skill-${skill.id}`}
              className="min-w-0 flex-1 truncate font-mono text-xs leading-5"
            >
              {skill.id}
            </label>
            <Switch
              id={`type-skill-${skill.id}`}
              checked={skills.includes(skill.id)}
              onCheckedChange={(on) => pickSkill(skill.id, on)}
            />
          </div>
        ))}
        {skillPages > 1 && (
          <nav
            aria-label={t('agentTypes.skillPages')}
            className="flex items-center justify-center gap-3 pt-1 text-xs"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentSkillPage === 0}
              onClick={() => setSkillPage(currentSkillPage - 1)}
            >
              {t('library.previous')}
            </Button>
            <span>{t('library.page', { page: currentSkillPage + 1, pages: skillPages })}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentSkillPage >= skillPages - 1}
              onClick={() => setSkillPage(currentSkillPage + 1)}
            >
              {t('library.next')}
            </Button>
          </nav>
        )}
      </fieldset>
    </FormDialog>
  );
}

/** The floor's tools first, then the task's own test browser. */
const TOOL_ORDER: readonly OfficeToolName[] = ['terminal', 'web', 'browser'];

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function parseEnv(text: string): Record<string, string> {
  return Object.fromEntries(
    lines(text).map((line) => {
      const separator = line.indexOf('=');
      return separator < 0
        ? [line, '']
        : [line.slice(0, separator).trim(), line.slice(separator + 1)];
    }),
  );
}

/** The variables' names, each with its value left empty: the office never sends a value, and an empty one keeps it. */
const envText = (names: readonly string[]) => names.map((name) => `${name}=`).join('\n');

function EnvironmentField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Field label={t('harnesses.env')} htmlFor="harness-env" hint={t('harnesses.envHint')}>
      <Textarea
        id="harness-env"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-24 font-mono text-xs"
        spellCheck={false}
        autoComplete="off"
        placeholder="ANTHROPIC_BASE_URL=http://localhost:1337"
      />
    </Field>
  );
}

/**
 * A built-in harness always starts the same way: its settings are the model each tier runs on and how it compacts; the
 * variables its agent starts with are set on its card, beside its sign-in.
 */
function BuiltInHarnessDialog({ harness }: { harness: HarnessView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [tierMap, setTierMap] = useState<TierMap>(harness.tierMap ?? {});
  const [compaction, setCompaction] = useState(() => compactionChoice(harness));

  const save = async () =>
    (await saveTierMap(run, harness, tierMap)) && (await saveCompaction(run, harness, compaction));

  return (
    <FormDialog
      title={t('harnesses.settingsTitle', { name: harness.name })}
      description={t('harnesses.settingsDescription')}
      submitLabel={t('dialogs.save')}
      onSubmit={save}
    >
      <div className="flex flex-col gap-1">
        <HarnessLaunchLine harness={harness} />
        <p className="text-xs text-muted-foreground">{t('harnesses.builtInLaunch')}</p>
      </div>
      <TierMapFields harness={harness} value={tierMap} onChange={setTierMap} />
      <HarnessCompactionField harness={harness} value={compaction} onChange={setCompaction} />
    </FormDialog>
  );
}

/** Sends how the harness compacts only when it changed. */
async function saveCompaction(
  run: OfficeStore['run'],
  harness: HarnessView,
  choice: CompactionChoice,
) {
  const compaction = compactionOf(choice);
  if (JSON.stringify(compaction) === JSON.stringify(compactionOf(compactionChoice(harness))))
    return true;
  const [, failure] = await run('harnesses.setCompaction', { harnessId: harness.id, compaction });
  return !failure;
}

/** Sends the tier map only when it changed. */
async function saveTierMap(run: OfficeStore['run'], harness: HarnessView, tierMap: TierMap) {
  const clean = Object.fromEntries(Object.entries(tierMap).filter(([, model]) => model?.trim()));
  if (JSON.stringify(clean) === JSON.stringify(harness.tierMap ?? {})) return true;
  const [, failure] = await run('harnesses.setTierMap', { harnessId: harness.id, tierMap: clean });
  return !failure;
}

export function HarnessDialog({ harnessId }: { harnessId?: string }) {
  const selectors = useInjection(OfficeSelectors);
  const existing = selectors.harnessById(useSnapshot(), harnessId);
  return existing?.builtIn ? (
    <BuiltInHarnessDialog harness={existing} />
  ) : (
    <CustomHarnessDialog existing={existing} />
  );
}

function CustomHarnessDialog({ existing }: { existing: HarnessView | undefined }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const launch = existing?.launch.kind === 'command' ? existing.launch : undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [command, setCommand] = useState(launch?.command ?? '');
  const [args, setArgs] = useState(launch?.args.join('\n') ?? '');
  const [env, setEnv] = useState(envText(existing?.envNames ?? []));
  const [modeMap, setModeMap] = useState<Partial<Record<RunMode, string>>>(existing?.modeMap ?? {});
  const [tierMap, setTierMap] = useState<TierMap>(existing?.tierMap ?? {});
  const [compaction, setCompaction] = useState<CompactionChoice>(() =>
    existing ? compactionChoice(existing) : { mode: 'auto', command: '' },
  );

  const save = async () => {
    const cleanModes = Object.fromEntries(
      Object.entries(modeMap).filter(([, value]) => value?.trim()),
    );
    const input = {
      name,
      description,
      command,
      args: lines(args),
      env: parseEnv(env),
      modeMap: cleanModes,
    };
    if (!existing) return !(await run('harnesses.create', input))[1];
    const [, failure] = await run('harnesses.update', { harnessId: existing.id, ...input });
    return (
      !failure &&
      (await saveTierMap(run, existing, tierMap)) &&
      (await saveCompaction(run, existing, compaction))
    );
  };

  const modes = existing?.probe?.modes ?? [];
  return (
    <FormDialog
      title={existing ? t('harnesses.edit') : t('harnesses.create')}
      submitLabel={existing ? t('dialogs.save') : t('dialogs.create')}
      canSubmit={name.trim().length > 0 && command.trim().length > 0}
      onSubmit={save}
      wide
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('harnesses.name')} htmlFor="harness-name">
          <Input
            id="harness-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </Field>
        <Field label={t('harnesses.command')} htmlFor="harness-command">
          <Input
            id="harness-command"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            className="font-mono text-xs"
            placeholder="npx"
          />
        </Field>
      </div>
      <Field label={t('harnesses.description')} htmlFor="harness-description">
        <Input
          id="harness-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('harnesses.args')} htmlFor="harness-args" hint={t('harnesses.argsHint')}>
          <Textarea
            id="harness-args"
            value={args}
            onChange={(event) => setArgs(event.target.value)}
            className="font-mono text-xs"
          />
        </Field>
        <EnvironmentField value={env} onChange={setEnv} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('harnesses.modeMap')}</legend>
        <p className="text-xs text-muted-foreground">{t('harnesses.modeMapHint')}</p>
        <datalist id="harness-modes">
          {modes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.name}
            </option>
          ))}
        </datalist>
        <div className="grid grid-cols-2 gap-3">
          {RUN_MODES.map((mode) => (
            <label key={mode} className="flex items-center gap-2 text-sm">
              <span className="w-28 shrink-0 text-muted-foreground">{t(`runMode.${mode}`)}</span>
              <Input
                list="harness-modes"
                aria-label={t(`runMode.${mode}`)}
                value={modeMap[mode] ?? ''}
                onChange={(event) => setModeMap({ ...modeMap, [mode]: event.target.value })}
                className="h-8 font-mono text-xs"
              />
            </label>
          ))}
        </div>
      </fieldset>
      {existing && <TierMapFields harness={existing} value={tierMap} onChange={setTierMap} />}
      {existing && (
        <HarnessCompactionField harness={existing} value={compaction} onChange={setCompaction} />
      )}
    </FormDialog>
  );
}

/** Copies an agent type to another floor's library, with the skills it uses that the floor lacks. */
export function CopyAgentTypeDialog({
  agentTypeId,
  fromFloorId,
}: {
  agentTypeId: string;
  fromFloorId: string;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const type = selectors.agentTypeById(snapshot, agentTypeId);
  const floors = snapshot.floors.filter((floor) => floor.id !== fromFloorId);
  const [floorId, setFloorId] = useState(floors[0]?.id ?? '');
  if (!type) return null;
  return (
    <FormDialog
      title={t('agentTypes.copyDialog.title', { type: type.title })}
      description={t('agentTypes.copyDialog.description')}
      submitLabel={t('agentTypes.copyDialog.confirm')}
      canSubmit={floorId !== ''}
      onSubmit={async () => {
        const [, failure] = await run('agentTypes.copy', { agentTypeId, floorId });
        return !failure;
      }}
    >
      <Field label={t('agentTypes.copyDialog.floor')} htmlFor="copy-floor">
        <NativeSelect
          id="copy-floor"
          value={floorId}
          onChange={(event) => setFloorId(event.target.value)}
        >
          {floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  );
}
