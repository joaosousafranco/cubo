import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { chosenTools, type OfficeToolName } from '#shared/kernel/OfficeTools';
import type { RunMode } from '#shared/kernel/RunMode';

import { InvalidAgentTypeFailure } from './failures/InvalidAgentTypeFailure';
import { fallbackTitle, MAX_TYPE_TITLE } from './TypeIdentity';

export type AgentType = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly instructions: string;
  /** The harness its people run on; left out, any harness: they run on the office's own. */
  readonly harnessId?: string;
  readonly defaultRunMode: RunMode;
  readonly builtIn: boolean;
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

export function createAgentType(
  id: string,
  input: AgentTypeInput,
  floorId?: string,
): Result<AgentType, InvalidAgentTypeFailure> {
  const [valid, failure] = validInput(input);
  if (failure) {
    return Fail(failure);
  }
  return Ok({ id, ...valid, builtIn: false, ...(floorId ? { floorId } : {}) });
}

export function updateAgentType(type: AgentType, input: AgentTypeInput): Result<AgentType, InvalidAgentTypeFailure> {
  const [valid, failure] = validInput(input);
  if (failure) {
    return Fail(failure);
  }
  const { model: _old, effort: _effort, harnessId: _harness, ...rest } = type;
  return Ok({ ...rest, ...valid });
}

function validInput(input: AgentTypeInput): Result<Omit<AgentType, 'id' | 'builtIn'>, InvalidAgentTypeFailure> {
  const instructions = input.instructions?.trim() ?? '';
  const given = input.title?.trim() ?? '';
  if (given.length === 0 && instructions.length === 0) {
    return Fail(new InvalidAgentTypeFailure('An agent type needs a title or instructions.'));
  }
  const title = given || fallbackTitle(instructions);
  if (title.length > MAX_TYPE_TITLE) {
    return Fail(new InvalidAgentTypeFailure(`An agent type needs a title of 1 to ${MAX_TYPE_TITLE} characters.`));
  }
  const model = input.model?.trim();
  const effort = input.effort?.trim();
  const harnessId = input.harnessId?.trim();
  return Ok({
    title,
    description: input.description?.trim() ?? '',
    instructions,
    ...(harnessId ? { harnessId } : {}),
    defaultRunMode: input.defaultRunMode,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(input.tools ? { tools: chosenTools(input.tools) } : {}),
    ...(input.recurrent === undefined ? {} : { recurrent: input.recurrent }),
    ...(input.mayWrite === undefined ? {} : { mayWrite: input.mayWrite }),
    ...(input.mayRun === undefined ? {} : { mayRun: input.mayRun }),
    ...(input.skills ? { skills: [...new Set(input.skills.map((id) => id.trim()).filter(Boolean))] } : {}),
  });
}

/** The harness a type's people run on: the type's own, else the office's. */
export function harnessIdOf(type: Pick<AgentType, 'harnessId'>, officeHarnessId: string): string {
  return type.harnessId ?? officeHarnessId;
}

export function initialsOf(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}
