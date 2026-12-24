import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { ManifestInput } from './AgentManifest';
import type { AgentType } from './AgentType';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';
import type { Skill } from './Skill';
import type { Task } from './Task';

type TaskRef = Pick<Task, 'id' | 'parentTaskId'>;

/** A proposed type as the office keeps it, and what the office lowered of what the text asked for. */
export type CappedType = {
  readonly input: ManifestInput;
  /** What the text asked for beyond its author's own and was lowered, in words an agent reads. */
  readonly capped: readonly string[];
};

/**
 * The rules of what agents propose for the library: who sees a proposal, and how far a proposed agent type reaches. A
 * proposal is instructions other agents follow, so it is limited to its author's own power and to its own task tree.
 */
@Injectable()
export class LibraryProposals {
  constructor(private readonly officeTools: OfficeTools) {}

  /** Whether a task sees a proposal: what no task proposed, or what the task or one of its ancestors proposed. */
  visibleTo(
    proposal: LibraryProposal | undefined,
    task: TaskRef,
    tasks: readonly TaskRef[],
  ): boolean {
    if (!proposal) return true;
    const byId = new Map(tasks.map((one) => [one.id, one]));
    const seen = new Set<string>();
    for (
      let at: TaskRef | undefined = task;
      at && !seen.has(at.id);
      at = byId.get(at.parentTaskId ?? '')
    ) {
      if (at.id === proposal.taskId) return true;
      seen.add(at.id);
    }
    return false;
  }

  /**
   * A proposed type as it will be kept: never more permissive than the person who wrote it, on their harness, with their
   * model and effort unless it names others.
   */
  cappedType(input: ManifestInput, author: AgentType): CappedType {
    const capped: string[] = [];
    const mayWrite = this.within('may-write', input.mayWrite, author.mayWrite, capped);
    const mayRun = this.within('may-run', input.mayRun, author.mayRun, capped);
    const allowed = this.officeTools.officeToolsOf(author);
    const asked = this.officeTools.officeToolsOf({ id: '', builtIn: false, tools: input.tools });
    const tools = this.officeTools.chosenTools(asked.filter((tool) => allowed.includes(tool)));
    const lowered = asked.filter((tool) => !tools.includes(tool));
    if (lowered.length > 0)
      capped.push(`tools: ${this.officeTools.chosenTools(lowered).join(', ')}`);
    const { harnessId: _asked, ...rest } = input;
    return {
      input: {
        ...rest,
        ...(author.harnessId ? { harnessId: author.harnessId } : {}),
        model: input.model?.trim() || author.model || '',
        effort: input.effort?.trim() || author.effort || '',
        tools,
        mayWrite,
        mayRun,
      },
      capped,
    };
  }

  /** Every skill a proposed type names is in the library, kept or proposed in the author's own task tree. */
  checkSkills(
    names: readonly string[],
    library: readonly Skill[],
    task: TaskRef,
    tasks: readonly TaskRef[],
  ): Result<void, InvalidAgentTypeFailure> {
    const usable = library
      .filter((skill) => this.visibleTo(skill.proposal, task, tasks))
      .map((skill) => skill.id)
      .sort();
    const missing = names.find((name) => !usable.includes(name));
    if (missing === undefined) return Ok(undefined);
    const may =
      usable.length > 0
        ? `Skills you may name: ${usable.join(', ')}.`
        : 'There is no skill you may name.';
    return Fail(new InvalidAgentTypeFailure(`The skill ${missing} is not in the library. ${may}`));
  }

  private within(
    name: string,
    asked: boolean | undefined,
    author: boolean | undefined,
    capped: string[],
  ): boolean {
    if (author === false) {
      if (asked !== false) capped.push(name);
      return false;
    }
    return asked ?? true;
  }
}
