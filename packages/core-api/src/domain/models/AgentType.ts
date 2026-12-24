import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
import type { OfficeToolName } from '@cubo/contract/kernel/OfficeTools';
import type { RunMode } from '@cubo/contract/kernel/RunMode';

export type AgentType = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly instructions: string;
  /** The harness its people run on; left out, any harness: they run on the office's own. */
  readonly harnessId?: string;
  readonly defaultRunMode: RunMode;
  readonly builtIn: boolean;
  /** The office's own: left out of the library and the hire lists, and nobody changes or removes it. */
  readonly hidden?: boolean;
  /** The model people hired as this type get: a tier or a model's id. People already hired keep theirs. */
  readonly model?: string;
  /** The effort people hired as this type get: an effort level of their model. People already hired keep theirs. */
  readonly effort?: string;
  /** The office tools its people get from their next task; the defaults until it is given some. */
  readonly tools?: readonly OfficeToolName[];
  /** The library's skills its people use, by id. */
  readonly skills?: readonly string[];
  /** Its work is done again and again: its people learn to repeat a task on a schedule. */
  readonly recurrent?: boolean;
  /** Written for one task from the skills the user picked; it and its person leave when the task closes. */
  readonly temporary?: boolean;
  /** False: its people may not write, move or delete files; the office refuses when their harness asks. */
  readonly mayWrite?: boolean;
  /** False: its people may not run commands; the office refuses when their harness asks. */
  readonly mayRun?: boolean;
  /** The floor whose library it belongs to; left out, every floor has it (the built-ins and older types). */
  readonly floorId?: string;
  /** The registry it comes from: read-only in the office, changed only by a sync. */
  readonly registry?: string;
  /** A registry's type: the floors its registry is on; left out, every floor. */
  readonly floors?: readonly string[];
  /** A task wrote it: only that task and its sub-tasks use it, and it is in no list, until you keep it. */
  readonly proposal?: LibraryProposal;
};

export type AgentTypeInput = {
  /** Left out or blank, the title comes from the instructions. */
  readonly title?: string;
  readonly description?: string;
  readonly instructions?: string;
  /** Left out or blank, the type runs on any harness: the office's own. */
  readonly harnessId?: string;
  readonly defaultRunMode: RunMode;
  readonly model?: string;
  readonly effort?: string;
  /** Left out, a type keeps the tools it has. */
  readonly tools?: readonly OfficeToolName[];
  /** Left out, a type keeps the skills it has. */
  readonly skills?: readonly string[];
  /** Left out, a type keeps what it was. */
  readonly recurrent?: boolean;
  /** Left out, a type keeps what it may do. */
  readonly mayWrite?: boolean;
  readonly mayRun?: boolean;
};
