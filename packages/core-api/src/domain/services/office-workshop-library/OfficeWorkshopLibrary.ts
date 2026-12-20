// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ManifestText } from '@cubo/contract/kernel/ManifestText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import type { WorkshopKind } from '@cubo/contract/kernel/Workshops';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { WorkshopSaveOptions } from '../../models/Workshop';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopRules } from '../../models/WorkshopRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

/**
 * The library workshops work on: an agent type is read and saved as its AGENT.md, a skill as its SKILL.md, a playbook as
 * its PLAYBOOK.md, a new guard rail as a RULE.md. Guard rails are changed on their own page, so a workshop only writes
 * new ones; playbooks belong to the whole office, so a workshop's floor does not apply to them.
 */
@Injectable()
export class OfficeWorkshopLibrary {
  constructor(
    private readonly agentTypes: AgentTypesRepository,
    private readonly agentTypesService: AgentTypesService,
    private readonly skills: SkillLibrary,
    private readonly rules: RulesService,
    private readonly playbooks: PlaybookLibrary,
    private readonly workshopRules: WorkshopRules,
    private readonly manifestText: ManifestText,
    private readonly officeTools: OfficeTools,
  ) {}

  /** The file of the agent type, skill or playbook a workshop changes. */
  async read(kind: WorkshopKind, targetId: string): Promise<Result<string, Failure>> {
    if (kind === 'playbook') {
      const playbook = this.playbooks.get(targetId);
      return playbook ? Ok(playbook.text) : Fail(new PlaybookNotFoundFailure(targetId));
    }
    if (kind === 'skill') {
      const skill = this.skills.get(targetId);
      return skill ? Ok(skill.text) : Fail(new SkillNotFoundFailure(targetId));
    }
    if (kind === 'rule') return Fail(new RuleNotFoundFailure(targetId));
    const [type, failure] = await this.agentTypes.get(targetId);
    if (failure) return Fail(failure);
    if (!type || type.temporary || type.hidden) return Fail(new AgentTypeNotFoundFailure(targetId));
    return Ok(
      this.manifestText.manifestOf({ ...type, tools: this.officeTools.officeToolsOf(type) }),
    );
  }

  /** Saves a draft: the thing it changes, or a new one on the floor (every floor without one). */
  async save(
    kind: WorkshopKind,
    text: string,
    { targetId, floorId }: WorkshopSaveOptions = {},
  ): Promise<Result<{ id: string }, Failure>> {
    if (kind === 'agentType')
      return this.settled(await this.agentTypesService.saveManifest(text, targetId, floorId));
    if (kind === 'skill') {
      return this.settled(
        targetId ? this.skills.update(targetId, text) : this.skills.add(text, floorId),
      );
    }
    if (kind === 'playbook') {
      return this.settled(
        targetId ? await this.playbooks.update(targetId, text) : await this.playbooks.add(text),
      );
    }
    const [draft, invalid] = this.workshopRules.parseRuleDraft(text);
    if (invalid) return Fail(invalid);
    return this.settled(await this.rules.add({ ...draft, ...(floorId ? { floorId } : {}) }));
  }

  /** What else a workshop's agent must know: for a playbook, the agent types a step may name. */
  async context(kind: WorkshopKind): Promise<string | undefined> {
    if (kind !== 'playbook') return undefined;
    const [types, failure] = await this.agentTypes.list();
    if (failure) return undefined;
    return [
      'The agent types a step may name in `Who:` (id — title):',
      ...types
        .filter((type) => !type.temporary && !type.hidden)
        .map((type) => `- ${type.id} — ${type.title}`),
    ].join('\n');
  }

  private settled<T extends { id: string }>([value, failure]: Result<T, Failure>): Result<
    { id: string },
    Failure
  > {
    return failure ? Fail(failure) : Ok({ id: value.id });
  }
}
