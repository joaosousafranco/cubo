import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { z } from 'zod';

import { COMMANDS, type CommandName, type CommandResult, isCommandName } from '#shared/contract/Commands';
import { pagesOf } from '../../domain/models/design/Design';
import type { AgentTypesService } from '../../domain/services/agent-types/AgentTypesService';
import type { AppsService } from '../../domain/services/apps/AppsService';
import type { FloorBrowsers } from '../../domain/services/browsers/FloorBrowsers';
import type { TaskBrowserWatches } from '../../domain/services/browsers/TaskBrowserWatches';
import type { FloorChats } from '../../domain/services/chats/FloorChats';
import type { ConnectorsService } from '../../domain/services/connectors/ConnectorsService';
import type { DeckExports } from '../../domain/services/designs/DeckExports';
import type { DesignStudio } from '../../domain/services/designs/DesignStudio';
import type { FilesService } from '../../domain/services/files/FilesService';
import type { FloorsService } from '../../domain/services/floors/FloorsService';
import type { HarnessesService } from '../../domain/services/harnesses/HarnessesService';
import type { FloorInterview } from '../../domain/services/interview/FloorInterview';
import type { FloorLead } from '../../domain/services/lead/FloorLead';
import type { FloorLibraryService } from '../../domain/services/library/FloorLibraryService';
import type { FolderSkills } from '../../domain/services/library/FolderSkills';
import type { SkillAdvisor } from '../../domain/services/library/SkillAdvisor';
import type { SkillLibrary } from '../../domain/services/library/SkillLibrary';
import type { SkillSources } from '../../domain/services/library/SkillSources';
import type { TemporaryStaff } from '../../domain/services/library/TemporaryStaff';
import type { NotebookService } from '../../domain/services/notebook/NotebookService';
import type { PlaybookLibrary } from '../../domain/services/playbooks/PlaybookLibrary';
import type { PlaybookRunner } from '../../domain/services/playbooks/PlaybookRunner';
import type { Automations } from '../../domain/services/repeats/Automations';
import type { TaskRepeats } from '../../domain/services/repeats/TaskRepeats';
import type { ReviewDesk } from '../../domain/services/review/ReviewDesk';
import type { RulesService } from '../../domain/services/rules/RulesService';
import type { SettingsService } from '../../domain/services/settings/SettingsService';
import type { SpeechService } from '../../domain/services/speech/SpeechService';
import type { StaffService } from '../../domain/services/staff/StaffService';
import type { TaskRewind } from '../../domain/services/tasks/TaskRewind';
import type { TasksService } from '../../domain/services/tasks/TasksService';
import type { FloorTerminals } from '../../domain/services/terminals/FloorTerminals';
import type { VisitorsService } from '../../domain/services/visitors/VisitorsService';
import type { Workshops } from '../../domain/services/workshops/Workshops';
import type { NoticeBoard } from '../notices/NoticeBoard';
import { failureView } from './FailureView';
import { staffingCheckView, taskStartView } from './TaskViews';

export type OfficeServices = {
  readonly floors: FloorsService;
  readonly staff: StaffService;
  readonly agentTypes: AgentTypesService;
  readonly harnesses: HarnessesService;
  readonly settings: SettingsService;
  readonly tasks: TasksService;
  readonly files: Pick<FilesService, 'open' | 'create' | 'write' | 'move' | 'remove'>;
  readonly terminals: Pick<FloorTerminals, 'start' | 'input' | 'resize' | 'close' | 'closeFloor'>;
  readonly browsers: Pick<
    FloorBrowsers,
    'start' | 'navigate' | 'back' | 'forward' | 'reload' | 'close' | 'input' | 'watch' | 'unwatch' | 'closeFloor'
  >;
  readonly testBrowserWatches: Pick<TaskBrowserWatches, 'watch' | 'unwatch'>;
  readonly chats: Pick<FloorChats, 'start' | 'send' | 'stop' | 'delete' | 'closeFloor'>;
  readonly workshops: Pick<Workshops, 'start' | 'send' | 'stop' | 'save' | 'answer' | 'close'>;
  readonly rules: Pick<RulesService, 'add' | 'update' | 'accept' | 'remove' | 'closeFloor'>;
  readonly repeats: Pick<TaskRepeats, 'pause' | 'stop' | 'runNow' | 'edit'>;
  readonly automations: Pick<Automations, 'create'>;
  readonly skills: Pick<SkillLibrary, 'add' | 'update' | 'remove' | 'file'>;
  readonly floorLibrary: Pick<FloorLibraryService, 'removeType' | 'removeSkill' | 'copyType' | 'copySkill'>;
  readonly playbooks: Pick<PlaybookLibrary, 'add' | 'update' | 'remove'>;
  readonly notebook: Pick<NotebookService, 'add' | 'update' | 'keep' | 'drop' | 'exportBrief'>;
  readonly playbookRuns: Pick<PlaybookRunner, 'moveOn' | 'sendBack'>;
  readonly skillAdvisor: Pick<SkillAdvisor, 'suggest'>;
  readonly folderSkills: Pick<FolderSkills, 'list' | 'agentTypes'>;
  readonly skillSources: Pick<SkillSources, 'add' | 'remove' | 'browse' | 'install' | 'update' | 'sync' | 'syncAll'>;
  readonly temporaryStaff: Pick<TemporaryStaff, 'typeFor' | 'sweep'>;
  readonly runner: { pump(): void };
  readonly notices: Pick<NoticeBoard, 'markRead' | 'markAllRead' | 'clearRead'>;
  readonly review: Pick<ReviewDesk, 'ship' | 'keep' | 'drop' | 'follow' | 'keepAttempt'>;
  readonly rewind: Pick<TaskRewind, 'preview' | 'rewind'>;
  readonly lead: Pick<FloorLead, 'seat' | 'hire'>;
  readonly interview: Pick<FloorInterview, 'read' | 'propose' | 'setUp' | 'skip'>;
  readonly connectors: Pick<ConnectorsService, 'add' | 'update' | 'signIn' | 'refresh' | 'remove'>;
  readonly apps: Pick<
    AppsService,
    | 'create'
    | 'inspect'
    | 'install'
    | 'reinstall'
    | 'grant'
    | 'remove'
    | 'setGlobal'
    | 'setOnWall'
    | 'copy'
    | 'run'
    | 'ask'
    | 'page'
    | 'state'
  >;
  readonly designs: Pick<DesignStudio, 'get' | 'vote' | 'feedback' | 'remove'>;
  readonly deckExports: Pick<DeckExports, 'export'>;
  readonly visitors: Pick<VisitorsService, 'look' | 'moveIn'>;
  readonly speech: Pick<SpeechService, 'prepare' | 'transcribe'>;
};

type Outcome = Result<unknown, Failure> | Promise<Result<unknown, Failure>>;

type Route = (body: unknown) => Promise<CommandResult>;

type Routes = { readonly [N in CommandName]: Route };

export class CommandRouter {
  private readonly routes: Routes;

  constructor(services: OfficeServices) {
    this.routes = routesFor(services);
  }

  async execute(name: string, body: unknown): Promise<CommandResult> {
    if (!isCommandName(name)) {
      return { ok: false, failure: { name: 'UnknownCommandFailure', message: `There is no command called ${name}.` } };
    }
    return this.routes[name](body);
  }
}

function route<S extends z.ZodType>(schema: S, handle: (input: z.output<S>) => Outcome): Route {
  return async (body) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
        .join('; ');
      return { ok: false, failure: { name: 'InvalidCommandFailure', message } };
    }
    const [value, failure] = await handle(parsed.data);
    return failure ? { ok: false, failure: failureView(failure) } : { ok: true, value: value ?? null };
  };
}

/** The command did it; what it changed reaches the client with the next snapshot. */
function settled(result: Result<unknown, Failure>): Result<void, Failure> {
  const [, failure] = result;
  return failure ? Fail(failure) : Ok(undefined);
}

function routesFor({
  floors,
  staff,
  agentTypes,
  harnesses,
  settings,
  tasks,
  files,
  terminals,
  browsers,
  testBrowserWatches,
  chats,
  workshops,
  rules,
  repeats,
  automations,
  skills,
  floorLibrary,
  skillAdvisor,
  folderSkills,
  skillSources,
  temporaryStaff,
  runner,
  notices,
  review,
  rewind,
  lead,
  interview,
  connectors,
  playbooks,
  notebook,
  playbookRuns,
  apps,
  designs,
  deckExports,
  visitors,
  speech,
}: OfficeServices): Routes {
  /** A task the review ended closes: temporary people it no longer needs go. */
  const swept = async <T, F extends Failure>(result: Promise<Result<T, F>>): Promise<Result<T, F>> => {
    const ended = await result;
    await temporaryStaff.sweep();
    return ended;
  };
  return {
    'floors.open': route(COMMANDS['floors.open'], ({ path, name }) => floors.open(path, name)),
    'floors.rename': route(COMMANDS['floors.rename'], ({ floorId, name }) => floors.rename(floorId, name)),
    'floors.move': route(COMMANDS['floors.move'], ({ floorId, to }) => floors.move(floorId, to)),
    'floors.close': route(COMMANDS['floors.close'], ({ floorId, deleteFolder }) =>
      floors.close(floorId, deleteFolder ?? false, async () => {
        terminals.closeFloor(floorId);
        await browsers.closeFloor(floorId);
        await chats.closeFloor(floorId);
        rules.closeFloor(floorId);
      }),
    ),
    'departments.add': route(COMMANDS['departments.add'], ({ floorId, ...input }) =>
      floors.addDepartment(floorId, input),
    ),
    'departments.update': route(COMMANDS['departments.update'], ({ floorId, departmentId, ...changes }) =>
      floors.updateDepartment(floorId, departmentId, changes),
    ),
    'departments.remove': route(COMMANDS['departments.remove'], ({ floorId, departmentId, moveTo }) =>
      floors.removeDepartment(floorId, departmentId, moveTo),
    ),
    'floors.setStaffing': route(COMMANDS['floors.setStaffing'], ({ floorId, ...changes }) =>
      floors.setStaffing(floorId, changes),
    ),
    'floors.setAutonomy': route(COMMANDS['floors.setAutonomy'], ({ floorId, ...changes }) =>
      floors.setAutonomy(floorId, changes),
    ),
    'floors.setTypeDial': route(COMMANDS['floors.setTypeDial'], ({ floorId, agentTypeId, preset }) =>
      floors.setTypeDial(floorId, agentTypeId, preset),
    ),
    'floors.setLead': route(COMMANDS['floors.setLead'], ({ floorId, staffId }) => lead.seat(floorId, staffId)),
    'floors.hireLead': route(COMMANDS['floors.hireLead'], ({ floorId, agentTypeId }) =>
      lead.hire(floorId, agentTypeId),
    ),
    'floors.interview': route(COMMANDS['floors.interview'], ({ floorId }) => interview.read(floorId)),
    'floors.proposeTeam': route(COMMANDS['floors.proposeTeam'], ({ floorId, found, answers }) =>
      interview.propose(floorId, found, answers),
    ),
    'floors.setUp': route(COMMANDS['floors.setUp'], async ({ floorId, team, found }) => {
      const result = await interview.setUp(floorId, team, found);
      runner.pump();
      return result;
    }),
    'floors.skipInterview': route(COMMANDS['floors.skipInterview'], ({ floorId, found }) =>
      interview.skip(floorId, found),
    ),
    'staff.hire': route(COMMANDS['staff.hire'], (input) => staff.hire(input)),
    'staff.update': route(COMMANDS['staff.update'], ({ staffId, ...changes }) => staff.update(staffId, changes)),
    'staff.fire': route(COMMANDS['staff.fire'], ({ staffId }) => staff.fire(staffId)),
    'staff.fireLounge': route(COMMANDS['staff.fireLounge'], ({ floorId, staffIds }) =>
      staff.fireLounge(floorId, staffIds),
    ),
    'agentTypes.create': route(COMMANDS['agentTypes.create'], ({ floorId, ...input }) =>
      agentTypes.create(input, floorId),
    ),
    'agentTypes.update': route(COMMANDS['agentTypes.update'], ({ agentTypeId, ...input }) =>
      agentTypes.update(agentTypeId, input),
    ),
    'agentTypes.setModel': route(COMMANDS['agentTypes.setModel'], ({ agentTypeId, model }) =>
      agentTypes.setModel(agentTypeId, model),
    ),
    'agentTypes.remove': route(COMMANDS['agentTypes.remove'], ({ agentTypeId, floorId }) =>
      floorId ? floorLibrary.removeType(agentTypeId, floorId) : agentTypes.remove(agentTypeId),
    ),
    'agentTypes.saveManifest': route(COMMANDS['agentTypes.saveManifest'], async ({ text, agentTypeId, floorId }) => {
      const [saved, failure] = await agentTypes.saveManifest(text, agentTypeId, floorId);
      return failure ? Fail(failure) : Ok({ id: saved.id });
    }),
    'agentTypes.copy': route(COMMANDS['agentTypes.copy'], async ({ agentTypeId, floorId }) => {
      const [copy, failure] = await floorLibrary.copyType(agentTypeId, floorId);
      return failure ? Fail(failure) : Ok({ id: copy.id });
    }),
    'harnesses.create': route(COMMANDS['harnesses.create'], (input) => harnesses.create(input)),
    'harnesses.update': route(COMMANDS['harnesses.update'], ({ harnessId, ...input }) =>
      harnesses.update(harnessId, input),
    ),
    'harnesses.setEnvironment': route(COMMANDS['harnesses.setEnvironment'], ({ harnessId, env }) =>
      harnesses.setEnvironment(harnessId, env),
    ),
    'harnesses.setTierMap': route(COMMANDS['harnesses.setTierMap'], ({ harnessId, tierMap }) =>
      harnesses.setTierMap(harnessId, tierMap),
    ),
    'harnesses.setCompaction': route(COMMANDS['harnesses.setCompaction'], ({ harnessId, compaction }) =>
      harnesses.setCompaction(harnessId, compaction),
    ),
    'harnesses.remove': route(COMMANDS['harnesses.remove'], ({ harnessId }) => harnesses.remove(harnessId)),
    'harnesses.probe': route(COMMANDS['harnesses.probe'], ({ harnessId }) => harnesses.probe(harnessId)),
    'harnesses.authenticate': route(COMMANDS['harnesses.authenticate'], ({ harnessId, methodId }) =>
      harnesses.authenticate(harnessId, methodId),
    ),
    'harnesses.signIns': route(COMMANDS['harnesses.signIns'], () => harnesses.signIns()),
    'harnesses.signOut': route(COMMANDS['harnesses.signOut'], async ({ harnessId }) => {
      if (!harnessId) return harnesses.signOutEverywhere();
      const [, failure] = await harnesses.signOut(harnessId);
      return failure ? Fail(failure) : Ok({ signedOut: [harnessId], failed: [] });
    }),
    'preferences.set': route(COMMANDS['preferences.set'], ({ key, value }) => settings.keepPreference(key, value)),
    'settings.update': route(COMMANDS['settings.update'], async (changes) => {
      const result = await settings.update(changes);
      if (!result[1]) runner.pump();
      return result;
    }),
    'tasks.create': route(COMMANDS['tasks.create'], async (input) => {
      if (input.target.kind !== 'skills') {
        const [start, failure] = await tasks.create({ ...input, target: input.target });
        return failure ? Fail(failure) : Ok(taskStartView(start));
      }
      // Skills only: a type written for this task, which leaves with it.
      const [type, typeFailure] = await temporaryStaff.typeFor(input.target.skillIds);
      if (typeFailure) return Fail(typeFailure);
      const [start, failure] = await tasks.create({ ...input, target: { kind: 'agentType', agentTypeId: type.id } });
      if (!failure) return Ok(taskStartView(start));
      await temporaryStaff.sweep();
      return Fail(failure);
    }),
    'tasks.check': route(COMMANDS['tasks.check'], async ({ floorId, target, hireName }) => {
      const [result, failure] = await tasks.check(floorId, target, hireName);
      return failure ? Fail(failure) : Ok(staffingCheckView(result));
    }),
    'tasks.cancelStart': route(COMMANDS['tasks.cancelStart'], ({ startId }) => Ok(tasks.cancelStart(startId))),
    'tasks.send': route(COMMANDS['tasks.send'], ({ taskId, text, attachments }) =>
      tasks.byYou(taskId, () => tasks.send(taskId, text, attachments)),
    ),
    'tasks.answer': route(COMMANDS['tasks.answer'], ({ taskId, optionId, note }) =>
      tasks.byYou(taskId, async () => tasks.answer(taskId, optionId, note)),
    ),
    'tasks.stop': route(COMMANDS['tasks.stop'], ({ taskId }) => tasks.stop(taskId)),
    'skills.add': route(COMMANDS['skills.add'], ({ text, floorId }) => {
      const [skill, failure] = skills.add(text, floorId);
      return failure ? Fail(failure) : Ok({ id: skill.id });
    }),
    'skills.update': route(COMMANDS['skills.update'], ({ skillId, text }) => settled(skills.update(skillId, text))),
    'skills.remove': route(COMMANDS['skills.remove'], ({ skillId, floorId }) =>
      floorId ? floorLibrary.removeSkill(skillId, floorId) : skills.remove(skillId),
    ),
    'skills.copy': route(COMMANDS['skills.copy'], ({ skillId, floorId }) => floorLibrary.copySkill(skillId, floorId)),
    'skills.file': route(COMMANDS['skills.file'], ({ skillId, path }) => {
      const [text, failure] = skills.file(skillId, path);
      return failure ? Fail(failure) : Ok({ text });
    }),
    'playbooks.add': route(COMMANDS['playbooks.add'], async ({ text }) => {
      const [playbook, failure] = await playbooks.add(text);
      return failure ? Fail(failure) : Ok({ id: playbook.id });
    }),
    'playbooks.update': route(COMMANDS['playbooks.update'], async ({ playbookId, text }) =>
      settled(await playbooks.update(playbookId, text)),
    ),
    'playbooks.remove': route(COMMANDS['playbooks.remove'], ({ playbookId }) => playbooks.remove(playbookId)),
    'notebook.add': route(COMMANDS['notebook.add'], async ({ floorId, ...entry }) =>
      settled(await notebook.add(floorId, entry)),
    ),
    'notebook.update': route(COMMANDS['notebook.update'], async ({ entryId, ...entry }) =>
      settled(await notebook.update(entryId, entry)),
    ),
    'notebook.keep': route(COMMANDS['notebook.keep'], async ({ entryId }) => settled(await notebook.keep(entryId))),
    'notebook.drop': route(COMMANDS['notebook.drop'], ({ entryId }) => notebook.drop(entryId)),
    'notebook.export': route(COMMANDS['notebook.export'], async ({ floorId }) => {
      const [brief, empty] = notebook.exportBrief(floorId);
      if (empty) return Fail(empty);
      const [start, failure] = await tasks.create({
        floorId,
        prompt: brief,
        target: { kind: 'auto' },
        maySplit: false,
      });
      return failure ? Fail(failure) : Ok({ taskId: start.task.id });
    }),
    'apps.create': route(COMMANDS['apps.create'], ({ floorId, request, global }) =>
      apps.create(floorId, request, global),
    ),
    'apps.inspect': route(COMMANDS['apps.inspect'], async ({ folder }) => {
      const [read, failure] = await apps.inspect(folder);
      if (failure) return Fail(failure);
      const { pageHtml: _page, ...preview } = read;
      return Ok(preview);
    }),
    'apps.install': route(COMMANDS['apps.install'], async ({ floorId, folder, grants, global }) => {
      const [app, failure] = await apps.install(floorId, folder, grants, global);
      return failure ? Fail(failure) : Ok({ id: app.id });
    }),
    'apps.reinstall': route(COMMANDS['apps.reinstall'], async ({ appId }) => settled(await apps.reinstall(appId))),
    'apps.grant': route(COMMANDS['apps.grant'], async ({ appId, grants }) => settled(await apps.grant(appId, grants))),
    'apps.remove': route(COMMANDS['apps.remove'], ({ appId }) => apps.remove(appId)),
    'apps.setGlobal': route(COMMANDS['apps.setGlobal'], async ({ appId, global }) =>
      settled(await apps.setGlobal(appId, global)),
    ),
    'apps.setOnWall': route(COMMANDS['apps.setOnWall'], async ({ appId, floorId, onWall }) =>
      settled(await apps.setOnWall(appId, floorId, onWall)),
    ),
    'apps.copy': route(COMMANDS['apps.copy'], async ({ appId, floorId }) => {
      const [app, failure] = await apps.copy(appId, floorId);
      return failure ? Fail(failure) : Ok({ id: app.id });
    }),
    'apps.run': route(COMMANDS['apps.run'], ({ appId, command, floorId }) => apps.run(appId, command, 'you', floorId)),
    'apps.ask': route(COMMANDS['apps.ask'], ({ appId, request, floorId }) => apps.ask(appId, request, floorId)),
    'apps.page': route(COMMANDS['apps.page'], ({ appId }) => apps.page(appId)),
    'apps.state': route(COMMANDS['apps.state'], ({ appId, floorId }) => apps.state(appId, floorId)),
    'designs.pages': route(COMMANDS['designs.pages'], async ({ designId }) => {
      const [design, failure] = designs.get(designId);
      return failure ? Fail(failure) : Ok(pagesOf(design));
    }),
    'designs.vote': route(COMMANDS['designs.vote'], ({ designId, optionId, note }) =>
      designs.vote(designId, optionId, note),
    ),
    'designs.feedback': route(COMMANDS['designs.feedback'], ({ designId, text, ...place }) =>
      designs.feedback(designId, text, place),
    ),
    'designs.remove': route(COMMANDS['designs.remove'], ({ designId }) => designs.remove(designId)),
    'designs.export': route(COMMANDS['designs.export'], ({ designId, format, language }) =>
      deckExports.export(designId, format, language ?? 'en'),
    ),
    'visitors.look': route(COMMANDS['visitors.look'], ({ floorId, again }) => visitors.look(floorId, again)),
    'speech.prepare': route(COMMANDS['speech.prepare'], () => speech.prepare()),
    'speech.transcribe': route(COMMANDS['speech.transcribe'], ({ audio, language }) =>
      speech.transcribe(audio, language),
    ),
    'visitors.moveIn': route(COMMANDS['visitors.moveIn'], ({ floorId, sessionId, agentTypeId }) =>
      visitors.moveIn(floorId, sessionId, agentTypeId),
    ),
    'agentTypes.folder': route(COMMANDS['agentTypes.folder'], async ({ floorId }) => {
      const [agentTypes, failure] = await folderSkills.agentTypes(floorId);
      return failure ? Fail(failure) : Ok({ agentTypes });
    }),
    'skills.folder': route(COMMANDS['skills.folder'], async ({ floorId }) => {
      const [skills, failure] = await folderSkills.list(floorId);
      return failure ? Fail(failure) : Ok({ skills });
    }),
    'skillSources.add': route(COMMANDS['skillSources.add'], async ({ kind, url, ...options }) => {
      const [source, failure] = await skillSources.add(kind, url, options);
      return failure ? Fail(failure) : Ok({ id: source.id });
    }),
    'skillSources.remove': route(COMMANDS['skillSources.remove'], ({ sourceId }) => skillSources.remove(sourceId)),
    'skillSources.update': route(COMMANDS['skillSources.update'], async ({ sourceId, ...changes }) => {
      const [, failure] = await skillSources.update(sourceId, changes);
      return failure ? Fail(failure) : Ok(undefined);
    }),
    'skillSources.sync': route(COMMANDS['skillSources.sync'], async ({ sourceId }) =>
      sourceId ? skillSources.sync(sourceId) : Ok({ synced: (await skillSources.syncAll()).length }),
    ),
    'skillSources.browse': route(COMMANDS['skillSources.browse'], async ({ sourceId }) => {
      const [skills, failure] = await skillSources.browse(sourceId);
      return failure ? Fail(failure) : Ok({ skills });
    }),
    'skillSources.install': route(COMMANDS['skillSources.install'], ({ sourceId, ref }) =>
      skillSources.install(sourceId, ref),
    ),
    'skills.suggest': route(COMMANDS['skills.suggest'], async (type) => {
      const [skillIds, failure] = await skillAdvisor.suggest(type);
      return failure ? Fail(failure) : Ok({ skillIds });
    }),
    'tasks.repeatPause': route(COMMANDS['tasks.repeatPause'], ({ taskId, paused }) =>
      settled(repeats.pause(taskId, paused)),
    ),
    'tasks.repeatStop': route(COMMANDS['tasks.repeatStop'], ({ taskId }) => settled(repeats.stop(taskId))),
    'tasks.repeatRunNow': route(COMMANDS['tasks.repeatRunNow'], ({ taskId }) => repeats.runNow(taskId)),
    'automations.create': route(COMMANDS['automations.create'], async ({ floorId, target, runMode, ...repeat }) => {
      const [task, failure] = await automations.create({ floorId, target, ...(runMode ? { runMode } : {}), repeat });
      return failure ? Fail(failure) : Ok({ taskId: task.id });
    }),
    'automations.update': route(COMMANDS['automations.update'], ({ taskId, ...repeat }) =>
      settled(repeats.edit(taskId, repeat)),
    ),
    'tasks.interrupt': route(COMMANDS['tasks.interrupt'], ({ taskId }) =>
      tasks.byYou(taskId, () => tasks.interrupt(taskId)),
    ),
    'tasks.steer': route(COMMANDS['tasks.steer'], ({ taskId, text, attachments }) =>
      tasks.byYou(taskId, () => tasks.steer(taskId, text, attachments)),
    ),
    'tasks.restart': route(COMMANDS['tasks.restart'], ({ taskId }) => tasks.restart(taskId)),
    'tasks.prioritise': route(COMMANDS['tasks.prioritise'], ({ taskId }) => tasks.prioritise(taskId)),
    'tasks.ship': route(COMMANDS['tasks.ship'], ({ taskId, way, picks }) => swept(review.ship(taskId, way, picks))),
    'tasks.keep': route(COMMANDS['tasks.keep'], ({ taskId }) => swept(review.keep(taskId))),
    'tasks.playbookMoveOn': route(COMMANDS['tasks.playbookMoveOn'], ({ taskId }) =>
      tasks.byYou(taskId, () => playbookRuns.moveOn(taskId)),
    ),
    'tasks.playbookSendBack': route(COMMANDS['tasks.playbookSendBack'], ({ taskId }) =>
      tasks.byYou(taskId, () => playbookRuns.sendBack(taskId), true),
    ),
    'tasks.drop': route(COMMANDS['tasks.drop'], ({ taskId }) => swept(review.drop(taskId))),
    'tasks.keepAttempt': route(COMMANDS['tasks.keepAttempt'], ({ taskId }) => swept(review.keepAttempt(taskId))),
    'tasks.rewindPreview': route(COMMANDS['tasks.rewindPreview'], ({ taskId, entryId }) =>
      rewind.preview(taskId, entryId),
    ),
    'tasks.rewind': route(COMMANDS['tasks.rewind'], ({ taskId, entryId }) =>
      tasks.byYou(taskId, () => rewind.rewind(taskId, entryId)),
    ),
    'reviews.follow': route(COMMANDS['reviews.follow'], async () => Ok(await review.follow())),
    'tasks.close': route(COMMANDS['tasks.close'], async ({ taskId }) => {
      const closed = await tasks.close(taskId);
      await temporaryStaff.sweep();
      return closed;
    }),
    'tasks.setRunMode': route(COMMANDS['tasks.setRunMode'], ({ taskId, runMode }) => tasks.setRunMode(taskId, runMode)),
    'tasks.setFinishOnItsOwn': route(COMMANDS['tasks.setFinishOnItsOwn'], async ({ taskId, on }) =>
      tasks.setFinishOnItsOwn(taskId, on),
    ),
    'tasks.setModel': route(COMMANDS['tasks.setModel'], ({ taskId, modelId }) => tasks.setModel(taskId, modelId)),
    'tasks.setEffort': route(COMMANDS['tasks.setEffort'], ({ taskId, effortId }) => tasks.setEffort(taskId, effortId)),
    'files.open': route(COMMANDS['files.open'], ({ floorId, workspaceId, path }) =>
      files.open(floorId, workspaceId, path),
    ),
    'files.create': route(COMMANDS['files.create'], ({ floorId, workspaceId, path, kind }) =>
      files.create(floorId, workspaceId, path, kind),
    ),
    'files.write': route(COMMANDS['files.write'], ({ floorId, workspaceId, path, text }) =>
      files.write(floorId, workspaceId, path, text),
    ),
    'files.rename': route(COMMANDS['files.rename'], ({ floorId, workspaceId, path, to }) =>
      files.move(floorId, workspaceId, path, to),
    ),
    'files.remove': route(COMMANDS['files.remove'], ({ floorId, workspaceId, path }) =>
      files.remove(floorId, workspaceId, path),
    ),
    'terminals.open': route(COMMANDS['terminals.open'], ({ floorId, cols, rows }) =>
      terminals.start(floorId, { kind: 'you' }, { cols, rows }),
    ),
    'terminals.write': route(COMMANDS['terminals.write'], ({ tabId, data }) => terminals.input(tabId, data)),
    'terminals.resize': route(COMMANDS['terminals.resize'], ({ tabId, cols, rows }) =>
      terminals.resize(tabId, cols, rows),
    ),
    'terminals.close': route(COMMANDS['terminals.close'], ({ tabId }) => terminals.close(tabId)),
    'browser.open': route(COMMANDS['browser.open'], ({ floorId, url }) =>
      browsers.start(floorId, { kind: 'you' }, url),
    ),
    'browser.navigate': route(COMMANDS['browser.navigate'], ({ tabId, url }) => browsers.navigate(tabId, url)),
    'browser.back': route(COMMANDS['browser.back'], ({ tabId }) => browsers.back(tabId)),
    'browser.forward': route(COMMANDS['browser.forward'], ({ tabId }) => browsers.forward(tabId)),
    'browser.reload': route(COMMANDS['browser.reload'], ({ tabId }) => browsers.reload(tabId)),
    'browser.close': route(COMMANDS['browser.close'], ({ tabId }) => browsers.close(tabId)),
    'browser.input': route(COMMANDS['browser.input'], ({ tabId, input }) => browsers.input(tabId, input)),
    'browser.watch': route(COMMANDS['browser.watch'], ({ tabId, width, height }) =>
      browsers.watch(tabId, width, height),
    ),
    'browser.unwatch': route(COMMANDS['browser.unwatch'], ({ tabId }) => browsers.unwatch(tabId)),
    'tasks.watchBrowser': route(COMMANDS['tasks.watchBrowser'], ({ taskId, width, height }) =>
      testBrowserWatches.watch(taskId, width, height),
    ),
    'tasks.unwatchBrowser': route(COMMANDS['tasks.unwatchBrowser'], ({ taskId }) => testBrowserWatches.unwatch(taskId)),
    'rules.add': route(COMMANDS['rules.add'], async (input) => {
      const [rule, failure] = await rules.add(input);
      return failure ? Fail(failure) : Ok({ id: rule.id });
    }),
    'rules.update': route(COMMANDS['rules.update'], ({ ruleId, ...changes }) => rules.update(ruleId, changes)),
    'rules.accept': route(COMMANDS['rules.accept'], ({ ruleId }) => rules.accept(ruleId)),
    'rules.remove': route(COMMANDS['rules.remove'], ({ ruleId }) => rules.remove(ruleId)),
    'connectors.add': route(COMMANDS['connectors.add'], async ({ secret, ...input }) => {
      const [connector, failure] = await connectors.add(input, secret);
      return failure ? Fail(failure) : Ok({ id: connector.id });
    }),
    'connectors.update': route(COMMANDS['connectors.update'], async ({ connectorId, agentTypeIds, ...changes }) =>
      settled(
        await connectors.update(
          connectorId,
          agentTypeIds === undefined ? changes : { ...changes, agentTypeIds: agentTypeIds ?? undefined },
        ),
      ),
    ),
    'connectors.signIn': route(COMMANDS['connectors.signIn'], async ({ connectorId, secret }) =>
      settled(await connectors.signIn(connectorId, secret)),
    ),
    'connectors.refresh': route(COMMANDS['connectors.refresh'], async ({ connectorId }) =>
      settled(await connectors.refresh(connectorId)),
    ),
    'connectors.remove': route(COMMANDS['connectors.remove'], ({ connectorId }) => connectors.remove(connectorId)),
    'chats.start': route(COMMANDS['chats.start'], async ({ floorId, text, staffId }) => {
      const [chat, failure] = await chats.start(floorId, text, staffId);
      return failure ? Fail(failure) : Ok({ id: chat.id });
    }),
    'workshops.start': route(COMMANDS['workshops.start'], async ({ kind, text, floorId, targetId }) => {
      const [workshop, failure] = await workshops.start(kind, text, {
        ...(floorId ? { floorId } : {}),
        ...(targetId ? { targetId } : {}),
      });
      return failure ? Fail(failure) : Ok({ id: workshop.id });
    }),
    'workshops.send': route(COMMANDS['workshops.send'], ({ workshopId, text }) => workshops.send(workshopId, text)),
    'workshops.stop': route(COMMANDS['workshops.stop'], ({ workshopId }) => workshops.stop(workshopId)),
    'workshops.answer': route(COMMANDS['workshops.answer'], async ({ workshopId, optionId }) =>
      workshops.answer(workshopId, optionId),
    ),
    'workshops.save': route(COMMANDS['workshops.save'], ({ workshopId }) => workshops.save(workshopId)),
    'workshops.close': route(COMMANDS['workshops.close'], ({ workshopId }) => workshops.close(workshopId)),
    'chats.send': route(COMMANDS['chats.send'], ({ chatId, text }) => chats.send(chatId, text)),
    'chats.stop': route(COMMANDS['chats.stop'], ({ chatId }) => chats.stop(chatId)),
    'chats.delete': route(COMMANDS['chats.delete'], ({ chatId }) => chats.delete(chatId)),
    'notices.markRead': route(COMMANDS['notices.markRead'], ({ ids }) => done(() => notices.markRead(ids))),
    'notices.markAllRead': route(COMMANDS['notices.markAllRead'], () => done(() => notices.markAllRead())),
    'notices.clearRead': route(COMMANDS['notices.clearRead'], () => done(() => notices.clearRead())),
  };
}

function done(act: () => void): Result<void, Failure> {
  act();
  return Ok(undefined);
}
