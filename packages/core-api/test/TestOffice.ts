import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { GitChangesReader } from '../src/adapters/git-changes-reader/GitChangesReader';
import { GitCommand } from '../src/adapters/git-command/GitCommand';
import { NodeEventSecrets } from '../src/adapters/node-event-secrets/NodeEventSecrets';
import { NodeWorkspaceFiles } from '../src/adapters/node-workspace-files/NodeWorkspaceFiles';
import { OfficeIgnoreFile } from '../src/adapters/office-ignore-file/OfficeIgnoreFile';
import type { OfficeDataFolder } from '../src/app/office-data-folder/OfficeDataFolder';
import type { AgentType } from '../src/domain/models/AgentType';
import type { App } from '../src/domain/models/App';
import { BrowserFailure } from '../src/domain/models/BrowserFailure';
import type { Connector } from '../src/domain/models/Connector';
import type { Design } from '../src/domain/models/Design';
import { EventRateLimits } from '../src/domain/models/EventRateLimits';
import type { EventLog, EventSource, EventSourceSecret } from '../src/domain/models/EventSource';
import type { EventTriggerProposal } from '../src/domain/models/EventTriggerProposal';
import type { Floor } from '../src/domain/models/Floor';
import type { FloorChat } from '../src/domain/models/FloorChat';
import type { Harness } from '../src/domain/models/Harness';
import type { KeptScript } from '../src/domain/models/KeptScript';
import type { MaterializedSet } from '../src/domain/models/MaterializedSet';
import type { NotebookEntry } from '../src/domain/models/NotebookEntry';
import { OfficeAddresses } from '../src/domain/models/OfficeAddresses';
import { DEFAULT_SETTINGS, type OfficeSettings } from '../src/domain/models/OfficeSettings';
import type { Playbook } from '../src/domain/models/Playbook';
import type { Rule } from '../src/domain/models/Rule';
import type { Skill } from '../src/domain/models/Skill';
import type { SkillSource } from '../src/domain/models/SkillSource';
import type { SpecCapability } from '../src/domain/models/SpecCapability';
import type { SpecChange } from '../src/domain/models/SpecChange';
import type { StaffMember } from '../src/domain/models/StaffMember';
import type { PermissionRequest, Task } from '../src/domain/models/Task';
import { TestedInstalls } from '../src/domain/models/TestedInstalls';
import { ToolCatalogue } from '../src/domain/models/ToolCatalogue';
import type { ToolProposal } from '../src/domain/models/ToolProposal';
import { UncheckedRequests } from '../src/domain/models/UncheckedRequests';
import type { FloorGit } from '../src/domain/models/Worktree';
import type { AccountDetails } from '../src/domain/ports/AccountDetails';
import type { AppCommands } from '../src/domain/ports/AppCommands';
import type { MachineAddresses } from '../src/domain/ports/MachineAddresses';
import type { ProposalLog } from '../src/domain/ports/ProposalLog';
import type { Identified } from '../src/domain/ports/Repository';
import type { SecurityLog } from '../src/domain/ports/SecurityLog';
import { ActingLog, type ActingRecord } from '../src/domain/services/acting-log/ActingLog';
import { AgentTypeMoves } from '../src/domain/services/agent-type-moves/AgentTypeMoves';
import { AgentTypeNamer } from '../src/domain/services/agent-type-namer/AgentTypeNamer';
import { AgentTypesService } from '../src/domain/services/agent-types-service/AgentTypesService';
import { AppsService } from '../src/domain/services/apps-service/AppsService';
import { Automations } from '../src/domain/services/automations/Automations';
import { ChatTranscriptBook } from '../src/domain/services/chat-transcript-book/ChatTranscriptBook';
import {
  type ConnectorSecret,
  ConnectorsService,
} from '../src/domain/services/connectors-service/ConnectorsService';
import { DeckExports } from '../src/domain/services/deck-exports/DeckExports';
import { DesignStudio } from '../src/domain/services/design-studio/DesignStudio';
import { EventHistory } from '../src/domain/services/event-history/EventHistory';
import { EventIntake } from '../src/domain/services/event-intake/EventIntake';
import { EventRounds } from '../src/domain/services/event-rounds/EventRounds';
import { EventSignature } from '../src/domain/services/event-signature/EventSignature';
import { EventSourcesService } from '../src/domain/services/event-sources-service/EventSourcesService';
import { EventTriggerProposals } from '../src/domain/services/event-trigger-proposals/EventTriggerProposals';
import { FilesService } from '../src/domain/services/files-service/FilesService';
import { FloorBrowsers } from '../src/domain/services/floor-browsers/FloorBrowsers';
import { FloorChats } from '../src/domain/services/floor-chats/FloorChats';
import { FloorDirector } from '../src/domain/services/floor-director/FloorDirector';
import { FloorInterview } from '../src/domain/services/floor-interview/FloorInterview';
import { FloorLead } from '../src/domain/services/floor-lead/FloorLead';
import { FloorLibraryService } from '../src/domain/services/floor-library-service/FloorLibraryService';
import { FloorTerminals } from '../src/domain/services/floor-terminals/FloorTerminals';
import { FloorsService } from '../src/domain/services/floors-service/FloorsService';
import { FolderSkills } from '../src/domain/services/folder-skills/FolderSkills';
import type { HarnessFolderSync } from '../src/domain/services/harness-folder-sync/HarnessFolderSync';
import { HarnessesService } from '../src/domain/services/harnesses-service/HarnessesService';
import { HireNamer } from '../src/domain/services/hire-namer/HireNamer';
import { KeptScriptsService } from '../src/domain/services/kept-scripts-service/KeptScriptsService';
import { NotebookService } from '../src/domain/services/notebook-service/NotebookService';
import { OfficeBootstrap } from '../src/domain/services/office-bootstrap/OfficeBootstrap';
import { OfficeOracle } from '../src/domain/services/office-oracle/OfficeOracle';
import { OfficeWorkshopLibrary } from '../src/domain/services/office-workshop-library/OfficeWorkshopLibrary';
import { PeopleLeaving } from '../src/domain/services/people-leaving/PeopleLeaving';
import { PermissionDesk } from '../src/domain/services/permission-desk/PermissionDesk';
import { PlaybookLibrary } from '../src/domain/services/playbook-library/PlaybookLibrary';
import { PlaybookRunner } from '../src/domain/services/playbook-runner/PlaybookRunner';
import { ReviewDesk } from '../src/domain/services/review-desk/ReviewDesk';
import { RuleReviewer } from '../src/domain/services/rule-reviewer/RuleReviewer';
import { RulesService } from '../src/domain/services/rules-service/RulesService';
import { ChatContexts } from '../src/domain/services/session-contexts/ChatContexts';
import { WorkshopContexts } from '../src/domain/services/session-contexts/WorkshopContexts';
import { SettingsService } from '../src/domain/services/settings-service/SettingsService';
import type { SidePaneTestBrowsers } from '../src/domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
import { SkillAdvisor } from '../src/domain/services/skill-advisor/SkillAdvisor';
import { SkillLibrary } from '../src/domain/services/skill-library/SkillLibrary';
import { SkillSources } from '../src/domain/services/skill-sources/SkillSources';
import { SlotWatch } from '../src/domain/services/slot-watch/SlotWatch';
import { SpecChangeService } from '../src/domain/services/spec-change-service/SpecChangeService';
import { SpecService } from '../src/domain/services/spec-service/SpecService';
import { SpeechService } from '../src/domain/services/speech-service/SpeechService';
import { StaffReservations } from '../src/domain/services/staff-reservations/StaffReservations';
import { StaffService } from '../src/domain/services/staff-service/StaffService';
import { TaskBrowserWatches } from '../src/domain/services/task-browser-watches/TaskBrowserWatches';
import { TaskCardBoard } from '../src/domain/services/task-card-board/TaskCardBoard';
import { TaskContextResolver } from '../src/domain/services/task-context-resolver/TaskContextResolver';
import { TaskFresh } from '../src/domain/services/task-fresh/TaskFresh';
import { TaskJournal } from '../src/domain/services/task-journal/TaskJournal';
import { TaskNotices } from '../src/domain/services/task-notices/TaskNotices';
import { TaskPrompts } from '../src/domain/services/task-prompts/TaskPrompts';
import { TaskRepeats } from '../src/domain/services/task-repeats/TaskRepeats';
import { TaskRewind } from '../src/domain/services/task-rewind/TaskRewind';
import type { TaskRunner } from '../src/domain/services/task-runner/TaskRunner';
import { TaskStaffing } from '../src/domain/services/task-staffing/TaskStaffing';
import { TaskTerminalAccess } from '../src/domain/services/task-terminal-access/TaskTerminalAccess';
import { TaskTerminals } from '../src/domain/services/task-terminals/TaskTerminals';
import { TaskTurns } from '../src/domain/services/task-turns/TaskTurns';
import { TasksService } from '../src/domain/services/tasks-service/TasksService';
import { TeamworkService } from '../src/domain/services/teamwork-service/TeamworkService';
import { TemporaryStaff } from '../src/domain/services/temporary-staff/TemporaryStaff';
import { ToolInstalls } from '../src/domain/services/tool-installs/ToolInstalls';
import { ToolProposalsService } from '../src/domain/services/tool-proposals-service/ToolProposalsService';
import { ToolsService } from '../src/domain/services/tools-service/ToolsService';
import { TurnReader } from '../src/domain/services/turn-reader/TurnReader';
import { TurnWatch } from '../src/domain/services/turn-watch/TurnWatch';
import { UsageLedger } from '../src/domain/services/usage-ledger/UsageLedger';
import { OfficeSessions } from '../src/domain/services/visitors-service/OfficeSessions';
import { VisitorsService } from '../src/domain/services/visitors-service/VisitorsService';
import { WorkshopTranscriptBook } from '../src/domain/services/workshop-transcript-book/WorkshopTranscriptBook';
import { Workshops } from '../src/domain/services/workshops/Workshops';
import { aFloor, aHarness, anAgentType, aStaffMember } from './builders';
import { CountingToolGrants } from './CountingToolGrants';
import { FakeAgentRuntime } from './FakeAgentRuntime';
import { FakeAppCommands } from './FakeAppCommands';
import { FakeAppFolders } from './FakeAppFolders';
import { FakeBranches } from './FakeBranches';
import { FakeBrowserEngines } from './FakeBrowserEngines';
import { FakeCheckCommands } from './FakeCheckCommands';
import { FakeCheckpoints } from './FakeCheckpoints';
import { FakeConnectorClients } from './FakeConnectorClients';
import { FakeDeckRenderer } from './FakeDeckRenderer';
import { FakeFileStamps } from './FakeFileStamps';
import { FakeFloorDataFolders } from './FakeFloorDataFolders';
import { FakeInstaller } from './FakeInstaller';
import { FakeKeptScriptFiles } from './FakeKeptScriptFiles';
import { FakeMachine } from './FakeMachine';
import { FakePseudoTerminals } from './FakePseudoTerminals';
import { FakeScratchSpace } from './FakeScratchSpace';
import { FakeSkillSourceReader } from './FakeSkillSourceReader';
import { FakeTaskCopies } from './FakeTaskCopies';
import { FakeTestBrowsers } from './FakeTestBrowsers';
import { FakeToolFinder, FakeToolVersions } from './FakeToolFinder';
import { FakeWorkshopFolders } from './FakeWorkshopFolders';
import { FixedOfficeSecrets } from './FixedOfficeSecrets';
import { FixedSettings } from './FixedSettings';
import { InMemoryAttachmentStore } from './InMemoryAttachmentStore';
import { InMemoryRepository } from './InMemoryRepository';
import { InMemorySettingsStore } from './InMemorySettingsStore';
import { InMemoryTranscriptStore } from './InMemoryTranscriptStore';
import { InMemoryUsageStore } from './InMemoryUsageStore';
import { TestModels } from './TestModels';
import { TestNoticeBoard } from './TestNoticeBoard';
import {
  FakeFolderRemover,
  FakeFolders,
  FakeSpeechModel,
  FakeWorktrees,
  FixedClock,
  MemoryNameTurns,
  ReadableDigest,
  RecordingEvents,
  SequentialIds,
} from './TestSystem';
import { TestTaskRunner } from './TestTaskRunner';
import { TestTaskTurns } from './TestTaskTurns';

const models = new TestModels();
const windowsModels = new TestModels();
windowsModels.hostPlatform.windows = true;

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
  readonly spec?: SpecCapability[];
  readonly specChanges?: SpecChange[];
  readonly scripts?: KeptScript[];
  readonly toolProposals?: ToolProposal[];
  readonly apps?: App[];
  readonly designs?: Design[];
  /** Tasks' prompts carry their rules, as in the office; left out so other tests see their prompts as sent. */
  readonly rulesInPrompts?: boolean;
  /** Turns that end with the work done become review packets. */
  readonly reviews?: boolean;
  /** Tasks on floors without git work in copies; left out, they work in the floor's folder. */
  readonly copies?: boolean;
  readonly settings?: Partial<OfficeSettings>;
  /** The office runs on Windows, where a colon in a path is refused. */
  readonly windows?: boolean;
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
  const ids = new SequentialIds();
  const notices = new TestNoticeBoard(events, ids, clock);
  const settings = new FixedSettings({
    ...DEFAULT_SETTINGS,
    officeHarnessId: 'harness-1',
    ...options.settings,
  });
  const settingsProvider = settings;
  const journal = new TaskJournal(
    tasks,
    new InMemoryTranscriptStore(),
    notices,
    clock,
    ids,
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  const runtime = new FakeAgentRuntime();
  const ruleRecords = new InMemoryRepository<Rule>();
  // Refuses nothing until a test says where the office listens.
  const addresses = new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] }));
  const rules = new RulesService(
    ruleRecords,
    floors,
    events,
    ids,
    clock,
    models.ruleMatching,
    models.taskLifecycle,
    { isWindows: () => false, isMac: () => false },
    addresses,
  );
  const actingRecords = new InMemoryRepository<ActingRecord>();
  const acting = new ActingLog(actingRecords, events, ids, clock);
  const specRecords = new InMemoryRepository<SpecCapability>(options.spec ?? []);
  const spec = new SpecService(
    specRecords,
    floors,
    ids,
    events,
    clock,
    models.floorSpec,
    models.specText,
    models.intendedChanges,
  );
  const specChangeRecords = new InMemoryRepository<SpecChange>(options.specChanges ?? []);
  const specChanges = new SpecChangeService(
    specChangeRecords,
    spec,
    models.intendedChanges,
    ids,
    events,
    clock,
  );
  const usageStore = new InMemoryUsageStore();
  const usage = new UsageLedger(usageStore, clock, events, models.usageEntries, models.usageReport);
  const skillRecords = new InMemoryRepository<Skill>(options.skills ?? []);
  const skills = new SkillLibrary(
    skillRecords,
    agentTypes,
    events,
    clock,
    models.skillFiles,
    models.fingerprint,
    // The runner needs the contexts, which need the library: the library reaches it once it is built below.
    mock<TaskRunner>({ refreshInstructions: () => runner.refreshInstructions() }),
  );
  const sourceReader = new FakeSkillSourceReader();
  const sourceRecords = new InMemoryRepository<SkillSource>();
  const contexts = new TaskContextResolver(
    floors,
    staff,
    agentTypes,
    harnesses,
    skills,
    models.floorRules,
    models.floorLibrary,
  );
  const oracleRuntime = new FakeAgentRuntime();
  const scratch = new FakeScratchSpace();
  const folderInspector = new FakeFolders(
    options.folders ?? ['/work/orders-api', '/work/billing'],
    options.repositories,
  );
  const oracle = new OfficeOracle(
    oracleRuntime,
    harnesses,
    settingsProvider,
    scratch,
    floors,
    folderInspector,
    new FixedClock(),
    models.harnessRules,
    mock<SecurityLog>(),
  );
  const officeSecrets = new FixedOfficeSecrets();
  const permissions = new PermissionDesk(
    journal,
    clock,
    agentTypes,
    acting,
    rules,
    models.permissionPolicy,
    models.taskLifecycle,
    specChanges,
    addresses,
    ids,
    // The desk and the lead each need the other: the desk reaches the lead once it is built below.
    mock<FloorLead>({
      answerMidTurn: (task: Task, request: PermissionRequest) => lead.answerMidTurn(task, request),
    }),
    new WrittenOutTexts(),
    models.exactRequests,
    models.requestKinds,
    new RuleReviewer(
      rules,
      models.ruleReviewing,
      oracle,
      settingsProvider,
      officeSecrets,
      new ReadableDigest(),
      ids,
      clock,
      usage,
      journal,
      models.taskLifecycle,
    ),
    new UncheckedRequests(models.browser),
    harnesses,
  );
  const leadRecords = new InMemoryRepository<LeadEntry>();
  const grants = new CountingToolGrants();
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
    ids,
    events,
    clock,
    models.notebookEntries,
  );
  const scriptRecords = new InMemoryRepository<KeptScript>(options.scripts ?? []);
  const scriptFiles = new FakeKeptScriptFiles();
  const scripts = new KeptScriptsService(
    scriptRecords,
    scriptFiles,
    new NodeWorkspaceFiles(models.files),
    new TaskTerminalAccess(journal, floors, staff, permissions, ids, models.taskLifecycle),
    journal,
    floors,
    ids,
    events,
    clock,
    models.keptScripts,
  );
  const toolFinder = new FakeToolFinder();
  const toolVersions = new FakeToolVersions();
  const tools = new ToolsService(
    new ToolCatalogue(),
    toolFinder,
    toolVersions,
    agentTypes,
    clock,
    events,
  );
  const ptys = new FakePseudoTerminals();
  const terminals = new FloorTerminals(floors, ptys, events, ids, clock, models.terminal);
  /** The floors whose library the office was asked to take back out of the project. */
  const clearedLibraries: string[] = [];
  const harnessFolders = mock<HarnessFolderSync>({
    sync: async () => Ok(undefined),
    clear: async (floor: Pick<Floor, 'id'>) => {
      clearedLibraries.push(floor.id);
      return Ok(undefined);
    },
  });
  const turns = new TestTaskTurns({
    staffWaiting: (task) => staffing.staffWaiting(task),
    turnEnded: async (task) => {
      await teamwork.turnEnded(task);
      await playbooks.turnEnded(task);
      if (options.reviews) await review.turnEnded(task);
      void reader.read(task);
    },
    // The office's own order after a restart: only the review desk and the reader hear of the turn.
    endedBeforeRestart: async (task) => {
      if (options.reviews)
        await new TaskTurns(mock(), mock(), mock(), review, reader, mock()).endedBeforeRestart(
          task,
        );
    },
  });
  const runner = new TestTaskRunner(
    options.copies ?? false,
    journal,
    contexts,
    runtime,
    permissions,
    settingsProvider,
    clock,
    turns,
    grants,
    worktrees,
    attachments,
    // The office's test browsers stay out of tasks composed by hand, and so do the floor's rules unless a test asks.
    mock<SidePaneTestBrowsers>({
      open: async () => Fail(new BrowserFailure('no test browser')),
      close: async () => undefined,
      closeAll: async () => undefined,
    }),
    options.rulesInPrompts ? rules : mock<RulesService>({ forPlace: () => [] }),
    usage,
    notebook,
    checkpoints,
    new TaskTerminals(terminals, permissions),
    copies,
    harnessFolders,
    new TaskPrompts(models.playbookRules),
    models.staffing,
    models.taskLifecycle,
    models.agentTypeRules,
    models.modelChoice,
    models.instructions,
    models.worktreeNames,
    models.teamwork,
    models.ruleMatching,
    models.harnessRules,
    models.permissionPolicy,
    models.officeTools,
    models.folderAccess,
    models.tokens,
    models.attachments,
    new TurnWatch(clock),
    scripts,
    tools,
    spec,
    new ReadableDigest(),
  );
  const rewind = new TaskRewind(
    journal,
    runner,
    checkpoints,
    floors,
    models.taskLifecycle,
    models.rewind,
  );
  const fresh = new TaskFresh(journal, runner, models.taskLifecycle, checkpoints);
  const nameTurns = new MemoryNameTurns();
  const names = new HireNamer(nameTurns, models.hireNames);
  const reservations = new StaffReservations();
  const staffService = new StaffService(
    staff,
    floors,
    agentTypes,
    journal,
    runner,
    notices,
    ids,
    names,
    clock,
    models.floorRules,
    models.staffMemberRules,
    models.hireNames,
    models.taskLifecycle,
    // The lead and the staff each need the other: the staff reach the lead once it is built below.
    mock<FloorLead>({ leave: (member: StaffMember) => lead.leave(member) }),
    // People leaving and the staff each need the other: the staff reach it once it is built below.
    mock<PeopleLeaving>({
      sweep: (floorId?: string) => peopleLeaving.sweep(floorId),
    }),
    reservations,
  );
  const peopleLeaving = new PeopleLeaving(
    floors,
    staff,
    journal,
    staffService,
    models.staffing,
    notices,
    reservations,
  );
  const opened: { root: string; path: string }[] = [];
  const filesService = new FilesService(
    floors,
    journal,
    new NodeWorkspaceFiles(models.files),
    new GitChangesReader(new GitCommand(), models.files, new OfficeIgnoreFile(new GitCommand())),
    { open: (root, path) => void opened.push({ root, path }) },
    copies,
    models.taskLifecycle,
    options.windows ? windowsModels.files : models.files,
    folderInspector,
  );
  const taskCardBoard = new TaskCardBoard(
    journal,
    filesService,
    staff,
    agentTypes,
    models.taskLifecycle,
    models.taskCards,
    floors,
    specChanges,
    models.intendedChanges,
  );
  const lead = new FloorLead(
    floors,
    staff,
    agentTypes,
    rules,
    leadRecords,
    oracle,
    events,
    ids,
    clock,
    staffService,
    models.floorRules,
    models.leadAnswerText,
    journal,
    models.taskLifecycle,
    taskCardBoard,
    models.taskCards,
    spec,
    specChanges,
    models.specChangeText,
    models.specText,
    models.intendedChanges,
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
    new TaskNotices(),
    models.staffing,
    models.taskLifecycle,
    models.staffingPolicies,
    models.departmentFit,
    models.oracleText,
    reservations,
  );
  const playbookRecords = new InMemoryRepository<Playbook>();
  const playbookLibrary = new PlaybookLibrary(
    playbookRecords,
    agentTypes,
    events,
    clock,
    models.playbookRules,
  );
  const tasksService = new TasksService(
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
    settingsProvider,
    new TaskNotices(),
    models.taskLifecycle,
    models.triage,
    models.playbookRules,
    models.teamwork,
    models.agentTypeRules,
    models.naming,
    models.repeat,
    models.attachments,
    models.autonomy,
    specChanges,
    turns,
    peopleLeaving,
  );
  const checks = new FakeCheckCommands();
  const appRecords = new InMemoryRepository<App>(options.apps ?? []);
  const appFolders = new FakeAppFolders();
  const appCommands = new FakeAppCommands();
  const dataFolder = mock<OfficeDataFolder>({
    globalPath: (...segments: string[]) => ['/data/global', ...segments].join('/'),
  });
  const apps = new AppsService(
    appRecords,
    appFolders,
    floors,
    agentTypes,
    mock<AppCommands>(appCommands),
    tasksService,
    events,
    clock,
    ids,
    dataFolder,
    models.appRules,
    rules,
    new WrittenOutTexts(),
  );
  const designRecords = new InMemoryRepository<Design>(options.designs ?? []);
  const designs = new DesignStudio(
    designRecords,
    journal,
    staff,
    tasksService,
    events,
    clock,
    ids,
    models.designRules,
    models.taskLifecycle,
  );
  const deckRenderer = new FakeDeckRenderer();
  const deckExports = new DeckExports(
    designs,
    deckRenderer,
    deckRenderer,
    models.deckExport,
    models.pageDocument,
  );
  const repeats = new TaskRepeats(
    journal,
    tasksService,
    checks,
    floors,
    notices,
    clock,
    stamps,
    rules,
    apps,
    models.repeat,
    models.taskLifecycle,
  );
  const connectorRecords = new InMemoryRepository<Connector>();
  const eventSourceRecords = new InMemoryRepository<EventSource>();
  const eventSourceSecrets = new InMemoryRepository<EventSourceSecret>();
  const eventLogRecords = new InMemoryRepository<EventLog>();
  const eventRateLimits = new EventRateLimits(clock);
  const eventSecrets = new NodeEventSecrets();
  const eventHistory = new EventHistory(
    eventLogRecords,
    models.eventLogs,
    models.outsideText,
    models.payloadSecrets,
    officeSecrets,
    clock,
  );
  const eventSources = new EventSourcesService(
    eventSourceRecords,
    eventSourceSecrets,
    connectorRecords,
    eventSecrets,
    eventHistory,
    eventRateLimits,
    repeats,
    ids,
    clock,
  );
  const eventProposalRecords = new InMemoryRepository<EventTriggerProposal>();
  const eventProposals = new EventTriggerProposals(
    eventProposalRecords,
    repeats,
    eventSources,
    journal,
    notices,
    ids,
    clock,
    new PlainTexts(),
  );
  const eventRounds = new EventRounds(
    journal,
    repeats,
    models.repeat,
    eventRateLimits,
    eventHistory,
    eventSourceRecords,
    officeSecrets,
    models.eventBlock,
    models.eventFilter,
    ids,
    clock,
  );
  const eventSignature = new EventSignature(eventSecrets, clock);
  const eventIntake = new EventIntake(
    eventSourceRecords,
    eventSourceSecrets,
    eventSecrets,
    eventRateLimits,
    models.eventPayload,
    eventSignature,
    models.eventFilter,
    eventHistory,
    eventRounds,
    journal,
    notices,
    ids,
    clock,
  );
  const automations = new Automations(tasksService, repeats, eventSources);
  const branches = new FakeBranches();
  const review = new ReviewDesk(
    journal,
    rules,
    checks,
    floors,
    branches,
    tasksService,
    clock,
    copies,
    models.taskLifecycle,
    models.playbookRules,
    models.turnReading,
    models.review,
    specChanges,
    filesService,
    events,
  );
  const reader = new TurnReader(
    journal,
    oracle,
    clock,
    lead,
    tasksService,
    models.taskLifecycle,
    models.turnReading,
    models.permissionPolicy,
  );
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
    review,
    models.playbookRules,
    models.turnReading,
    models.taskLifecycle,
    models.review,
    peopleLeaving,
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
    ids,
    names,
    clock,
    models.staffing,
    models.taskLifecycle,
    models.agentTypeRules,
    models.teamwork,
    models.staffingPolicies,
    specChanges,
    models.intendedChanges,
    models.specChangeText,
    peopleLeaving,
    reservations,
    models.libraryProposals,
    models.eventPin,
  );
  const folderRemover = new FakeFolderRemover();
  const agentTypesService = new AgentTypesService(
    agentTypes,
    harnesses,
    staff,
    notices,
    ids,
    new AgentTypeNamer(oracle, models.typeIdentityReading),
    models.agentTypeRules,
    models.agentManifest,
    models.typeIdentityReading,
    runner,
  );
  const skillSources = new SkillSources(
    sourceRecords,
    sourceReader,
    skills,
    events,
    ids,
    clock,
    agentTypes,
    agentTypesService,
    models.skillSourceRefs,
    models.registryPage,
    models.repositorySkills,
  );
  const floorLibrary = new FloorLibraryService(
    floors,
    agentTypes,
    staff,
    skills,
    skillSources,
    events,
    ids,
    models.floorLibrary,
    runner,
  );
  const floorData = new FakeFloorDataFolders();
  const toolProposalRecords = new InMemoryRepository<ToolProposal>(options.toolProposals ?? []);
  const installer = new FakeInstaller(models.installPlans);
  const toolInstalls = new ToolInstalls(
    installer,
    tools,
    models.installerOutput,
    models.toolVersionTexts,
    mock<AccountDetails>({ account: () => ({ home: '/home/you', user: 'you' }) }),
    officeSecrets,
  );
  const toolProposals = new ToolProposalsService(
    toolProposalRecords,
    installer,
    models.toolCatalogue,
    models.toolNames,
    models.packageIds,
    models.lookAlikes,
    models.proposedPlans,
    models.storedToolProposals,
    models.toolProposalStates,
    journal,
    ids,
    events,
    clock,
    mock<ProposalLog>({ dropped: () => undefined }),
    models.toolDecisionMessages,
    tasksService,
    toolInstalls,
    new TestedInstalls(),
    toolFinder,
  );
  const floorsService = new FloorsService(
    floors,
    staff,
    journal,
    runner,
    folderInspector,
    worktrees,
    notices,
    ids,
    clock,
    folderRemover,
    mock<OfficeDataFolder>({ root: '/home/you/.cubo' }),
    models.floorRules,
    models.staffingPolicies,
    models.floorDial,
    models.folderDeletion,
    models.folderAccess,
    scripts,
    toolProposals,
    spec,
    specChanges,
    floorData,
    notices,
    floorLibrary,
    usage,
    lead,
    harnessFolders,
  );
  const interview = new FloorInterview(
    floors,
    new NodeWorkspaceFiles(models.files),
    agentTypes,
    oracle,
    folderInspector,
    floorsService,
    staffService,
    tasksService,
    repeats,
    notebook,
    spec,
    playbookLibrary,
    settingsProvider,
    notices,
    clock,
    models.interview,
    models.playbookRules,
    models.folderAccess,
    models.autonomy,
    new PlainTexts(),
  );
  const settingsStore = new InMemorySettingsStore();
  const settingsService = new SettingsService(settingsStore, notices, models.settingsRules);
  const harnessesService = new HarnessesService(
    harnesses,
    agentTypes,
    runtime,
    notices,
    ids,
    clock,
    settingsProvider,
    models.harnessRules,
    models.agentTypeRules,
  );
  const director = new FloorDirector(
    lead,
    floors,
    staff,
    journal,
    tasksService,
    clock,
    models.leadWatch,
    models.taskLifecycle,
    taskCardBoard,
    models.taskCards,
    models.taskOverlaps,
    spec,
    specChanges,
    models.specChangeText,
  );
  const browserEngines = new FakeBrowserEngines();
  const browsers = new FloorBrowsers(
    floors,
    browserEngines,
    events,
    ids,
    clock,
    dataFolder,
    models.browser,
  );
  const testBrowsers = new FakeTestBrowsers();
  const testBrowserWatches = new TaskBrowserWatches(testBrowsers);
  const chatRecords = new InMemoryRepository<FloorChat>(options.chats ?? []);
  const chatTranscripts = new InMemoryTranscriptStore();
  const chats = new FloorChats(
    chatRecords,
    floors,
    staff,
    agentTypes,
    harnesses,
    journal,
    new ChatTranscriptBook(chatTranscripts, events, clock, ids, models.transcript),
    runtime,
    mock<SettingsService>(settingsProvider),
    events,
    ids,
    clock,
    usage,
    new TaskPrompts(models.playbookRules),
    models.floorChatText,
    models.floorChatPersona,
    models.permissionPolicy,
    models.harnessRules,
    new ChatContexts(models.compaction),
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
    ids,
    clock,
    models.connectorRules,
  );
  const workshopFolders = new FakeWorkshopFolders();
  const workshops = new Workshops(
    workshopFolders,
    new OfficeWorkshopLibrary(
      agentTypes,
      agentTypesService,
      skills,
      rules,
      playbookLibrary,
      connectors,
      harnessesService,
      models.workshopRules,
      models.connectorRules,
      models.harnessRules,
      models.manifestText,
      models.officeTools,
    ),
    harnesses,
    runtime,
    mock<SettingsService>(settingsProvider),
    new WorkshopTranscriptBook(
      new InMemoryTranscriptStore(),
      events,
      clock,
      ids,
      models.transcript,
    ),
    events,
    ids,
    clock,
    new TaskPrompts(models.playbookRules),
    models.floorChatText,
    models.workshopRules,
    new WorkshopContexts(models.compaction),
    new WrittenOutTexts(),
  );
  const visitors = new VisitorsService(
    floors,
    staff,
    agentTypes,
    harnesses,
    runtime,
    new OfficeSessions(journal, chats),
    tasksService,
    events,
    clock,
    settingsProvider,
    models.visitors,
    models.agentTypeRules,
  );
  const typeSeeds = new InMemoryRepository<Identified>(options.typeSeeds ?? []);
  const bootstrap = new OfficeBootstrap(
    harnesses,
    agentTypes,
    typeSeeds,
    new AgentTypeMoves(
      staff,
      floors,
      tasks,
      ruleRecords,
      connectorRecords,
      playbookRecords,
      models.typeMover,
    ),
    models.builtInAgentTypes,
  );
  const machine = new FakeMachine();
  const slotWatch = new SlotWatch(
    journal,
    settingsProvider,
    machine,
    models.slots,
    models.staffing,
  );
  const speechModel = new FakeSpeechModel();
  return {
    addresses,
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
    speech: new SpeechService(speechModel, models.wav),
    appFolders,
    appCommands,
    playbooks,
    playbookLibrary,
    playbookRecords,
    stamps,
    notebook,
    notebookRecords,
    spec,
    specRecords,
    specChanges,
    specChangeRecords,
    scripts,
    scriptRecords,
    scriptFiles,
    toolProposals,
    toolProposalRecords,
    installer,
    tools,
    toolFinder,
    toolVersions,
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
    skillAdvisor: new SkillAdvisor(oracle, skills, models.skillAdvice),
    folderSkills: new FolderSkills(
      floors,
      new NodeWorkspaceFiles(models.files),
      new InMemoryRepository<MaterializedSet>(),
      models.folderAgentTypeFormat,
      models.skillFiles,
    ),
    temporaryStaff: new TemporaryStaff(
      agentTypes,
      staff,
      journal,
      staffService,
      skills,
      settingsProvider,
      ids,
      events,
      models.temporaryAgentType,
      models.taskLifecycle,
      reservations,
    ),
    skillRecords,
    repeats,
    automations,
    eventSources,
    eventProposals,
    eventProposalRecords,
    eventSourceRecords,
    eventSourceSecrets,
    eventLogRecords,
    eventSecrets,
    officeSecrets,
    eventHistory,
    eventRounds,
    eventIntake,
    eventRateLimits,
    repeatModel: models.repeat,
    eventBlock: models.eventBlock,
    eventFilter: models.eventFilter,
    eventPayload: models.eventPayload,
    eventSignature,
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
    taskCardBoard,
    opened,
    attachments,
    grants,
    worktrees,
    checkpoints,
    copies,
    rewind,
    fresh,
    floorsService,
    clearedLibraries,
    harnessFolders,
    floorData,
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
    peopleLeaving,
    tasksService,
    oracleRuntime,
    oracle,
    scratch,
    staffing,
    reservations,
    names,
    teamwork,
    reader,
  };
}

/** The office's own question gets this answer from its model. */
export async function answerOracle(
  office: ReturnType<typeof testOffice>,
  answer: string,
): Promise<void> {
  await flush();
  // The director's briefing reads the floor's files first, so its question may open a moment later.
  await vi.waitFor(() => {
    if (office.oracleRuntime.sessions.length === 0) throw new Error('the oracle asked nothing yet');
  });
  const session = office.oracleRuntime.lastSession;
  session.emit({ type: 'message', role: 'agent', text: answer });
  session.finishTurn();
  await flush();
}
