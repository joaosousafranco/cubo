import type {
  PlanItem,
  SelectOption,
  SessionControls,
  TaskDoing,
  ToolKind,
  Usage,
} from '../kernel/AgentActivity';
import type { AppCommand, AppGrants, AppRun, AppStateMark } from '../kernel/Apps';
import type { AutomationRound, AutomationTrigger, OfficeHours } from '../kernel/Automations';
import type {
  ActionKind,
  AutonomyLevel,
  AutonomyLevels,
  AutonomyPreset,
  FloorAutonomy,
} from '../kernel/Autonomy';
import type { CommandRefusal } from '../kernel/CommandRefusal';
import type {
  CompactionRecord,
  CompactionSettings,
  HarnessCompaction,
  SessionCommand,
} from '../kernel/Compaction';
import type {
  ConnectorKind,
  ConnectorOperation,
  ConnectorSignIn,
  WritePolicy,
} from '../kernel/Connectors';
import type { DepartmentColor } from '../kernel/DepartmentColor';
import type { DesignKind, DesignVote, MockupLink } from '../kernel/Designs';
import type {
  EventSourceView,
  EventTrigger,
  EventTriggerProposalView,
} from '../kernel/EventSources';
import type { FolderAccessQuestion } from '../kernel/FolderAccess';
import type { FloorInterview } from '../kernel/Interview';
import type { ScriptScope, ScriptSource } from '../kernel/KeptScripts';
import type { LeadEntry, LeadSeat } from '../kernel/Lead';
import type { LibraryProposal } from '../kernel/LibraryProposals';
import type { Look } from '../kernel/Look';
import type { TierMap } from '../kernel/Models';
import type { EntrySource, NotebookKind } from '../kernel/Notebook';
import type { OfficeToolName } from '../kernel/OfficeTools';
import type {
  PlaybookFloors,
  PlaybookRecord,
  PlaybookStep,
  TaskPlaybook,
} from '../kernel/Playbooks';
import type { Preferences } from '../kernel/Preferences';
import type { DeliveryReport, TaskOutcome } from '../kernel/Review';
import type { TaskRace, TurnCheckpoint } from '../kernel/Rewind';
import type { PermissionReview } from '../kernel/RuleReview';
import type { LimitTarget, RuleKind, SentenceOutcome } from '../kernel/Rules';
import type { RunMode } from '../kernel/RunMode';
import type { SourceSync } from '../kernel/SourceSync';
import type { SpecCapabilityView, SpecChangeView } from '../kernel/Spec';
import type { TeamworkMode } from '../kernel/Teamwork';
import type { PromptCache } from '../kernel/Tokens';
import type { ToolProposalView, ToolsSnapshot } from '../kernel/ToolsForScripts';
import type { WorkshopKind, WorkshopSecretField } from '../kernel/Workshops';
import type { FailureView } from './Commands';
import type { Notice } from './Notices';

export type DepartmentView = {
  readonly id: string;
  readonly name: string;
  readonly color: DepartmentColor;
  readonly defaultAgentTypeId?: string;
  /** The floor director's own department: nobody is hired into it. */
  readonly director?: true;
};

export type FloorView = {
  readonly id: string;
  /** Where the floor stands in the lift once the user moved a floor; the snapshot lists the floors in lift order. */
  readonly position?: number;
  /** Tokens the floor's turns took today. */
  readonly tokensToday?: number;
  readonly name: string;
  readonly path: string;
  readonly departments: readonly DepartmentView[];
  readonly createdAt: string;
  /** A git floor: each task works in a worktree of its own, from this branch. */
  readonly git?: { readonly baseBranch?: string };
  /** The floor's own staffing; what it leaves out follows the office. */
  readonly staffing?: {
    readonly autoHire?: boolean;
    /** @deprecated Stored by earlier offices and no longer used: people leave when their last task closes. */
    readonly release?: boolean;
    /** @deprecated Stored by earlier offices and no longer used: people leave when their last task closes. */
    readonly releaseAfterHours?: number;
  };
  /** The floor's autonomy dial; left out, the office's default run mode decides. */
  readonly autonomy?: FloorAutonomy;
  /** A preset for every agent of a type on this floor, ahead of the floor's dial. */
  readonly typeDials?: Readonly<Record<string, AutonomyPreset>>;
  /** The person at the head desk: hands out the work, answers questions first, proposes rules. */
  readonly lead?: LeadSeat;
  /** The onboarding interview: a new floor shows it until the user sets the floor up from it or skips it. */
  readonly interview?: FloorInterview;
  /** The office-wide agent types and skills the user removed from this floor's library. */
  readonly hiddenTypes?: readonly string[];
  readonly hiddenSkills?: readonly string[];
  /** The office also writes the floor's library into the project, for agents run outside it; left out, it does not. */
  readonly libraryInProject?: true;
};

export type StaffMemberView = {
  readonly id: string;
  readonly floorId: string;
  readonly departmentId: string;
  readonly name: string;
  readonly look: Look;
  readonly agentTypeId: string;
  readonly modelId?: string;
  /** How hard they think: an effort level of their model; left out, the harness's own. */
  readonly effort?: string;
  readonly notes: string;
  readonly hiredAt: string;
  readonly autoHired: boolean;
  /** @deprecated No longer sent: people leave when their last task closes. Removed in a later release. */
  readonly releaseAt?: string;
  /** Tokens their turns took today. */
  readonly tokensToday?: number;
};

export type AgentTypeView = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly instructions: string;
  /** The harness its people run on: its own, or the office's when it runs on any. */
  readonly harnessId: string;
  /** True: it picks no harness of its own, so its people run on the office's, whichever that is. */
  readonly anyHarness?: boolean;
  readonly defaultRunMode: RunMode;
  readonly builtIn: boolean;
  /** The office's own, kept out of the library and the hire lists; nobody changes or removes it. */
  readonly hidden?: boolean;
  readonly model?: string;
  /** The effort its new hires get; left out, the harness's own. */
  readonly effort?: string;
  /** The office tools it was given; the defaults (`officeToolsOf`) when left out. */
  readonly tools?: readonly OfficeToolName[];
  /** The library's skills its people use, by id. */
  readonly skills?: readonly string[];
  /** Its work repeats: its people are told how to schedule it. */
  readonly recurrent?: boolean;
  /** For one task only (skills only): hidden from the type lists, gone when the task closes. */
  readonly temporary?: boolean;
  /** False: its people may not write files. */
  readonly mayWrite?: boolean;
  /** False: its people may not run commands. */
  readonly mayRun?: boolean;
  /** The floor whose library it belongs to; left out, every floor has it. */
  readonly floorId?: string;
  /** The registry (a skill source's id) it comes from: read-only, changed only by a sync. */
  readonly registry?: string;
  /** A registry's type: the floors its registry is on; left out, every floor. */
  readonly floors?: readonly string[];
};

/** A skill a floor's folder keeps (`.claude/skills/<id>/SKILL.md` and the like): read-only in the office. */
export type FolderSkillView = Pick<SkillView, 'id' | 'description' | 'userInvocable'> & {
  readonly text: string;
  readonly path: string;
};

/** An agent a floor's folder defines for its harnesses, shown read-only. */
export type FolderAgentTypeView = {
  readonly id: string;
  readonly description: string;
  readonly model?: string;
  readonly instructions: string;
  readonly path: string;
};

/**
 * Where the library installs skills from: a registry site's page or a git repository. A git repository is also a
 * registry the office syncs, whose skills and types come into the library read-only on the floors it is on.
 */
export type SkillSourceView = {
  readonly id: string;
  readonly kind: 'registry' | 'git';
  readonly url: string;
  readonly name?: string;
  /** The commit, tag or branch it is pinned to. */
  readonly ref?: string;
  readonly syncAtStart?: boolean;
  /** The floors it is on; left out, every floor. */
  readonly floors?: readonly string[];
  readonly sync?: SourceSync;
};

/** A skill a source offers, as `skillSources.browse` answers. */
export type SourceSkillView = {
  readonly name: string;
  readonly description: string;
  /** The registry's `owner/repo`, or the folder of its SKILL.md in the repository. */
  readonly origin: string;
  readonly ref: string;
  /** The other files of its folder, which come along when it is installed. */
  readonly files: number;
  readonly installed: boolean;
  /** An agent type a repository keeps (its AGENT.md), installed as an agent type; left out for a skill. */
  readonly kind?: 'agentType';
};

/** A playbook of the library, with how it did on the tasks that followed it. */
export type PlaybookView = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly floors: PlaybookFloors;
  readonly sendBack: number;
  readonly steps: readonly PlaybookStep[];
  /** The whole PLAYBOOK.md. */
  readonly text: string;
  readonly builtIn: boolean;
  readonly record: PlaybookRecord;
};

/** A skill in the office library: its SKILL.md and what its frontmatter says. */
/** A workshop: an agent writing an agent type, a skill, a guard rail or a playbook with the user. */
export type WorkshopView = {
  readonly id: string;
  readonly kind: WorkshopKind;
  readonly title: string;
  readonly startedAt: string;
  readonly working: boolean;
  readonly floorId?: string;
  /** What it changes: an agent type's, a skill's, a playbook's, a connection's or a harness's id. */
  readonly targetId?: string;
  /** The file it started from, when it changes something. */
  readonly base?: string;
  /** What the agent has written so far. */
  readonly draft?: string;
  /** The question its agent waits on the user to pick an answer for. */
  readonly question?: PermissionRequestView /** Its session's context, as its agent last reported it. */;
  readonly usage?: Usage;
  /** The office is compacting its session's context. */
  readonly compacting?: true;
  /** The office's latest compactions of its context, the newest last. */
  readonly compactions?: readonly CompactionRecord[];
  /** Saving its draft keeps a rule that lets through any request with a title: the screen says so. */
  readonly coversByTitle?: true;
  /** The values its draft needs the user to type when they save (never the values themselves). */
  readonly secretFields?: readonly WorkshopSecretField[];
};

export type SkillView = {
  readonly id: string;
  readonly description: string;
  readonly userInvocable: boolean;
  readonly builtIn: boolean;
  /** The floors whose library has it; left out, every floor has it. */
  readonly floors?: readonly string[];
  /** The registry (a skill source's id) it comes from: read-only, changed only by a sync. */
  readonly registry?: string;
  /** The other files of its folder, by path, with their length; `skills.file` reads one; `skills.text` reads its own text. */
  readonly files?: readonly { readonly path: string; readonly size: number }[];
};

/** An agent type a task proposed, waiting for you to keep or drop it; the library and hire lists never show it. */
export type AgentTypeProposalView = AgentTypeView & { readonly proposal: LibraryProposal };

/** A skill a task proposed, waiting for you to keep or drop it; the library never shows it. It keeps its text, because the review packet shows it up front. */
export type SkillProposalView = SkillView & {
  readonly text: string;
  readonly proposal: LibraryProposal;
};

export type HarnessLaunchView =
  | { readonly kind: 'bundled'; readonly entry: string }
  | { readonly kind: 'command'; readonly command: string; readonly args: readonly string[] };

export type HarnessProbeView = {
  readonly agentName: string;
  readonly agentVersion?: string;
  readonly models: readonly SelectOption[];
  /** The effort levels its default model offers, when it lets you choose one. */
  readonly efforts?: readonly SelectOption[];
  readonly modes: readonly SelectOption[];
  readonly authMethods: readonly {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
  }[];
  readonly supportsResume: boolean;
  readonly needsSignIn: boolean;
  /** The slash commands it offered in a new session. */
  readonly commands?: readonly SessionCommand[];
  readonly probedAt: string;
};

export type HarnessView = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly launch: HarnessLaunchView;
  /** The names of the variables its agent starts with: their values never leave the office. */
  readonly envNames: readonly string[];
  readonly modeMap: Readonly<Partial<Record<RunMode, string>>>;
  readonly builtIn: boolean;
  readonly probe?: HarnessProbeView;
  readonly tierMap?: TierMap;
  /** How the office compacts its sessions; left out, with the command it advertises. */
  readonly compaction?: HarnessCompaction;
};

export type TaskStatusView =
  'queued' | 'starting' | 'working' | 'waiting' | 'idle' | 'stopped' | 'failed' | 'closed';

export type PermissionRequestView = {
  readonly id: string;
  readonly title: string;
  /** How many more characters the whole title has than the one here. */
  readonly titleCut?: number;
  readonly toolKind?: ToolKind;
  readonly detail?: string;
  /** Where the link an action on a page would follow really goes, as the office read it. */
  readonly linkAddress?: string;
  /** Where the form an action on a page would send is sent. */
  readonly formAddress?: string;
  /** The page an action is on an element of. */
  readonly pageAddress?: string;
  /** Part of what an action on a page would reach could not be read; for the card to say, and nothing else. */
  readonly pageUnread?: true;
  /** How many more characters the whole text has than the one here. */
  readonly detailCut?: number;
  /** Where in `detail` the left-out characters were, when they are not its end. */
  readonly detailCutAt?: number;
  /** Part of what it would do could not be read, so it is not all here. */
  readonly partlyUnread?: true;
  /** A typed rule has the card's title, and does not cover it: the agent asked under another one. */
  readonly otherTitle?: true;
  readonly options: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    /** The choice the agent recommends, on a question; nothing is picked for you. */
    readonly recommended?: boolean;
  }[];
  readonly requestedAt: string;
  /** The agent asks you to pick one of the options; not a permission. */
  readonly question?: boolean;
  /** The office asks what to do about paths of the floor's folder it may not use; its options are the office's own. */
  readonly access?: FolderAccessQuestion;
  /** A plan to approve: allowing it approves the task's intended change to the floor's spec. */
  readonly planApproval?: true;
  /** “Always” is offered: a rule can cover this very request and no other. */
  readonly always?: true;
  /** A digest of all the office holds of the request: two cards with one digest are the very same. */
  readonly digest?: string;
  /** The rule reviewer's check that made the request wait, with the sentence of the rule it named. */
  readonly review?: PermissionReview & { readonly rule?: string };
};

export type TaskView = {
  readonly id: string;
  readonly floorId: string;
  readonly staffId?: string;
  readonly agentTypeId: string;
  readonly harnessId: string;
  readonly title: string;
  readonly prompt: string;
  readonly runMode: RunMode;
  /** Levels of its floor's custom dial; left out, its run mode's preset. */
  readonly levels?: AutonomyLevels;
  /** It shows its plan before starting. */
  readonly planFirst?: boolean;
  /** Once its person is done, asks nothing and the checks pass, the office accepts the work without asking. */
  readonly finishOnItsOwn?: boolean;
  readonly status: TaskStatusView;
  readonly sessionId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly closedAt?: string;
  readonly turns: number;
  readonly pendingPermission?: PermissionRequestView;
  /** The rule reviewer is checking a request of the task's. */
  readonly checkingRules?: true;
  readonly queuedMessages: readonly string[];
  readonly plan: readonly PlanItem[];
  readonly usage?: Usage;
  /** The office is compacting its session's context. */
  readonly compacting?: true;
  /** The office's latest compactions of its context, the newest last. */
  readonly compactions?: readonly CompactionRecord[];
  /** Every turn's tokens added up, as its agent reported them. */
  readonly tokens?: number;
  /** The prompt cache over every turn: input read from it, of all the input sent. */
  readonly cache?: PromptCache;
  readonly controls?: SessionControls;
  /** When the office stopped the task by shutting down while it ran; gone once it starts again. */
  readonly interruptedAt?: string;
  /** When the person stopped the task by cancelling a question the office asked before it could start. */
  readonly cancelledAt?: string;
  readonly failure?: {
    readonly reason: 'authentication' | 'connection' | 'turn' | 'model';
    readonly message: string;
  };
  /** The task's own checkout, on a git floor. */
  readonly worktree?: {
    readonly repository: string;
    readonly path: string;
    readonly branch: string;
  };
  /** The task's own copy of the floor's folder, on a floor without git. */
  readonly copy?: { readonly taskId: string; readonly source: string; readonly path: string };
  /** On a floor without git, the task works in the floor's folder: its copy would be too large. */
  readonly inPlace?: true;
  /** A sub-task: part of this task, given to a colleague. */
  readonly parentTaskId?: string;
  /** A sub-task whose person the task's lead dismissed: they no longer belong to the task. */
  readonly dismissedAt?: string;
  /** When the user made the queued task the next to start, whatever its floor. */
  readonly prioritisedAt?: string;
  /** Started by this task's person when the office split the user's request into separate tasks. */
  readonly startedFrom?: string;
  /** The floor director who started this task for the user. */
  readonly givenByDirector?: { readonly staffId: string; readonly name: string };
  /**
   * The turn ended asking the user these questions, each with its short answers (none for an open question) and the one
   * the agent recommends, when it said so.
   */
  readonly needsReply?: readonly {
    readonly text: string;
    readonly options: readonly string[];
    readonly recommended?: string;
  }[];
  /** What its person is doing now, while it works. */
  readonly doing?: TaskDoing;
  /** The operation its person is on now, while it works, as their harness names it ("Edit src/cart.ts"). */
  readonly operation?: string;
  /** Its person decided to repeat it: the office sends the instruction back after each turn. */
  readonly repeat?: RepeatView;
  /** The turn ended with the work done: a packet waiting for the user's review. */
  readonly review?: ReviewView;
  /** A pull request the office follows until its branch reaches the base. */
  readonly following?: {
    readonly since: string;
    readonly url?: string;
    readonly report?: DeliveryReport;
  };
  /** How the work ended: delivered, kept as a branch, or dropped. */
  readonly outcome?: TaskOutcome;
  /** The playbook it follows: its steps, the one under way and what was done. */
  readonly playbook?: TaskPlaybook;
  /** The turns it can be rewound to: the files as each left them are kept. */
  readonly checkpoints?: readonly TurnCheckpoint[];
  /** One of a race's attempts at the same work. */
  readonly race?: TaskRace;
  /** What happened before a rewind, for the next session. */
  readonly recap?: string;
  /** It ran a round that an event started, so it is held to careful mode until the user starts it fresh. */
  readonly eventRound?: true;
  /** The user interrupted its last turn and sent nothing after: it waits for their message. Gone once a turn starts. */
  readonly turnInterrupted?: true;
  /** How often the user stepped in: a message, a steer, an answer, an interrupt, a rewind or a playbook gate. */
  readonly touches?: number;
  /** How often the user sent the work back from review. */
  readonly reviewRounds?: number;
  /** A session started outside the office that moved in as this task. */
  readonly movedIn?: true;
  /** The floor director's desk: their one conversation with the user, which stays open for as long as they are hired. */
  readonly desk?: true;
};

/** A review packet: the lead's summary and the checks the office ran on the work. */
export type ReviewView = {
  readonly since: string;
  readonly summary: string;
  readonly checks: readonly {
    readonly title: string;
    readonly command: string;
    readonly passed: boolean;
    readonly output: string;
    /** Why the office did not run it, when it refused. */
    readonly refused?: CommandRefusal;
  }[];
  /** Files the task and the floor both changed, that accepting the task's copy needs the user to pick a version of. */
  readonly conflicts?: readonly {
    readonly path: string;
    readonly kind: 'lines' | 'deleted' | 'whole';
  }[];
  /** Files another program holds, or that may not be written, which kept the task's copy from being accepted. */
  readonly locked?: readonly string[];
  /** Files the person's account may not write, with the fix for them. */
  readonly refused?: FolderAccessQuestion;
  /** The work changed no file and no spec, as the office read it: there is nothing to ship, only to read and close. */
  readonly answer?: true;
  /** Files nobody committed in the task's worktree: some named, `count` in all. Shipping commits them first, when asked. */
  readonly uncommitted?: { readonly paths: readonly string[]; readonly count: number };
  /** Merging the branch conflicted with the base (`into`) in `files`: it stays, to keep or to send back to resolve. */
  readonly mergeConflict?: { readonly into: string; readonly files: readonly string[] };
};

/** A task that repeats itself, as its person decided; the user can pause it, run it now or end it. */
export type RepeatView = {
  readonly instruction: string;
  readonly everySeconds: number;
  readonly paused: boolean;
  /** How many runs have started. */
  readonly runs: number;
  /** When the next run is due; left out while a turn runs or while paused. */
  readonly nextRunAt?: string;
  /** A shell command the office runs before each run, starting it only when what it prints changed. */
  readonly check?: string;
  /** What starts a round besides the schedule. */
  readonly trigger?: AutomationTrigger;
  /** Events that also start a round; while it is set, every round of the automation runs careful. */
  readonly onEvent?: EventTrigger;
  /** How many rounds events started. */
  readonly eventRuns?: number;
  /** When rounds may run. */
  readonly hours?: OfficeHours;
  /** How the last rounds went, newest last. */
  readonly rounds?: readonly AutomationRound[];
  readonly lastRunAt?: string;
};

export type SettingsView = {
  readonly maxWorking: number;
  readonly autoHire: boolean;
  readonly defaultRunMode: RunMode;
  readonly officeHarnessId: string;
  readonly teamwork: TeamworkMode;
  /** Whether a new task finishes on its own unless the user says otherwise as it starts. */
  readonly finishOnItsOwn: boolean;
  /** At what context size the office compacts a session, between turns and mid-turn. */
  readonly compaction: CompactionSettings;
  /** What the person chose in the app; a browser that has not chosen yet starts from these. */
  readonly preferences?: Preferences;
};

/** A shell running in a floor's folder, which the user and the floor's agents share. */
export type TerminalTabView = {
  readonly id: string;
  readonly floorId: string;
  readonly number: number;
  readonly title: string;
  readonly openedBy:
    | { readonly kind: 'you' }
    | { readonly kind: 'agent'; readonly taskId: string; readonly name: string };
  readonly status: 'running' | 'exited';
  readonly exitCode?: number;
  readonly createdAt: string;
};

/** A tab of a floor's browser, which the user watches in the dock and the floor's agents use. */
export type BrowserTabView = {
  readonly id: string;
  readonly floorId: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly openedBy:
    | { readonly kind: 'you' }
    | { readonly kind: 'agent'; readonly taskId: string; readonly name: string };
  /** A page of an agent's Playwright browser: its own test browser, or a run of the project's tests. */
  readonly from?: 'testBrowser' | 'testRun';
  readonly createdAt: string;
};

/** How work must be done: a limit the office enforces, a check that gates a step, or an instruction. */
export type RuleView = {
  readonly id: string;
  readonly kind: RuleKind;
  readonly title: string;
  readonly text: string;
  readonly limitOn?: LimitTarget;
  /** What a rule written as a sentence does. */
  readonly outcome?: SentenceOutcome;
  /** Left out: every floor. */
  readonly floorId?: string;
  /** Left out: every agent type. */
  readonly agentTypeId?: string;
  /** Left out: you. */
  readonly proposedBy?: { readonly name: string; readonly taskId?: string };
  readonly suggested?: boolean;
  readonly off?: boolean;
  /** An allow rule you typed, covering any request with its title; one without it needs confirming again. */
  readonly byTitle?: true;
  readonly builtIn: boolean;
  readonly createdAt: string;
};

/** Something a person did under your name, outside the office. */
export type ActingView = {
  readonly id: string;
  readonly floorId: string;
  readonly taskId: string;
  readonly taskTitle: string;
  readonly staffId?: string;
  readonly kind: ActionKind;
  readonly title: string;
  /** How many more characters the whole title has than the one here. */
  readonly titleCut?: number;
  readonly detail?: string;
  /** How many more characters the whole text has than the one here. */
  readonly detailCut?: number;
  /** Part of the request was not read, so the text is not all it did. */
  readonly partlyUnread?: true;
  readonly level: AutonomyLevel;
  readonly at: string;
};

/** A read-only conversation about a floor, without a task. */
export type FloorChatView = {
  readonly id: string;
  readonly floorId: string;
  readonly title: string;
  /** Someone the user asks from their card; a chat about the floor otherwise. */
  readonly staffId?: string;
  readonly startedAt: string;
  readonly updatedAt: string;
  /** Its agent is writing an answer. */
  readonly working: boolean /** Its session's context, as its agent last reported it. */;
  readonly usage?: Usage;
  /** The office is compacting its session's context. */
  readonly compacting?: true;
  /** The office's latest compactions of its context, the newest last. */
  readonly compactions?: readonly CompactionRecord[];
};

/** What a terminal tab printed so far; live output follows, numbered after `seq`. */
export type TerminalHistoryView = { readonly text: string; readonly seq: number };

export type OfficeSnapshot = {
  readonly floors: readonly FloorView[];
  readonly staff: readonly StaffMemberView[];
  readonly agentTypes: readonly AgentTypeView[];
  readonly harnesses: readonly HarnessView[];
  readonly tasks: readonly TaskView[];
  readonly settings: SettingsView;
  /** Newest first. */
  readonly notices: readonly Notice[];
  /** Oldest first. */
  readonly terminals: readonly TerminalTabView[];
  /** Oldest first. */
  readonly browserTabs: readonly BrowserTabView[];
  /** Newest first. */
  readonly floorChats: readonly FloorChatView[];
  /** The built-in ones first, then the others, oldest first. */
  readonly rules: readonly RuleView[];
  /** What was done as you, newest first. */
  readonly acting: readonly ActingView[];
  /** What the floors' leads did, newest first. */
  readonly leadLog: readonly LeadEntry[];
  /**
   * The build of the console the office serves; left out when it serves none. A tab that loaded another build reloads
   * itself, or offers to.
   */
  readonly buildId?: string;
  /**
   * The office checks requests against rules written as sentences, so the console shows them and what the rule reviewer
   * said. Left out, they are not in force.
   */
  readonly sentenceRules?: true;
  /** The office's connections, oldest first; never their sign-ins. */
  readonly connectors: readonly ConnectorView[];
  /** Where programs on this computer post events for the office, oldest first; never their secrets. */
  readonly eventSources: readonly EventSourceView[];
  /** What agents proposed for automations that start on events, waiting for the user, oldest first. */
  readonly eventTriggerProposals: readonly EventTriggerProposalView[];
  readonly skills: readonly SkillView[];
  /** The agent types tasks proposed, oldest first; none of them is in `agentTypes`. */
  readonly agentTypeProposals: readonly AgentTypeProposalView[];
  /** The skills tasks proposed, oldest first; none of them is in `skills`. */
  readonly skillProposals: readonly SkillProposalView[];
  /** The workshops writing something for the library; left out when there are none. */
  readonly workshops?: readonly WorkshopView[];
  /** By title. */
  readonly playbooks: readonly PlaybookView[];
  /** Every floor's notebook, oldest first: kept entries and proposals waiting for you. */
  readonly notebook: readonly NotebookEntryView[];
  /** Every floor's spec, newest first: kept capabilities and proposals waiting for you. */
  readonly spec: readonly SpecCapabilityView[];
  /** Every top-level task's intended change to its floor's spec. */
  readonly specChanges: readonly SpecChangeView[];
  /** Every floor's kept scripts and the proposals waiting for you, oldest first; never their text, which a read gives. */
  readonly scripts: readonly KeptScriptView[];
  /** The tools the office knows and which of them this computer has; names and versions only. */
  readonly tools: ToolsSnapshot;
  /** The tools agents asked to install, oldest first, and the ones declined on each floor. */
  readonly toolProposals: readonly ToolProposalView[];
  /** Oldest first. */
  readonly skillSources: readonly SkillSourceView[];
  /** The apps installed on the floors, by title; never their page, which `apps.page` gives. */
  readonly apps: readonly AppView[];
  /** Sessions started outside the office in a floor's folder, as last seen at its door; the latest first. */
  readonly visitors: readonly VisitorView[];
  /** The mock-ups and decks agents drew, oldest first; never their pages, which `designs.pages` gives. */
  readonly designs: readonly DesignView[];
};

/** A mock-up or a deck an agent drew, without its pages. */
export type DesignView = {
  readonly id: string;
  readonly floorId: string;
  readonly kind: DesignKind;
  readonly title: string;
  /** The task that drew it last: votes and feedback go there. */
  readonly taskId: string;
  readonly by: string;
  /** A mock-up's options, lettered; a deck has none. */
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly summary?: string;
    readonly screens: readonly { readonly id: string; readonly title: string }[];
  }[];
  /** A deck's slides; a mock-up has none. */
  readonly slides: readonly {
    readonly id: string;
    readonly title: string;
    readonly notes?: string;
    readonly mockup?: MockupLink;
  }[];
  readonly vote?: DesignVote;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A page of a design, by its key: the option and screen of a mock-up ("a/s1"), or a slide's id. */
export type DesignPage = { readonly key: string; readonly html: string };

/** A deck made into a file to save: its name, its type and its bytes in base64. */
export type DesignFile = {
  readonly fileName: string;
  readonly mimeType: string;
  readonly data: string;
};

/** A session one of a floor's harnesses keeps for its folder that the office did not start: read only, by the entrance. */
export type VisitorView = {
  readonly sessionId: string;
  readonly floorId: string;
  readonly harnessId: string;
  /** What the harness calls it: what it is doing. */
  readonly title?: string;
  readonly updatedAt?: string;
  /** Its harness can pick it up again, so it can move in as a task. */
  readonly canMoveIn: boolean;
};

/** What an app's folder offers, before it is installed: what the install screen asks the user to grant. */
export type AppPreview = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly page?: string;
  readonly lead?: string;
  /** The other agent types a command that starts its lead may hand work to; its own lead always may. */
  readonly leads?: readonly string[];
  readonly instructions: string;
  readonly commands: readonly AppCommand[];
};

/**
 * An app on a floor: what it may do, a mark of its live state, its last runs and the commands running now. The state
 * itself, of any size, is read with `apps.state`, so the snapshot every browser gets on every change stays small.
 */
export type AppView = AppPreview & {
  readonly id: string;
  /** The floor it was made on. */
  readonly floorId: string;
  /** On every floor: it runs, and keeps its state, on the floor it is used on. */
  readonly global?: boolean;
  readonly folder: string;
  readonly grants: AppGrants;
  /** Its state on its own floor: when its last state command printed it, and the first line. */
  readonly stateMark?: AppStateMark;
  /** Its state on each other floor, by floor id: a global app's. */
  readonly stateMarks?: Readonly<Record<string, AppStateMark>>;
  /** The floors whose wall it hangs on as a screen, by floor id. */
  readonly wallFloors?: readonly string[];
  readonly runs: readonly AppRun[];
  readonly running: readonly string[];
  readonly installedAt: string;
  readonly updatedAt: string;
};

/** Something a floor learned, or a proposal of one; flagged when no task used it for long or one of its files is gone. */
export type NotebookEntryView = {
  readonly id: string;
  readonly floorId: string;
  readonly kind: NotebookKind;
  readonly text: string;
  readonly paths: readonly string[];
  readonly source: EntrySource;
  readonly kept: boolean;
  readonly uses: number;
  readonly lastUsedAt?: string;
  readonly createdAt: string;
  readonly unused: boolean;
  readonly broken: boolean;
};

/** A script kept for later tasks, or a proposal of one; a kept one says where its file is and whether it is gone. */
export type KeptScriptView = {
  readonly id: string;
  readonly floorId: string;
  readonly scope: ScriptScope;
  readonly name: string;
  readonly file: string;
  readonly description: string;
  readonly usage: string;
  /** What it saves, in the words of the person who proposed it. */
  readonly saves?: string;
  /** The tools it uses, by name, as its proposer declared them. */
  readonly uses?: readonly string[];
  readonly source: ScriptSource;
  readonly kept: boolean;
  /** The kept script a proposal is a new version of. */
  readonly replaces?: string;
  /** A kept script's full path. */
  readonly path?: string;
  readonly missing: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A script's text, as the read of one gives it. */
export type ScriptText = { readonly text: string };

/** A connection to an MCP server or an API, as the office shows it: whether it holds a sign-in, never the sign-in. */
export type ConnectorView = {
  readonly id: string;
  readonly name: string;
  readonly kind: ConnectorKind;
  readonly address: string;
  readonly signIn: ConnectorSignIn;
  readonly writes: WritePolicy;
  /** The agent types that may use it; every type when there are none. */
  readonly agentTypeIds?: readonly string[];
  /** What it can do, reading first. */
  readonly operations: readonly ConnectorOperation[];
  /** Why the office could not look at what it can do, the last time it tried. */
  readonly problem?: string;
  readonly lastUsedAt?: string;
  readonly createdAt: string;
  readonly signedIn: boolean;
};

export type TaskOutcomeView = 'assigned' | 'hired' | 'queued';

/** A task the office started, and how it found its person. */
export type StartedTaskView = {
  readonly task: TaskView;
  readonly outcome: TaskOutcomeView;
  readonly staffName?: string;
};

/** What tasks.create returns: the task, the other leads' tasks, and the pieces that could not start. */
export type TaskStartView = StartedTaskView & {
  readonly also: readonly StartedTaskView[];
  readonly notStarted: readonly { readonly name: string; readonly failure: FailureView }[];
};

export type StaffingDecisionView =
  | { readonly kind: 'assign'; readonly staffId: string; readonly staffName: string }
  | {
      readonly kind: 'hire';
      readonly name: string;
      readonly departmentName: string;
      readonly newDepartment: boolean;
    }
  | { readonly kind: 'queue'; readonly staffId?: string; readonly staffName?: string };

/** What tasks.check returns: what staffing would do with a new task, with the numbers behind it. */
export type StaffingCheckView = {
  readonly agentTypeId: string;
  readonly decision: StaffingDecisionView;
  readonly ofType: number;
  readonly ofTypeWorking: number;
  readonly peopleWorking: number;
  readonly limit: number;
};
