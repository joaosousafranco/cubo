import type {
  PlanItem,
  SessionControls,
  TaskDoing,
  ToolKind,
  Usage,
} from '@cubo/contract/kernel/AgentActivity';
import type { AutonomyLevels } from '@cubo/contract/kernel/Autonomy';
import type { CompactionRecord } from '@cubo/contract/kernel/Compaction';
import type { FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import type { TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import type { TaskRace, TurnCheckpoint } from '@cubo/contract/kernel/Rewind';
import type { PermissionReview } from '@cubo/contract/kernel/RuleReview';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import type { PromptCache } from '@cubo/contract/kernel/Tokens';
import type { Following, TaskOutcome, TaskReview } from './Review';
import type { TaskCopy } from './TaskCopy';
import type { TaskRepeat } from './TaskRepeat';
import type { ReplyQuestion } from './TurnReading';
import type { Worktree } from './Worktree';

export const MAX_TITLE_LENGTH = 80;

/** The title of the director's desk: the task they watch over the floor from and talk to the user in. */
export const DESK_TITLE = 'Watch over the floor';

/** The run mode of the director's desk: it routes the work and never builds it, so it never plans first. */
export const DESK_RUN_MODE: RunMode = 'manual';

export type TaskStatus =
  'queued' | 'starting' | 'working' | 'waiting' | 'idle' | 'stopped' | 'failed' | 'closed';

export type PermissionOptionKind = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';

export type PermissionOption = {
  readonly id: string;
  readonly name: string;
  readonly kind: PermissionOptionKind;
  /** The choice the agent's question recommends; set on one option of a question at most. */
  readonly recommended?: boolean;
};

/** What a harness adapter hands over: a request without the office's own marks, so an adapter cannot set them. */
export type AgentPermissionRequest = Omit<
  PermissionRequest,
  | 'requestedAt'
  | 'actionKind'
  | 'titleCut'
  | 'always'
  | 'digest'
  | 'review'
  | 'linkAddress'
  | 'formAddress'
  | 'pageAddress'
  | 'pageUnread'
> &
  CommandWords &
  Reported &
  CutText &
  NamedFiles & { readonly starts?: AskedCommand };

/** The text of a request whose card holds it cut: all of it, for the desk to show where it must be read whole. */
export type CutText = { readonly wholeDetail?: string };

/** What a request says of the files it names, apart from the list of them a card keeps. */
export type NamedFiles = {
  /** It names files and gives no location of its own: the limits read them; they alone never open a workshop's folder. */
  readonly unlocated?: true;
  /** The locations it gives, as sent: what “Always” matches. */
  readonly locations?: readonly string[];
  /** Where a move sends a file. */
  readonly destinations?: readonly string[];
};

/**
 * Where a request was filled in from its call's earlier reports, what it said itself, for the dial and the limits: a
 * harness's report never stands for the request's own words or kind unmarked.
 */
export type Reported = {
  /** The title and text as asked, when the reports changed either; `title` and `detail` are the filled ones. */
  readonly asAsked?: { readonly title: string; readonly detail?: string };
  /** The kind the reports gave, only when the request names none; `toolKind` stays the request's own. */
  readonly reportedKind?: ToolKind;
};

/**
 * The command a permission request names apart from its arguments, folder and environment, to tell it again when the
 * harness starts it in a terminal. Like the command's words, it is never stored or sent anywhere: it may hold secrets.
 */
export type AskedCommand = {
  readonly command: string;
  readonly args: readonly string[];
  /** Left out when the request names no folder. */
  readonly cwd?: string;
  /** Left out when the request names no environment. */
  readonly env?: Readonly<Record<string, string>>;
};

/**
 * What a request would run, as its harness says it. It is for matching against limits only: it is never stored, sent to
 * the console or told to another agent.
 */
export type CommandWords = {
  /** The command itself, never cut. Left out when the harness does not name it apart. */
  readonly command?: string;
  /** Every other text the tool call holds, except its description, each matched on its own. */
  readonly commandContext?: readonly string[];
  /**
   * On Windows, the command's lines without `^`, as `cmd.exe` runs them: the office-address check reads them, and
   * `commandContext` holds them for the limits.
   */
  readonly caretless?: readonly string[];
  /**
   * The command with its arguments, as the words the harness gave, still apart: the autonomy dial reads them as the line
   * they make. Not part of what the limits read.
   */
  readonly commandParts?: readonly (readonly string[])[];
  /** A title that only names a search or a read: the limits you wrote match it, the built-in ones do not. */
  readonly commandLabel?: string;
  /** The command is not a POSIX shell line: another shell runs it, or it was sent as a list. */
  readonly otherShell?: true;
};

export type PermissionRequest = {
  readonly id: string;
  readonly title: string;
  /** How many characters a card's title leaves out; set by the office as it puts the request on a card. */
  readonly titleCut?: number;
  readonly toolKind?: ToolKind;
  /**
   * The dial's row, when the office itself knows it: a connector write acts outside the office as the user. Set only by
   * office tools, never from what a harness sends, so the translation of an ACP request never carries it.
   */
  readonly actionKind?: 'outside';
  readonly detail?: string;
  /**
   * Where the link an action would follow really goes, apart from the text a page had a part in. Set only by the
   * office's own tools.
   */
  readonly linkAddress?: string;
  /** Where the form an action would send is sent, as `linkAddress` says where a link goes. */
  readonly formAddress?: string;
  /** The page an action is on an element of. */
  readonly pageAddress?: string;
  /** Part of what an action on a page would reach could not be read: a line on the card, which decides nothing. */
  readonly pageUnread?: true;
  /** How many characters the text leaves out, set where it is cut. */
  readonly detailCut?: number;
  /** Where in `detail` the left-out characters were, when they are not its end. */
  readonly detailCutAt?: number;
  /** Part of what it would do was too long or too deeply nested to read: it is never judged as the whole. */
  readonly partlyUnread?: true;
  /**
   * The rule reviewer's check of the request, with the sentence of the rule it named. Set by the office, for the person
   * alone: no agent and no floor director is told what is in it.
   */
  readonly review?: PermissionReview & { readonly rule?: string };
  /** A typed rule has the card's title, and does not cover it: the agent asked under another one. */
  readonly otherTitle?: true;
  /** The files it would touch, as the agent gave them. */
  readonly paths?: readonly string[];
  readonly options: readonly PermissionOption[];
  readonly requestedAt: string;
  /** Not a permission: the agent asks the user to pick one of the options. Always the user's to answer. */
  readonly question?: boolean;
  /** The office asks what to do about paths of the floor's folder it may not use, as it prepares the task's folder. */
  readonly access?: FolderAccessQuestion;
  /** Asked before the task's session opened: once answered, the task goes on starting. */
  readonly beforeSession?: true;
  /** A plan to approve: allowing it approves the task's intended change to the floor's spec. */
  readonly planApproval?: true;
  /** “Always” is offered: a rule can cover this very request and no other. Set by the office alone. */
  readonly always?: true;
  /** A digest of all the office holds of the request: two cards with one digest are the very same. */
  readonly digest?: string;
};

export type TaskFailureReason = 'authentication' | 'connection' | 'turn' | 'model';

export type TaskFailureInfo = {
  readonly reason: TaskFailureReason;
  readonly message: string;
};

export type Task = {
  readonly id: string;
  readonly floorId: string;
  /** Nobody yet: the task waits in the queue for the first person of its agent type to be free, or for a hire. */
  readonly staffId?: string;
  readonly agentTypeId: string;
  readonly harnessId: string;
  readonly title: string;
  readonly prompt: string;
  readonly runMode: RunMode;
  /** Levels of the floor's own dial, when it was custom as the task started; left out, its run mode's preset. */
  readonly levels?: AutonomyLevels;
  /** Whether it shows its plan before starting; left out, only in the plan run mode. */
  readonly planFirst?: boolean;
  /**
   * Once its person is done, asks nothing and the checks pass, the office accepts the work without asking the user;
   * left out, the user decides.
   */
  readonly finishOnItsOwn?: boolean;
  readonly status: TaskStatus;
  readonly sessionId?: string;
  /** The digest of the instructions its session last received, to tell on a resume whether they changed. */
  readonly instructionsDigest?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly closedAt?: string;
  readonly turns: number;
  readonly pendingPermission?: PermissionRequest;
  readonly queuedMessages: readonly string[];
  readonly plan: readonly PlanItem[];
  readonly usage?: Usage;
  /** Every turn's tokens added up, as its agent reported them. */
  readonly tokens?: number;
  /** The prompt cache over every turn: input read from it, of all the input sent. */
  readonly cache?: PromptCache;
  readonly controls?: SessionControls;
  readonly failure?: TaskFailureInfo;
  /** When the office stopped the task by shutting down while it ran: the user is offered to restart it. Gone once it starts. */
  readonly interruptedAt?: string;
  /** When the person stopped the task by cancelling a question the office asked before it could start. Gone once it starts. */
  readonly cancelledAt?: string;
  /** On a git floor: the task's own checkout, kept until the task closes. */
  readonly worktree?: Worktree;
  /** On a floor without git: the task's own copy of the floor's folder, kept until the task closes. */
  readonly copy?: TaskCopy;
  /** On a floor without git, a task works in the floor's folder when its copy would be too large. */
  readonly inPlace?: true;
  /** A sub-task: part of this task, given to a colleague. It works in that task's folder and reports back to it. */
  readonly parentTaskId?: string;
  /**
   * A sub-task whose person the task's lead dismissed: they no longer belong to the task, and leave the floor unless other
   * work holds them. Until then a helper keeps their desk while the task is open, even after their part reported.
   */
  readonly dismissedAt?: string;
  /** When the user made the queued task the next to start, whatever its floor; gone once it starts. */
  readonly prioritisedAt?: string;
  /** A task of the user's own that another task's person started, when the office split the user's request. */
  readonly startedFrom?: string;
  /** The app whose lead this task was handed to: its tokens count against the app on the Usage page. */
  readonly startedByApp?: string;
  /** The floor director who started this task for the user, from what the user told them. */
  readonly givenByDirector?: { readonly staffId: string; readonly name: string };
  /**
   * The floor director's desk: their one conversation with the user, which gets the office's notices too. Nobody closes,
   * stops or drops it by hand while they direct the floor; it closes when they are fired.
   */
  readonly desk?: true;
  /** The turn ended asking the user: the questions the office read in the reply. The next turn clears them. */
  readonly needsReply?: readonly ReplyQuestion[];
  /** What its person is doing now, while it works: typing, reading, running a command, in a browser, thinking. */
  readonly doing?: TaskDoing;
  /** The operation its person is on now, while it works, as their harness names its latest tool call. */
  readonly operation?: string;
  /** The office is compacting its session's context. */
  readonly compacting?: true;
  /** The rule reviewer is checking a request of the task's. */
  readonly checkingRules?: true;
  /** The office's latest compactions of its context, the newest last. */
  readonly compactions?: readonly CompactionRecord[];
  /** Set when its person decided to repeat it: the office sends the instruction back after each turn. */
  readonly repeat?: TaskRepeat;
  /**
   * Set once a round that started on an event ran, and kept until the user starts the task fresh: event text stays in its
   * conversation, so the permission policy holds the task, and the tasks it starts, to careful mode whatever happens to its
   * repeat or trigger.
   */
  readonly eventRound?: true;
  /** The turn ended with the work done: a packet for the user to review. The next turn, or closing, clears it. */
  readonly review?: TaskReview;
  /** A pull request the office follows until its branch reaches the base. */
  readonly following?: Following;
  /** How the work ended, once it did: delivered, kept as a branch, or dropped. */
  readonly outcome?: TaskOutcome;
  /** The playbook it follows: its steps, the one under way and what was done. */
  readonly playbook?: TaskPlaybook;
  /** The files as each turn left them, to rewind to; the oldest first. */
  readonly checkpoints?: readonly TurnCheckpoint[];
  /** One of a race's attempts at the same work, each in its own worktree. */
  readonly race?: TaskRace;
  /** What happened before a rewind, for the next session to start from: the old one heard more. */
  readonly recap?: string;
  /** The user interrupted its last turn and sent nothing after: it waits for their message. Gone once a turn starts. */
  readonly turnInterrupted?: true;
  /** How often the user stepped in: a message, a steer, an answer, an interrupt, a rewind or a playbook gate. */
  readonly touches?: number;
  /** How often the user sent the work back from review. */
  readonly reviewRounds?: number;
  /** A session started outside the office moved in as this task: it keeps working in the floor's folder, where it began. */
  readonly movedIn?: true;
};
