import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import type { LeadEntry } from '#shared/kernel/Lead';
import { NodeWorkspaceFiles } from '../adapters/files/NodeWorkspaceFiles';
import { GitChangesReader } from '../adapters/git/GitChangesReader';
import { NoticeBoard } from '../application/notices/NoticeBoard';
import { officeWorkshopLibrary } from '../application/OfficeWorkshopLibrary';
import { ToolGrants } from '../application/tools/ToolGrants';
import type { AgentType } from '../domain/models/agent-type/AgentType';
import type { App } from '../domain/models/app/App';
import type { Connector } from '../domain/models/connector/Connector';
import type { Design } from '../domain/models/design/Design';
import type { Floor } from '../domain/models/floor/Floor';
import type { FloorChat } from '../domain/models/floor/FloorChat';
import type { Harness } from '../domain/models/harness/Harness';
import type { Skill } from '../domain/models/library/Skill';
import type { SkillSource } from '../domain/models/library/SkillSource';
import type { NotebookEntry } from '../domain/models/notebook/NotebookEntry';
import { DEFAULT_SETTINGS, type OfficeSettings } from '../domain/models/office/OfficeSettings';
import type { Playbook } from '../domain/models/playbook/Playbook';
import type { Rule } from '../domain/models/rule/Rule';
import type { StaffMember } from '../domain/models/staff/StaffMember';
import type { Task } from '../domain/models/task/Task';
import type { FloorGit } from '../domain/models/workspace/Worktree';
import type { Identified } from '../domain/ports/Repository';
import { ActingLog, type ActingRecord } from '../domain/services/acting/ActingLog';
import { AgentTypeNamer } from '../domain/services/agent-types/AgentTypeNamer';
import { AgentTypesService } from '../domain/services/agent-types/AgentTypesService';
import { AppsService } from '../domain/services/apps/AppsService';
import { FloorBrowsers } from '../domain/services/browsers/FloorBrowsers';
import { TaskBrowserWatches } from '../domain/services/browsers/TaskBrowserWatches';
import { FloorChats } from '../domain/services/chats/FloorChats';
import { type ConnectorSecret, ConnectorsService } from '../domain/services/connectors/ConnectorsService';
import { DeckExports } from '../domain/services/designs/DeckExports';
import { DesignStudio } from '../domain/services/designs/DesignStudio';
import { FilesService } from '../domain/services/files/FilesService';
import { FloorsService } from '../domain/services/floors/FloorsService';
import { HarnessesService } from '../domain/services/harnesses/HarnessesService';
import { FloorInterview } from '../domain/services/interview/FloorInterview';
import { FloorDirector } from '../domain/services/lead/FloorDirector';
import { FloorLead } from '../domain/services/lead/FloorLead';
import { FloorLibraryService } from '../domain/services/library/FloorLibraryService';
import { FolderSkills } from '../domain/services/library/FolderSkills';
import { SkillAdvisor } from '../domain/services/library/SkillAdvisor';
import { SkillLibrary } from '../domain/services/library/SkillLibrary';
import { SkillSources } from '../domain/services/library/SkillSources';
import { TemporaryStaff } from '../domain/services/library/TemporaryStaff';
import { NotebookService } from '../domain/services/notebook/NotebookService';
import { AgentTypeMoves } from '../domain/services/office/AgentTypeMoves';
import { OfficeBootstrap } from '../domain/services/office/OfficeBootstrap';
import { OfficeOracle } from '../domain/services/oracle/OfficeOracle';
import { PlaybookLibrary } from '../domain/services/playbooks/PlaybookLibrary';
import { PlaybookRunner } from '../domain/services/playbooks/PlaybookRunner';
import { Automations } from '../domain/services/repeats/Automations';
import { TaskRepeats } from '../domain/services/repeats/TaskRepeats';
import { ReviewDesk } from '../domain/services/review/ReviewDesk';
import { RulesService } from '../domain/services/rules/RulesService';
import { SettingsService } from '../domain/services/settings/SettingsService';
import { SpeechService } from '../domain/services/speech/SpeechService';
import { HireNamer } from '../domain/services/staff/HireNamer';
import { StaffService } from '../domain/services/staff/StaffService';
import { PermissionDesk } from '../domain/services/tasks/PermissionDesk';
import { TaskContextResolver } from '../domain/services/tasks/TaskContextResolver';
import { TaskJournal } from '../domain/services/tasks/TaskJournal';
import { TaskRewind } from '../domain/services/tasks/TaskRewind';
import { TaskRunner } from '../domain/services/tasks/TaskRunner';
import { TaskStaffing } from '../domain/services/tasks/TaskStaffing';
import { TasksService } from '../domain/services/tasks/TasksService';
import { TurnReader } from '../domain/services/tasks/TurnReader';
import { TeamworkService } from '../domain/services/teamwork/TeamworkService';
import { FloorTerminals } from '../domain/services/terminals/FloorTerminals';
import { TaskTerminals } from '../domain/services/terminals/TaskTerminals';
import { TranscriptBook } from '../domain/services/transcripts/TranscriptBook';
import { SlotWatch } from '../domain/services/usage/SlotWatch';
import { UsageLedger } from '../domain/services/usage/UsageLedger';
import { officeSessions, VisitorsService } from '../domain/services/visitors/VisitorsService';
import { Workshops } from '../domain/services/workshops/Workshops';
import { aFloor, aHarness, anAgentType, aStaffMember } from './builders';
import { FakeAgentRuntime } from './FakeAgentRuntime';
import { FakeAppFolders } from './FakeAppFolders';
import { FakeBranches } from './FakeBranches';
import { FakeBrowserEngines } from './FakeBrowserEngines';
import { FakeCheckCommands } from './FakeCheckCommands';
import { FakeCheckpoints } from './FakeCheckpoints';
import { FakeConnectorClients } from './FakeConnectorClients';
import { FakeDeckRenderer } from './FakeDeckRenderer';
import { FakeFileStamps } from './FakeFileStamps';
import { FakeMachine } from './FakeMachine';
import { FakePseudoTerminals } from './FakePseudoTerminals';
import { FakeScratchSpace } from './FakeScratchSpace';
import { FakeSkillSourceReader } from './FakeSkillSourceReader';
import { FakeTaskCopies } from './FakeTaskCopies';
import { FakeTestBrowsers } from './FakeTestBrowsers';
import { FakeWorkshopFolders } from './FakeWorkshopFolders';
import { InMemoryAttachmentStore } from './InMemoryAttachmentStore';
import { InMemoryNoticeStore } from './InMemoryNoticeStore';
import { InMemoryRepository } from './InMemoryRepository';
import { InMemorySettingsStore } from './InMemorySettingsStore';
import { InMemoryTranscriptStore } from './InMemoryTranscriptStore';
import { InMemoryUsageStore } from './InMemoryUsageStore';
import {
  FakeFolderRemover,
  FakeFolders,
  FakeSpeechModel,
  FakeWorktrees,
  FixedClock,
  MemoryNameTurns,
  RecordingEvents,
  SequentialIds,
} from './TestSystem';

export type TestOfficeOptions = {
  readonly floors?: Floor[];
  readonly staff?: StaffMember[];
  readonly agentTypes?: AgentType[];
  readonly harnesses?: Harness[];
  readonly tasks?: Task[];
  readonly chats?: FloorChat[];
  readonly skills?: Skill[];
  /** The built-in agent types the office already seeded. */
  readonly typeSeeds?: Identified[];
  readonly notebook?: NotebookEntry[];
  readonly apps?: App[];
  readonly designs?: Design[];
  /** Tasks' prompts carry their rules, as in the office; left out so other tests see their prompts as sent. */
  readonly rulesInPrompts?: boolean;
  /** Turns that end with the work done become review packets. */
  readonly reviews?: boolean;
  /** Tasks on floors without git work in copies; left out, they work in the floor's folder. */
  readonly copies?: boolean;
  readonly settings?: Partial<OfficeSettings>;
  readonly folders?: string[];
  /** Folders that are the top of a git repository. */
  readonly repositories?: Readonly<Record<string, FloorGit>>;
};

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

export function testOffice(options: TestOfficeOptions = {}) {
  const floors = new InMemoryRepository<Floor>(options.floors ?? [aFloor()]);
  const staff = new InMemoryRepository<StaffMember>(options.staff ?? [aStaffMember()]);
  const agentTypes = new InMemoryRepository<AgentType>(options.agentTypes ?? [anAgentType()]);
  const harnesses = new InMemoryRepository<Harness>(options.harnesses ?? [aHarness()]);
  const tasks = new InMemoryRepository<Task>(options.tasks ?? []);
  const events = new RecordingEvents();
  const clock = new FixedClock();
  const notices = new NoticeBoard(events, new InMemoryNoticeStore(), new SequentialIds('n'), clock);
  const ids = new SequentialIds('s');
  const settings = { value: { ...DEFAULT_SETTINGS, officeHarnessId: 'harness-1', ...options.settings } };
  const settingsProvider = { current: () => settings.value };
  const journal = new TaskJournal(tasks, new InMemoryTranscriptStore(), notices, clock, new SequentialIds('e'));
  const runtime = new FakeAgentRuntime();
  const ruleRecords = new InMemoryRepository<Rule>();
  const rules = new RulesService(ruleRecords, floors, events, new SequentialIds('rule'), clock);
  const actingRecords = new InMemoryRepository<ActingRecord>();
  const acting = new ActingLog(actingRecords, events, new SequentialIds('act'), clock);
  const permissions = new PermissionDesk(journal, clock, agentTypes, acting, rules);
  const usageStore = new InMemoryUsageStore();
  const usage = new UsageLedger(usageStore, clock, events);
  const skillRecords = new InMemoryRepository<Skill>(options.skills ?? []);
  const skills = new SkillLibrary(skillRecords, agentTypes, events, clock);
  const floorLibrary = new FloorLibraryService(floors, agentTypes, staff, skills, events, new SequentialIds('copy'));
  const sourceReader = new FakeSkillSourceReader();
  const sourceRecords = new InMemoryRepository<SkillSource>();
  const skillSources = new SkillSources(sourceRecords, sourceReader, skills, events, new SequentialIds('src'), clock, {
    titles: async () => (await agentTypes.list())[0]!.map((type) => type.title),
    save: async (text) => {
      const [type, failure] = await agentTypesService.saveManifest(text);
      return failure ? Fail(failure) : Ok({ id: type.id });
    },
    mirror: (registry, manifests, floors) => agentTypesService.mirror(registry, manifests, floors),
    refloor: (registry, floors) => agentTypesService.refloor(registry, floors),
    forget: (registry) => agentTypesService.forget(registry),
  });
  const contexts = new TaskContextResolver(floors, staff, agentTypes, harnesses, skills);
  const oracleRuntime = new FakeAgentRuntime();
  const scratch = new FakeScratchSpace();
  const oracle = new OfficeOracle(oracleRuntime, harnesses, settingsProvider, scratch);
  const leadRecords = new InMemoryRepository<LeadEntry>();
  let keys = 0;
  const grants = new ToolGrants(() => `key-${++keys}`);
  grants.listen('http://127.0.0.1:4517/mcp');
  const worktrees = new FakeWorktrees();
  const checkpoints = new FakeCheckpoints();
  const copies = new FakeTaskCopies();
  const attachments = new InMemoryAttachmentStore();
  const stamps = new FakeFileStamps();
  const notebookRecords = new InMemoryRepository<NotebookEntry>(options.notebook ?? []);
  const notebook = new NotebookService(
    notebookRecords,
    floors,
    journal,
    stamps,
    new SequentialIds('note'),
    events,
    clock,
  );
  const ptys = new FakePseudoTerminals();
  const terminals = new FloorTerminals(floors, ptys, events, new SequentialIds('tab'), clock);
  const runner = new TaskRunner(
    journal,
    contexts,
    runtime,
    permissions,
    settingsProvider,
    clock,
    {
      staffWaiting: (task) => staffing.staffWaiting(task),
      turnEnded: async (task) => {
        await teamwork.turnEnded(task);
        await playbooks.turnEnded(task);
        if (options.reviews) await review.turnEnded(task);
        void reader.read(task);
      },
    },
    grants,
    worktrees,
    attachments,
    undefined,
    options.rulesInPrompts ? rules : undefined,
    usage,
    notebook,
    checkpoints,
    new TaskTerminals(terminals),
    options.copies ? copies : undefined,
  );
  const rewind = new TaskRewind(journal, runner, checkpoints, floors);
  const nameTurns = new MemoryNameTurns();
  const names = new HireNamer(nameTurns);
  const staffService = new StaffService(staff, floors, agentTypes, journal, runner, notices, ids, names, clock);
  const lead = new FloorLead(
    floors,
    staff,
    agentTypes,
    rules,
    leadRecords,
    oracle,
    events,
    new SequentialIds('lead'),
    clock,
    staffService,
  );
  const staffing = new TaskStaffing(
    floors,
    staff,
    agentTypes,
    journal,
    settingsProvider,
    staffService,
    oracle,
    names,
    clock,
    notices,
  );
  const playbookRecords = new InMemoryRepository<Playbook>();
  const playbookLibrary = new PlaybookLibrary(playbookRecords, agentTypes, events, clock);
  const tasksService = new TasksService(
    journal,
    runner,
    permissions,
    staffing,
    oracle,
    floors,
    agentTypes,
    new SequentialIds('task'),
    clock,
    attachments,
    notices,
    lead,
    playbookLibrary,
    settingsProvider,
  );
  const director = new FloorDirector(lead, floors, staff, journal, tasksService, clock);
  const checks = new FakeCheckCommands();
  const appRecords = new InMemoryRepository<App>(options.apps ?? []);
  const appFolders = new FakeAppFolders();
  const appCommands = new FakeCheckCommands();
  const apps = new AppsService(
    appRecords,
    appFolders,
    floors,
    agentTypes,
    appCommands,
    tasksService,
    events,
    clock,
    new SequentialIds('app'),
    '/data/apps',
  );
  const designRecords = new InMemoryRepository<Design>(options.designs ?? []);
  const designs = new DesignStudio(
    designRecords,
    journal,
    staff,
    tasksService,
    events,
    clock,
    new SequentialIds('drawing'),
  );
  const deckRenderer = new FakeDeckRenderer();
  const deckExports = new DeckExports(designs, deckRenderer, deckRenderer);
  const repeats = new TaskRepeats(journal, tasksService, checks, floors, notices, clock, { stamps, rules, apps });
  const automations = new Automations(tasksService, repeats);
  const branches = new FakeBranches();
  const review = new ReviewDesk(journal, rules, checks, floors, branches, tasksService, clock, copies);
  const reader = new TurnReader(journal, oracle, clock, { desk: lead, messages: tasksService });
  const playbooks = new PlaybookRunner(
    journal,
    rules,
    checks,
    floors,
    agentTypes,
    tasksService,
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
    tasksService,
    runner,
    settingsProvider,
    notices,
    new SequentialIds('sub'),
    names,
    clock,
  );
  const folderRemover = new FakeFolderRemover();
  const folderInspector = new FakeFolders(
    options.folders ?? ['/work/orders-api', '/work/billing'],
    options.repositories,
  );
  const floorsService = new FloorsService(
    floors,
    staff,
    journal,
    runner,
    folderInspector,
    worktrees,
    notices,
    new SequentialIds('f'),
    clock,
    { folders: folderRemover, home: '/home/you', officeData: '/home/you/.cubo' },
  );
  const interview = new FloorInterview(
    floors,
    new NodeWorkspaceFiles(),
    agentTypes,
    oracle,
    {
      floors: floorsService,
      staff: staffService,
      tasks: tasksService,
      repeats,
      notebook,
      playbooks: playbookLibrary,
      settings: settingsProvider,
    },
    notices,
    clock,
    'linux',
  );
  const settingsStore = new InMemorySettingsStore();
  const settingsService = new SettingsService(settingsStore, notices);
  const agentTypesService = new AgentTypesService(
    agentTypes,
    harnesses,
    staff,
    notices,
    new SequentialIds('type'),
    new AgentTypeNamer(oracle),
  );
  const harnessesService = new HarnessesService(
    harnesses,
    agentTypes,
    runtime,
    notices,
    new SequentialIds('h'),
    clock,
    settingsProvider,
  );
  const opened: { root: string; path: string }[] = [];
  const filesService = new FilesService(
    floors,
    journal,
    new NodeWorkspaceFiles(),
    new GitChangesReader(),
    { open: (root, path) => void opened.push({ root, path }) },
    copies,
  );
  const browserEngines = new FakeBrowserEngines();
  const browsers = new FloorBrowsers(
    floors,
    browserEngines,
    events,
    new SequentialIds('web'),
    clock,
    (floorId) => `/data/browsers/${floorId}`,
  );
  const testBrowsers = new FakeTestBrowsers();
  const testBrowserWatches = new TaskBrowserWatches(testBrowsers, events);
  const chatRecords = new InMemoryRepository<FloorChat>(options.chats ?? []);
  const chatTranscripts = new InMemoryTranscriptStore();
  const chats = new FloorChats(
    { chats: chatRecords, floors, staff, agentTypes, harnesses, tasks: journal },
    new TranscriptBook(chatTranscripts, events, clock, new SequentialIds('ce')),
    runtime,
    settingsProvider,
    events,
    new SequentialIds('chat'),
    clock,
    usage,
  );
  const workshopFolders = new FakeWorkshopFolders();
  const workshops = new Workshops(
    workshopFolders,
    officeWorkshopLibrary({ agentTypes, agentTypesService, skills, rules }),
    harnesses,
    runtime,
    settingsProvider,
    new TranscriptBook(new InMemoryTranscriptStore(), events, clock, new SequentialIds('we')),
    events,
    new SequentialIds('workshop'),
    clock,
  );
  const visitors = new VisitorsService(
    floors,
    staff,
    agentTypes,
    harnesses,
    runtime,
    officeSessions(journal, chats),
    tasksService,
    events,
    clock,
    settingsProvider,
  );
  const connectorRecords = new InMemoryRepository<Connector>();
  const typeSeeds = new InMemoryRepository<Identified>(options.typeSeeds ?? []);
  const bootstrap = new OfficeBootstrap(
    harnesses,
    agentTypes,
    typeSeeds,
    new AgentTypeMoves({
      staff,
      floors,
      tasks,
      rules: ruleRecords,
      connectors: connectorRecords,
      playbooks: playbookRecords,
    }),
  );
  const connectorSecrets = new InMemoryRepository<ConnectorSecret>();
  const connectorClients = new FakeConnectorClients();
  const connectors = new ConnectorsService(
    connectorRecords,
    connectorSecrets,
    connectorClients,
    permissions,
    journal,
    events,
    new SequentialIds('conn'),
    clock,
  );
  const machine = new FakeMachine();
  const slotWatch = new SlotWatch(journal, settingsProvider, machine);
  const speechModel = new FakeSpeechModel();
  return {
    designs,
    deckExports,
    designRecords,
    workshops,
    workshopFolders,
    floorLibrary,
    apps,
    appRecords,
    visitors,
    speechModel,
    speech: new SpeechService(speechModel),
    appFolders,
    appCommands,
    playbooks,
    playbookLibrary,
    playbookRecords,
    stamps,
    notebook,
    notebookRecords,
    connectors,
    connectorRecords,
    connectorSecrets,
    connectorClients,
    usage,
    usageStore,
    machine,
    slotWatch,
    nameTurns,
    sourceReader,
    sourceRecords,
    skillSources,
    skills,
    skillAdvisor: new SkillAdvisor(oracle, skills),
    folderSkills: new FolderSkills(floors, new NodeWorkspaceFiles()),
    temporaryStaff: new TemporaryStaff(
      agentTypes,
      staff,
      journal,
      staffService,
      skills,
      settingsProvider,
      new SequentialIds('tmp'),
      events,
    ),
    skillRecords,
    repeats,
    automations,
    checks,
    branches,
    review,
    rules,
    ruleRecords,
    acting,
    actingRecords,
    lead,
    leadRecords,
    director,
    interview,
    chats,
    chatRecords,
    chatTranscripts,
    testBrowsers,
    testBrowserWatches,
    browserEngines,
    browsers,
    ptys,
    terminals,
    filesService,
    opened,
    attachments,
    grants,
    worktrees,
    checkpoints,
    copies,
    rewind,
    floorsService,
    folderInspector,
    folderRemover,
    settingsStore,
    settingsService,
    agentTypesService,
    harnessesService,
    bootstrap,
    typeSeeds,
    floors,
    staff,
    agentTypes,
    harnesses,
    tasks,
    events,
    notices,
    clock,
    ids,
    settings,
    journal,
    runtime,
    permissions,
    runner,
    staffService,
    tasksService,
    oracleRuntime,
    oracle,
    scratch,
    staffing,
    teamwork,
    reader,
  };
}

/** The office's own question gets this answer from its model. */
export async function answerOracle(office: ReturnType<typeof testOffice>, answer: string): Promise<void> {
  await flush();
  const session = office.oracleRuntime.lastSession;
  session.emit({ type: 'message', role: 'agent', text: answer });
  session.finishTurn();
  await flush();
}
