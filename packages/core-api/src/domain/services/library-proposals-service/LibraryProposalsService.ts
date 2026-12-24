import {
  type LibraryProposal,
  MAX_SKILL_PROPOSALS,
  MAX_TYPE_PROPOSALS,
  type ProposalKind,
  SKILL_STAGING,
} from '@cubo/contract/kernel/LibraryProposals';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentManifest } from '../../models/AgentManifest';
import type { AgentType } from '../../models/AgentType';
import { InvalidAgentTypeFailure } from '../../models/InvalidAgentTypeFailure';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LibraryProposals } from '../../models/LibraryProposals';
import type { Skill, SkillFile } from '../../models/Skill';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkspaceFiles } from '../../ports/WorkspaceFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../task-terminal-access/TaskTerminalAccess';

/** Ends a wait on a change, whatever the change gave. */
const settled = (): void => undefined;

const SKILL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_ID = 64;
/** How deep in a staged skill's folder the office looks for files, and how many entries it looks at. */
const MAX_FOLDER_DEPTH = 4;
const MAX_FOLDER_ENTRIES = 200;

/** A type the office kept as proposed, and what it lowered of what the text asked for. */
export type ProposedType = {
  readonly agentType: AgentType;
  readonly capped: readonly string[];
};

type Failures = Failure;

/**
 * What agents propose for the library: a skill they wrote in their task's folder, or an agent type they describe. Both are
 * instructions other agents follow, so a proposal works only in the task that wrote it and its sub-tasks, never goes beyond
 * its author's own power, and reaches the library only when you keep it.
 */
@Injectable()
export class LibraryProposalsService {
  /** Proposals change one after another, so two at once never both pass a limit the other would fail. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly journal: TaskJournal,
    private readonly access: TaskTerminalAccess,
    private readonly workspace: WorkspaceFiles,
    private readonly skills: SkillLibrary,
    private readonly agentTypesService: AgentTypesService,
    private readonly agentTypes: AgentTypesRepository,
    private readonly staff: StaffRepository,
    private readonly staffService: StaffService,
    private readonly agentManifest: AgentManifest,
    private readonly proposals: LibraryProposals,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly events: OfficeEvents,
  ) {}

  /**
   * A person proposes the skill they wrote in `<SKILL_STAGING>/<id>/` in their task's folder: its SKILL.md, and the scripts,
   * references and templates beside it. It is read now, so what you keep is what they proposed.
   */
  proposeSkill(taskId: string, id: string, personName?: string): Promise<Result<Skill, Failures>> {
    return this.serial(() => this.proposeSkillNow(taskId, id.trim(), personName));
  }

  /** A person proposes an agent type, written as an AGENT.md. It is never more permissive than the person is. */
  proposeType(
    taskId: string,
    agentMd: string,
    personName?: string,
  ): Promise<Result<ProposedType, Failures>> {
    return this.serial(() => this.proposeTypeNow(taskId, agentMd, personName));
  }

  /** Keeps a proposal: it joins the library. A type brings the skills it names that were proposed with it. */
  keep(kind: ProposalKind, id: string): Promise<Result<void, Failures>> {
    return this.serial(() => (kind === 'skill' ? this.keepSkill(id) : this.keepType(id)));
  }

  /** Drops a proposal. A type's idle people leave; one with someone working is refused. A skill a type still names is refused. */
  drop(kind: ProposalKind, id: string): Promise<Result<void, Failures>> {
    return this.serial(() => (kind === 'skill' ? this.dropSkill(id) : this.dropType(id)));
  }

  private async proposeSkillNow(
    taskId: string,
    id: string,
    personName: string | undefined,
  ): Promise<Result<Skill, Failures>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (this.proposedBy(taskId, this.skills.proposals()) >= MAX_SKILL_PROPOSALS) {
      return this.refuseSkill(`A task proposes at most ${MAX_SKILL_PROPOSALS} skills.`);
    }
    if (id.length > MAX_SKILL_ID || !SKILL_ID.test(id)) {
      return this.refuseSkill(
        `A skill's id is kebab-case, such as post-to-linkedin: write it in ${SKILL_STAGING}/<id>/SKILL.md in your folder.`,
      );
    }
    const seat = await this.access.seat(taskId);
    if (!seat) return Fail(new TaskNotFoundFailure(taskId));
    const folder = `${SKILL_STAGING}/${id}`;
    const [text, unreadable] = await this.readText(seat.cwd, `${folder}/SKILL.md`);
    if (unreadable) return Fail(unreadable);
    const [files, notFiles] = await this.readFolder(seat.cwd, folder);
    if (notFiles) return Fail(notFiles);
    const proposal = this.proposalOf(task, personName);
    const [skill, failure] = this.skills.add(text, task.floorId, files, proposal);
    if (failure) return Fail(failure);
    if (skill.id !== id) {
      await this.skills.remove(skill.id);
      return this.refuseSkill(
        `The name in ${folder}/SKILL.md is ${skill.id}, but its folder is ${id}: make them the same.`,
      );
    }
    return Ok(skill);
  }

  private async proposeTypeNow(
    taskId: string,
    agentMd: string,
    personName: string | undefined,
  ): Promise<Result<ProposedType, Failures>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    if (this.proposedBy(taskId, types) >= MAX_TYPE_PROPOSALS) {
      return this.refuseType(`A task proposes at most ${MAX_TYPE_PROPOSALS} agent types.`);
    }
    const [read, invalid] = this.agentManifest.parseAgentManifest(agentMd);
    if (invalid) return Fail(invalid);
    const title = read.title.trim();
    if (!title)
      return this.refuseType('An agent type needs a title: add title: to the frontmatter.');
    if (types.some((type) => type.title.toLowerCase() === title.toLowerCase())) {
      return this.refuseType(`An agent type called ${title} already exists. Choose another title.`);
    }
    const author = types.find((type) => type.id === task.agentTypeId);
    if (!author) return this.refuseType('Your own agent type is gone, so no type can be proposed.');
    const [, unknownSkill] = this.proposals.checkSkills(
      read.skills ?? [],
      [...this.skills.list(), ...this.skills.proposals()],
      task,
      this.journal.all(),
    );
    if (unknownSkill) return Fail(unknownSkill);
    const { input, capped } = this.proposals.cappedType(read, author);
    const [agentType, failure] = await this.agentTypesService.create(
      input,
      task.floorId,
      this.proposalOf(task, personName),
    );
    return failure ? Fail(failure) : Ok({ agentType, capped });
  }

  private async keepSkill(id: string): Promise<Result<void, Failures>> {
    const skill = this.skills.get(id);
    if (!skill?.proposal) return this.refuseSkill(`${id} is not a proposed skill.`);
    this.skills.keepProposal(id);
    await this.tidySkill(skill.id, skill.proposal.taskId);
    return Ok(undefined);
  }

  private async keepType(id: string): Promise<Result<void, Failures>> {
    const [type, getFailure] = await this.agentTypes.get(id);
    if (getFailure) return Fail(getFailure);
    if (!type?.proposal) return this.refuseType(`${id} is not a proposed agent type.`);
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    const taken = types.some(
      (other) =>
        other.id !== id &&
        !other.proposal &&
        other.title.toLowerCase() === type.title.toLowerCase(),
    );
    if (taken) {
      return this.refuseType(
        `An agent type called ${type.title} was kept meanwhile. Rename this one or drop it.`,
      );
    }
    for (const name of type.skills ?? []) {
      const skill = this.skills.get(name);
      if (!skill?.proposal) continue;
      this.skills.keepProposal(name);
      await this.tidySkill(skill.id, skill.proposal.taskId);
    }
    const { proposal: _proposal, ...kept } = type;
    const [, failure] = await this.agentTypes.save(kept);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  private async dropSkill(id: string): Promise<Result<void, Failures>> {
    const skill = this.skills.get(id);
    if (!skill?.proposal) return this.refuseSkill(`${id} is not a proposed skill.`);
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    const using = types.find((type) => type.proposal && type.skills?.includes(id));
    if (using) {
      return this.refuseSkill(
        `The proposed agent type ${using.title} uses ${id}. Drop that type first.`,
      );
    }
    const [, failure] = await this.skills.remove(id);
    if (failure) return Fail(failure);
    await this.tidySkill(skill.id, skill.proposal.taskId);
    return Ok(undefined);
  }

  private async dropType(id: string): Promise<Result<void, Failures>> {
    const [type, getFailure] = await this.agentTypes.get(id);
    if (getFailure) return Fail(getFailure);
    if (!type?.proposal) return this.refuseType(`${id} is not a proposed agent type.`);
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const people = everyone.filter((member) => member.agentTypeId === id);
    const open = this.journal.all().filter((task) => this.taskLifecycle.isOpen(task));
    const working = people.find((member) => open.some((task) => task.staffId === member.id));
    if (working || open.some((task) => task.agentTypeId === id)) {
      return this.refuseType(
        `Someone is still working as ${type.title}. Drop it when their work ends.`,
      );
    }
    for (const member of people) {
      const [, leaveFailure] = await this.staffService.leave(member, () => true);
      if (leaveFailure) return Fail(leaveFailure);
    }
    const [, failure] = await this.agentTypes.remove(id);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** The text of a file in the task's folder that is a file there, not a link to one elsewhere. */
  private async readText(cwd: string, path: string): Promise<Result<string, InvalidSkillFailure>> {
    const [resolved, gone] = await this.workspace.resolve(cwd, path);
    if (gone)
      return Fail(new InvalidSkillFailure(`The office cannot read ${path} in your folder.`));
    if (resolved !== path) {
      return Fail(
        new InvalidSkillFailure(
          `${path} must be a file in your folder, not a link to one elsewhere.`,
        ),
      );
    }
    const [content, unreadable] = await this.workspace.read(cwd, path);
    if (unreadable)
      return Fail(new InvalidSkillFailure(`The office cannot read ${path} in your folder.`));
    if (content.kind !== 'text')
      return Fail(new InvalidSkillFailure(`${path} must be a text file.`));
    return Ok(content.text);
  }

  /** The files of a staged skill's folder beside its SKILL.md; a link anywhere in it is refused. */
  private async readFolder(
    cwd: string,
    folder: string,
  ): Promise<Result<readonly SkillFile[], InvalidSkillFailure>> {
    const files: SkillFile[] = [];
    const pending: { readonly path: string; readonly depth: number }[] = [
      { path: folder, depth: 0 },
    ];
    let seen = 0;
    for (let next = pending.shift(); next; next = pending.shift()) {
      const [listing, failure] = await this.workspace.list(cwd, next.path);
      if (failure)
        return Fail(new InvalidSkillFailure(`The office cannot read ${next.path} in your folder.`));
      for (const entry of listing.entries) {
        seen += 1;
        if (seen > MAX_FOLDER_ENTRIES) {
          return Fail(
            new InvalidSkillFailure(
              `${folder} holds too many files: keep it to scripts, references and templates.`,
            ),
          );
        }
        const [kind, kindFailure] = await this.workspace.entryKind(cwd, entry.path);
        if (kindFailure)
          return Fail(
            new InvalidSkillFailure(`The office cannot read ${entry.path} in your folder.`),
          );
        if (kind === 'link') {
          return Fail(
            new InvalidSkillFailure(
              `${entry.path} is a link: a skill's folder holds only its own files.`,
            ),
          );
        }
        if (entry.kind === 'folder') {
          if (next.depth + 1 < MAX_FOLDER_DEPTH)
            pending.push({ path: entry.path, depth: next.depth + 1 });
          continue;
        }
        const path = entry.path.slice(folder.length + 1);
        if (path === 'SKILL.md') continue;
        const [text] = await this.readText(cwd, entry.path);
        if (text !== undefined) files.push({ path, text });
      }
    }
    return Ok(files);
  }

  /** Removes a skill's staged folder from its task's folder, when the task still has one; a link is left alone. */
  private async tidySkill(skillId: string, taskId: string): Promise<void> {
    const seat = await this.access.seat(taskId);
    if (!seat) return;
    const folder = `${SKILL_STAGING}/${skillId}`;
    const [kind] = await this.workspace.entryKind(seat.cwd, folder);
    if (kind === 'other') await this.workspace.remove(seat.cwd, folder);
  }

  private proposedBy(taskId: string, items: readonly { readonly proposal?: LibraryProposal }[]) {
    return items.filter((item) => item.proposal?.taskId === taskId).length;
  }

  private proposalOf(task: Task, personName: string | undefined): LibraryProposal {
    return {
      taskId: task.id,
      taskTitle: task.title,
      ...(personName ? { name: personName } : {}),
    };
  }

  private refuseSkill<T>(message: string): Result<T, InvalidSkillFailure> {
    return Fail(new InvalidSkillFailure(message));
  }

  private refuseType<T>(reason: string): Result<T, InvalidAgentTypeFailure> {
    return Fail(new InvalidAgentTypeFailure(reason));
  }

  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    // The next change waits for this one however it ends.
    this.queue = run.then(settled, settled);
    return run;
  }
}
