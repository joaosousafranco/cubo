import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { accessSystemOf } from '#shared/kernel/FolderAccess';
import type { LeadEntry } from '#shared/kernel/Lead';
import { ACPAgentRuntime } from '../../adapters/acp/ACPAgentRuntime';
import type { ToolShim } from '../../adapters/acp/ACPToolServers';
import { ChromeBrowserEngines } from '../../adapters/browser/ChromeBrowserEngines';
import { ChromeDeckRenderer } from '../../adapters/browser/ChromeDeckRenderer';
import { findChrome } from '../../adapters/browser/ChromeLocations';
import { ChromeTestBrowsers } from '../../adapters/browser/ChromeTestBrowsers';
import { ConnectorClientsByKind } from '../../adapters/connectors/ConnectorClientsByKind';
import { HttpApis } from '../../adapters/connectors/HttpApis';
import { McpConnections } from '../../adapters/connectors/McpConnections';
import { PptxSlideFile } from '../../adapters/export/PptxSlideFile';
import { ContentCheckpoints } from '../../adapters/files/ContentCheckpoints';
import { DiskWorkshopFolders } from '../../adapters/files/DiskWorkshopFolders';
import { FileAttachmentStore } from '../../adapters/files/FileAttachmentStore';
import { FolderCheckpoints } from '../../adapters/files/FolderCheckpoints';
import { NodeAppFolders } from '../../adapters/files/NodeAppFolders';
import { NodeFileStamps } from '../../adapters/files/NodeFileStamps';
import { NodeTaskCopies } from '../../adapters/files/NodeTaskCopies';
import { NodeWorkspaceFiles } from '../../adapters/files/NodeWorkspaceFiles';
import { GitBranches } from '../../adapters/git/GitBranches';
import { GitChangesReader } from '../../adapters/git/GitChangesReader';
import { GitCheckpoints } from '../../adapters/git/GitCheckpoints';
import { GitWorktrees } from '../../adapters/git/GitWorktrees';
import { InMemoryTranscripts } from '../../adapters/persistence/InMemoryTranscripts';
import { JsonFileRepository } from '../../adapters/persistence/JsonFileRepository';
import { JsonNameTurnStore } from '../../adapters/persistence/JsonNameTurnStore';
import { JsonNoticeStore } from '../../adapters/persistence/JsonNoticeStore';
import { JsonSettingsStore } from '../../adapters/persistence/JsonSettingsStore';
import { JsonTranscriptStore } from '../../adapters/persistence/JsonTranscriptStore';
import { JsonUsageStore } from '../../adapters/persistence/JsonUsageStore';
import { WebSkillSources } from '../../adapters/sources/WebSkillSources';
import { SystemFileOpener } from '../../adapters/system/BrowserLauncher';
import { NodeFolderInspector } from '../../adapters/system/NodeFolderInspector';
import { NodeFolderRemover } from '../../adapters/system/NodeFolderRemover';
import { NodeMachine } from '../../adapters/system/NodeMachine';
import { NodeScratchSpace } from '../../adapters/system/NodeScratchSpace';
import { RandomIds } from '../../adapters/system/RandomIds';
import { ShellCheckCommands } from '../../adapters/system/ShellCheckCommands';
import { SystemClock } from '../../adapters/system/SystemClock';
import { NodePseudoTerminals } from '../../adapters/terminal/NodePseudoTerminals';
import type { AgentType } from '../../domain/models/agent-type/AgentType';
import type { App } from '../../domain/models/app/App';
import type { Connector } from '../../domain/models/connector/Connector';
import type { Design } from '../../domain/models/design/Design';
import type { Floor } from '../../domain/models/floor/Floor';
import type { FloorChat } from '../../domain/models/floor/FloorChat';
import type { Harness } from '../../domain/models/harness/Harness';
import { BUILT_IN_SKILLS } from '../../domain/models/library/BuiltInSkills';
import type { MaterializedSet } from '../../domain/models/library/MaterializedSet';
import type { Skill } from '../../domain/models/library/Skill';
import type { SkillSource } from '../../domain/models/library/SkillSource';
import type { NotebookEntry } from '../../domain/models/notebook/NotebookEntry';
import { BUILT_IN_PLAYBOOKS } from '../../domain/models/playbook/BuiltInPlaybooks';
import type { Playbook } from '../../domain/models/playbook/Playbook';
import type { Rule } from '../../domain/models/rule/Rule';
import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { StaffMember } from '../../domain/models/staff/StaffMember';
import type { Task } from '../../domain/models/task/Task';
import type { AgentRuntime } from '../../domain/ports/AgentRuntime';
import type { Identified } from '../../domain/ports/Repository';
import { ActingLog, type ActingRecord } from '../../domain/services/acting/ActingLog';
import { AgentTypeNamer } from '../../domain/services/agent-types/AgentTypeNamer';
import { AgentTypesService } from '../../domain/services/agent-types/AgentTypesService';
import { AppsService } from '../../domain/services/apps/AppsService';
import { FloorBrowsers } from '../../domain/services/browsers/FloorBrowsers';
import { SidePaneTestBrowsers } from '../../domain/services/browsers/SidePaneTestBrowsers';
import { TaskBrowserWatches } from '../../domain/services/browsers/TaskBrowserWatches';
import { FloorChats } from '../../domain/services/chats/FloorChats';
import { CompactingRuntime } from '../../domain/services/compaction/CompactingRuntime';
import { type ConnectorSecret, ConnectorsService } from '../../domain/services/connectors/ConnectorsService';
import { DeckExports } from '../../domain/services/designs/DeckExports';
import { DesignStudio } from '../../domain/services/designs/DesignStudio';
import { FilesService } from '../../domain/services/files/FilesService';
import { FloorsService } from '../../domain/services/floors/FloorsService';
import { HarnessesService } from '../../domain/services/harnesses/HarnessesService';
import { FloorInterview } from '../../domain/services/interview/FloorInterview';
import { FloorDirector, WATCH_TICK_MS } from '../../domain/services/lead/FloorDirector';
import { FloorLead } from '../../domain/services/lead/FloorLead';
import { FloorLibraryService } from '../../domain/services/library/FloorLibraryService';
import { FolderSkills } from '../../domain/services/library/FolderSkills';
import { HarnessFolderSync } from '../../domain/services/library/HarnessFolderSync';
import { SkillAdvisor } from '../../domain/services/library/SkillAdvisor';
import { SkillLibrary } from '../../domain/services/library/SkillLibrary';
import { SkillSources } from '../../domain/services/library/SkillSources';
import { TemporaryStaff } from '../../domain/services/library/TemporaryStaff';
import { NotebookService } from '../../domain/services/notebook/NotebookService';
import { AgentTypeMoves } from '../../domain/services/office/AgentTypeMoves';
import { OfficeBootstrap } from '../../domain/services/office/OfficeBootstrap';
import { OfficeOracle } from '../../domain/services/oracle/OfficeOracle';
import { PlaybookLibrary } from '../../domain/services/playbooks/PlaybookLibrary';
import { PlaybookRunner } from '../../domain/services/playbooks/PlaybookRunner';
import { Automations } from '../../domain/services/repeats/Automations';
import { REPEAT_TICK_MS, TaskRepeats } from '../../domain/services/repeats/TaskRepeats';
import { FOLLOW_CHECK_MS, ReviewDesk } from '../../domain/services/review/ReviewDesk';
import { type LegacyRail, RulesService } from '../../domain/services/rules/RulesService';
import { SettingsService } from '../../domain/services/settings/SettingsService';
import { SpeechService } from '../../domain/services/speech/SpeechService';
import { HireNamer } from '../../domain/services/staff/HireNamer';
import { StaffService } from '../../domain/services/staff/StaffService';
import { PermissionDesk } from '../../domain/services/tasks/PermissionDesk';
import { TaskContextResolver } from '../../domain/services/tasks/TaskContextResolver';
import { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { TaskRewind } from '../../domain/services/tasks/TaskRewind';
import { TaskRunner } from '../../domain/services/tasks/TaskRunner';
import { TaskStaffing } from '../../domain/services/tasks/TaskStaffing';
import { TasksService } from '../../domain/services/tasks/TasksService';
import { TurnReader } from '../../domain/services/tasks/TurnReader';
import { TeamworkService } from '../../domain/services/teamwork/TeamworkService';
import { FloorTerminals } from '../../domain/services/terminals/FloorTerminals';
import { TaskTerminals } from '../../domain/services/terminals/TaskTerminals';
import { TranscriptBook } from '../../domain/services/transcripts/TranscriptBook';
import { SAMPLE_MS, SlotWatch } from '../../domain/services/usage/SlotWatch';
import { UsageLedger } from '../../domain/services/usage/UsageLedger';
import { officeSessions, VisitorsService } from '../../domain/services/visitors/VisitorsService';
import { Workshops } from '../../domain/services/workshops/Workshops';
import { Conversations } from '../Conversations';
import { CommandRouter } from '../commands/CommandRouter';
import { OfficeEventHub } from '../events/OfficeEventHub';
import { NoticeBoard } from '../notices/NoticeBoard';
import { OfficeQueries } from '../OfficeQueries';
import { officeWorkshopLibrary } from '../OfficeWorkshopLibrary';
import { appTools } from '../tools/AppTools';
import { colleagueTools } from '../tools/ColleagueTools';
import { connectorTools } from '../tools/ConnectorTools';
import { designTools } from '../tools/DesignTools';
import { leadTools } from '../tools/LeadTools';
import { notebookTools } from '../tools/NotebookTools';
import { reviewTools } from '../tools/ReviewTools';
import { ruleTools } from '../tools/RuleTools';
import { scheduleTools } from '../tools/ScheduleTools';
import { skillPrompts, skillTools } from '../tools/SkillTools';
import { TaskTerminalAccess } from '../tools/TaskTerminalAccess';
import { TaskToolbox } from '../tools/TaskToolbox';
import { terminalTools } from '../tools/TerminalTools';
import { testRunTools } from '../tools/TestRunTools';
import { ToolGrants } from '../tools/ToolGrants';
import { webTools } from '../tools/WebTools';
import { UsageQueries } from '../UsageQueries';
import { WhisperSpeechModel } from './WhisperSpeechModel';

export type OfficeOptions = {
  readonly dataDir: string;
  readonly runtime?: AgentRuntime;
  /** How agents that cannot reach an HTTP MCP server reach the office's tools. */
  readonly toolShim?: ToolShim;
};

export type Office = ReturnType<typeof createOffice>;

const RELEASE_CHECK_MS = 60 * 60 * 1000;

export function createOffice({
  dataDir,
  toolShim,
  runtime: agentRuntime = new ACPAgentRuntime(toolShim ? { toolShim } : {}),
}: OfficeOptions) {
  const floors = new JsonFileRepository<Floor>(join(dataDir, 'floors.json'));
  const staff = new JsonFileRepository<StaffMember>(join(dataDir, 'staff.json'));
  const agentTypes = new JsonFileRepository<AgentType>(join(dataDir, 'agent-types.json'));
  const harnesses = new JsonFileRepository<Harness>(join(dataDir, 'harnesses.json'));
  const taskRecords = new JsonFileRepository<Task>(join(dataDir, 'tasks.json'));
  const transcripts = new JsonTranscriptStore(join(dataDir, 'transcripts'));
  const clock = new SystemClock();
  const ids = new RandomIds();
  const names = new HireNamer(new JsonNameTurnStore(join(dataDir, 'hire-names.json')));

  const hub = new OfficeEventHub(() => queries.snapshot());
  const notices = new NoticeBoard(hub, new JsonNoticeStore(join(dataDir, 'notices.json')), ids, clock);
  const settings = new SettingsService(new JsonSettingsStore(join(dataDir, 'settings.json')), notices);
  // Every session, a task's, a chat's or a workshop's, compacts its context when it grows over the user's limits.
  const runtime = new CompactingRuntime(agentRuntime, settings, clock);
  const journal = new TaskJournal(taskRecords, transcripts, notices, clock, ids);
  const ruleRecords = new JsonFileRepository<Rule>(join(dataDir, 'rules.json'));
  const connectorRecords = new JsonFileRepository<Connector>(join(dataDir, 'connectors.json'));
  const playbookRecords = new JsonFileRepository<Playbook>(join(dataDir, 'playbooks.json'));
  const rules = new RulesService(ruleRecords, floors, notices, ids, clock);
  const acting = new ActingLog(new JsonFileRepository<ActingRecord>(join(dataDir, 'acting.json')), notices, ids, clock);
  const usage = new UsageLedger(new JsonUsageStore(join(dataDir, 'usage.json')), clock, notices);
  const permissions = new PermissionDesk(journal, clock, agentTypes, acting, rules);
  const connectors = new ConnectorsService(
    connectorRecords,
    new JsonFileRepository<ConnectorSecret>(join(dataDir, 'connector-secrets.json')),
    new ConnectorClientsByKind(new HttpApis(), new McpConnections()),
    permissions,
    journal,
    notices,
    ids,
    clock,
  );
  const playbookLibrary = new PlaybookLibrary(playbookRecords, agentTypes, notices, clock);
  const skills = new SkillLibrary(
    new JsonFileRepository<Skill>(join(dataDir, 'skills.json')),
    agentTypes,
    notices,
    clock,
  );
  const floorLibrary = new FloorLibraryService(floors, agentTypes, staff, skills, notices, ids);
  const skillSources = new SkillSources(
    new JsonFileRepository<SkillSource>(join(dataDir, 'skill-sources.json')),
    new WebSkillSources(),
    skills,
    notices,
    ids,
    clock,
    {
      titles: async () => (await agentTypes.list())[0]?.map((type) => type.title) ?? [],
      save: async (text) => {
        const [type, failure] = await agentTypesService.saveManifest(text);
        return failure ? Fail(failure) : Ok({ id: type.id });
      },
      mirror: (registry, manifests, floors) => agentTypesService.mirror(registry, manifests, floors),
      refloor: (registry, floors) => agentTypesService.refloor(registry, floors),
      forget: (registry) => agentTypesService.forget(registry),
    },
  );
  const contexts = new TaskContextResolver(floors, staff, agentTypes, harnesses, skills);
  const oracle = new OfficeOracle(runtime, harnesses, settings, new NodeScratchSpace(join(dataDir, 'scratch')));
  /** The ends of turns being read: the office waits for them before it stops. */
  const readings = new Set<Promise<void>>();
  const grants = new ToolGrants(() => randomBytes(32).toString('base64url'));
  const worktrees = new GitWorktrees();
  const attachments = new FileAttachmentStore(join(dataDir, 'attachments'));
  const browsers = new FloorBrowsers(floors, new ChromeBrowserEngines(), hub, ids, clock, (floorId) =>
    join(dataDir, 'browsers', floorId),
  );
  const floorAccess = new TaskTerminalAccess(journal, floors, staff, permissions, ids);
  // Every page an agent drives with Playwright also shows in the side pane, as a tab of its floor's browser.
  const testBrowsers = new SidePaneTestBrowsers(
    new ChromeTestBrowsers(join(dataDir, 'test-browsers')),
    browsers,
    (taskId) => floorAccess.seat(taskId),
  );
  const notebook = new NotebookService(
    new JsonFileRepository<NotebookEntry>(join(dataDir, 'notebook.json')),
    floors,
    journal,
    new NodeFileStamps(),
    ids,
    notices,
    clock,
  );
  // A floor without git keeps its checkpoints by content, and its tasks work in copies: neither needs the git program.
  const checkpoints = new FolderCheckpoints(
    new GitCheckpoints(join(dataDir, 'checkpoints')),
    new ContentCheckpoints(join(dataDir, 'snapshots')),
  );
  const copies = new NodeTaskCopies(join(dataDir, 'copies'));
  const terminals = new FloorTerminals(floors, new NodePseudoTerminals(), hub, ids, clock);
  const materialized = new JsonFileRepository<MaterializedSet>(join(dataDir, 'materialized.json'));
  const harnessFolders = new HarnessFolderSync(
    floors,
    agentTypes,
    skills,
    new NodeWorkspaceFiles(),
    materialized,
    settings,
  );
  const runner = new TaskRunner(
    journal,
    contexts,
    runtime,
    permissions,
    settings,
    clock,
    {
      staffWaiting: (task) => staffing.staffWaiting(task),
      turnEnded: async (task) => {
        await teamwork.turnEnded(task);
        await playbooks.turnEnded(task);
        await review.turnEnded(task);
        // Only once the reply was read: a task whose person asks the user something does not finish on its own.
        const reading = reader
          .read(task)
          .then(async () => {
            await review.finishOnItsOwn(task);
            await temporaryStaff.sweep();
          })
          .finally(() => readings.delete(reading));
        readings.add(reading);
      },
    },
    grants,
    worktrees,
    attachments,
    testBrowsers,
    rules,
    usage,
    notebook,
    checkpoints,
    new TaskTerminals(terminals),
    copies,
    harnessFolders,
  );
  const rewind = new TaskRewind(journal, runner, checkpoints, floors);
  const staffService = new StaffService(staff, floors, agentTypes, journal, runner, notices, ids, names, clock);
  const lead = new FloorLead(
    floors,
    staff,
    agentTypes,
    rules,
    new JsonFileRepository<LeadEntry>(join(dataDir, 'lead.json')),
    oracle,
    notices,
    ids,
    clock,
    staffService,
  );
  const staffing = new TaskStaffing(
    floors,
    staff,
    agentTypes,
    journal,
    settings,
    staffService,
    oracle,
    names,
    clock,
    notices,
  );
  const tasks = new TasksService(
    journal,
    runner,
    permissions,
    staffing,
    oracle,
    floors,
    agentTypes,
    ids,
    clock,
    attachments,
    notices,
    lead,
    playbookLibrary,
    settings,
  );
  const director = new FloorDirector(lead, floors, staff, journal, tasks, clock);
  const temporaryStaff = new TemporaryStaff(agentTypes, staff, journal, staffService, skills, settings, ids, notices);
  const checkCommands = new ShellCheckCommands();
  const apps = new AppsService(
    new JsonFileRepository<App>(join(dataDir, 'apps.json')),
    new NodeAppFolders(),
    floors,
    agentTypes,
    new ShellCheckCommands(Number.POSITIVE_INFINITY),
    tasks,
    notices,
    clock,
    ids,
    join(dataDir, 'apps'),
  );
  const designs = new DesignStudio(
    new JsonFileRepository<Design>(join(dataDir, 'designs.json')),
    journal,
    staff,
    tasks,
    hub,
    clock,
    ids,
  );
  const deckExports = new DeckExports(
    designs,
    new ChromeDeckRenderer(join(dataDir, 'deck-export'), {
      chromePath: () => findChrome(process.platform, process.env, existsSync),
    }),
    new PptxSlideFile(),
  );
  const repeats = new TaskRepeats(journal, tasks, checkCommands, floors, notices, clock, {
    stamps: new NodeFileStamps(),
    rules,
    apps,
  });
  const automations = new Automations(tasks, repeats);
  const review = new ReviewDesk(journal, rules, checkCommands, floors, new GitBranches(), tasks, clock, copies);
  const reader = new TurnReader(journal, oracle, clock, { desk: lead, messages: tasks });
  const playbooks = new PlaybookRunner(
    journal,
    rules,
    checkCommands,
    floors,
    agentTypes,
    tasks,
    runner,
    notices,
    clock,
    (task) => review.turnEnded(task),
  );
  const teamwork = new TeamworkService(
    journal,
    floors,
    staff,
    agentTypes,
    staffService,
    tasks,
    runner,
    settings,
    notices,
    ids,
    names,
    clock,
  );
  const floorsService = new FloorsService(
    floors,
    staff,
    journal,
    runner,
    new NodeFolderInspector(),
    worktrees,
    notices,
    ids,
    clock,
    { folders: new NodeFolderRemover(), home: homedir(), officeData: dataDir },
  );
  const agentTypesService = new AgentTypesService(
    agentTypes,
    harnesses,
    staff,
    notices,
    ids,
    new AgentTypeNamer(oracle),
  );
  const harnessesService = new HarnessesService(harnesses, agentTypes, runtime, notices, ids, clock, settings);
  const chats = new FloorChats(
    {
      chats: new JsonFileRepository<FloorChat>(join(dataDir, 'floor-chats.json')),
      floors,
      staff,
      agentTypes,
      harnesses,
      tasks: journal,
    },
    new TranscriptBook(new JsonTranscriptStore(join(dataDir, 'chat-transcripts')), hub, clock, ids),
    runtime,
    settings,
    hub,
    ids,
    clock,
    usage,
  );
  const workshops = new Workshops(
    new DiskWorkshopFolders(join(dataDir, 'workshops')),
    officeWorkshopLibrary({ agentTypes, agentTypesService, skills, rules }),
    harnesses,
    runtime,
    settings,
    new TranscriptBook(new InMemoryTranscripts(), hub, clock, ids),
    hub,
    ids,
    clock,
  );
  const visitors = new VisitorsService(
    floors,
    staff,
    agentTypes,
    harnesses,
    runtime,
    officeSessions(journal, chats),
    tasks,
    hub,
    clock,
    settings,
  );
  const slotWatch = new SlotWatch(journal, settings, new NodeMachine());
  const queries = new OfficeQueries(
    floorsService,
    staffService,
    agentTypesService,
    harnessesService,
    tasks,
    settings,
    notices,
    terminals,
    browsers,
    chats,
    rules,
    acting,
    skills,
    skillSources,
    usage,
    lead,
    connectors,
    playbookLibrary,
    notebook,
    apps,
    visitors,
    workshops,
    designs,
  );
  const files = new FilesService(
    floors,
    journal,
    new NodeWorkspaceFiles(),
    new GitChangesReader(),
    new SystemFileOpener(),
    copies,
  );
  const interview = new FloorInterview(
    floors,
    new NodeWorkspaceFiles(),
    agentTypes,
    oracle,
    { floors: floorsService, staff: staffService, tasks, repeats, notebook, playbooks: playbookLibrary, settings },
    notices,
    clock,
    accessSystemOf(process.platform),
  );
  const router = new CommandRouter({
    floors: floorsService,
    staff: staffService,
    agentTypes: agentTypesService,
    harnesses: harnessesService,
    settings,
    tasks,
    files,
    terminals,
    browsers,
    testBrowserWatches: new TaskBrowserWatches(testBrowsers, hub),
    chats,
    workshops,
    rules,
    repeats,
    automations,
    skills,
    floorLibrary,
    skillAdvisor: new SkillAdvisor(oracle, skills),
    folderSkills: new FolderSkills(floors, new NodeWorkspaceFiles(), materialized),
    skillSources,
    temporaryStaff,
    runner,
    notices,
    review,
    rewind,
    lead,
    interview,
    playbooks: playbookLibrary,
    notebook,
    playbookRuns: playbooks,
    connectors,
    apps,
    designs,
    deckExports,
    visitors,
    speech: new SpeechService(new WhisperSpeechModel(dataDir)),
  });

  let releaseTimer: ReturnType<typeof setInterval> | undefined;
  let watchTimer: ReturnType<typeof setInterval> | undefined;
  let repeatTimer: ReturnType<typeof setInterval> | undefined;
  let followTimer: ReturnType<typeof setInterval> | undefined;
  let slotTimer: ReturnType<typeof setInterval> | undefined;

  return {
    router,
    grants,
    toolbox: new TaskToolbox(journal, agentTypes, [
      ...colleagueTools(teamwork),
      ...leadTools(director),
      ...ruleTools(rules, journal, staff),
      ...notebookTools(notebook, journal, staff),
      ...scheduleTools(repeats, floorAccess, clock),
      ...skillTools(skills, journal, agentTypes, floors),
      ...terminalTools(terminals, floorAccess),
      ...webTools(browsers, floorAccess),
      ...testRunTools(testBrowsers, floorAccess),
      ...connectorTools(connectors),
      ...appTools(apps, journal, floorAccess),
      ...designTools(designs, journal),
      ...reviewTools(review),
    ]),
    prompts: skillPrompts({ library: skills, journal, agentTypes, floors }),
    queries,
    usage: new UsageQueries(usage, journal, slotWatch),
    tasks,
    chats,
    conversations: new Conversations(tasks, chats, workshops),
    files,
    terminals,
    browsers,
    hub,

    async start(): Promise<Result<void, StorageFailure>> {
      const [, seedFailure] = await new OfficeBootstrap(
        harnesses,
        agentTypes,
        new JsonFileRepository<Identified>(join(dataDir, 'agent-type-seeds.json')),
        new AgentTypeMoves({
          staff,
          floors,
          tasks: taskRecords,
          rules: ruleRecords,
          connectors: connectorRecords,
          playbooks: playbookRecords,
        }),
      ).seed();
      if (seedFailure) return Fail(seedFailure);
      const [, settingsFailure] = await settings.load();
      if (settingsFailure) return Fail(settingsFailure);
      const [, noticesFailure] = await notices.load();
      if (noticesFailure) return Fail(noticesFailure);
      const [, usageFailure] = await usage.load();
      if (usageFailure) return Fail(usageFailure);
      const [, chatsFailure] = await chats.load();
      if (chatsFailure) return Fail(chatsFailure);
      await workshops.sweep();
      const [, rulesFailure] = await rules.load();
      if (rulesFailure) return Fail(rulesFailure);
      const [rails] = await new JsonFileRepository<LegacyRail>(join(dataDir, 'guard-rails.json')).list();
      rules.importRails(rails ?? []);
      const [, actingFailure] = await acting.load();
      if (actingFailure) return Fail(actingFailure);
      const [, leadFailure] = await lead.load();
      if (leadFailure) return Fail(leadFailure);
      const [, skillsFailure] = await skills.load();
      if (skillsFailure) return Fail(skillsFailure);
      const [, sourcesFailure] = await skillSources.load();
      if (sourcesFailure) return Fail(sourcesFailure);
      void skillSources.syncAtStart();
      const [, notebookFailure] = await notebook.load();
      if (notebookFailure) return Fail(notebookFailure);
      const [, appsFailure] = await apps.load();
      if (appsFailure) return Fail(appsFailure);
      const [, designsFailure] = await designs.load();
      if (designsFailure) return Fail(designsFailure);
      const [, skillSeedFailure] = await skills.seed(
        BUILT_IN_SKILLS,
        new JsonFileRepository<Identified>(join(dataDir, 'skill-seeds.json')),
      );
      if (skillSeedFailure) return Fail(skillSeedFailure);
      const [, playbooksFailure] = await playbookLibrary.load();
      if (playbooksFailure) return Fail(playbooksFailure);
      const [, playbookSeedFailure] = await playbookLibrary.seed(
        BUILT_IN_PLAYBOOKS,
        new JsonFileRepository<Identified>(join(dataDir, 'playbook-seeds.json')),
      );
      if (playbookSeedFailure) return Fail(playbookSeedFailure);
      // Test browsers an office that stopped abruptly left behind.
      await testBrowsers.closeAll();
      const [, floorsFailure] = await floorsService.inspectAll();
      if (floorsFailure) return Fail(floorsFailure);
      const [, recoverFailure] = await tasks.recover();
      if (recoverFailure) return Fail(recoverFailure);
      // One-task types whose task closed while the office was not there to see it.
      const [, sweepFailure] = await temporaryStaff.sweep();
      if (sweepFailure) return Fail(sweepFailure);
      // Repeats carry on: one cut off when the office closed runs again soon, one due while it was closed runs at once.
      repeats.resume();
      repeatTimer = setInterval(() => void repeats.runDue(), REPEAT_TICK_MS);
      repeatTimer.unref();
      // Pull requests the office follows: is their branch in the base yet? Now, and every few minutes after.
      void review.follow();
      followTimer = setInterval(() => void review.follow(), FOLLOW_CHECK_MS);
      followTimer.unref();
      // People without work for longer than their floor allows leave: now, and every hour after.
      await staffService.releaseIdle();
      releaseTimer = setInterval(() => void staffService.releaseIdle(), RELEASE_CHECK_MS);
      releaseTimer.unref();
      // Each floor's director hears of the leads that look blocked: every minute.
      watchTimer = setInterval(() => void director.watch(), WATCH_TICK_MS);
      watchTimer.unref();
      // How busy the slots are, a sample a minute, for the count the office suggests.
      slotTimer = setInterval(() => slotWatch.sample(), SAMPLE_MS);
      slotTimer.unref();
      return Ok(undefined);
    },

    async stop(): Promise<void> {
      clearInterval(releaseTimer);
      clearInterval(watchTimer);
      clearInterval(repeatTimer);
      clearInterval(followTimer);
      clearInterval(slotTimer);
      terminals.shutdown();
      await browsers.shutdown();
      await chats.shutdown();
      await workshops.shutdown();
      await runner.shutdown();
      // The office's own questions (task names, reading turns) end before the agents do, and none starts after.
      await oracle.shutdown();
      // A turn being read then ends soon; what follows its reading (finishing the task, sweeping temporary staff) ends too.
      await Promise.all([...readings]);
      await runtime.shutdown();
      await journal.flush();
      await hub.flush();
    },
  };
}
