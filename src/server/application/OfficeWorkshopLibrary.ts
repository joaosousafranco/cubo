import type { Failure } from '@jsfsi-core/ts-crossplatform';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { manifestOf } from '#shared/kernel/AgentManifest';
import { officeToolsOf } from '#shared/kernel/OfficeTools';
import type { WorkshopKind } from '#shared/kernel/Workshops';

import type { AgentType } from '../domain/models/agent-type/AgentType';
import { AgentTypeNotFoundFailure } from '../domain/models/agent-type/failures/AgentTypeNotFoundFailure';
import { SkillNotFoundFailure } from '../domain/models/library/failures/SkillNotFoundFailure';
import { RuleNotFoundFailure } from '../domain/models/rule/failures/RuleNotFoundFailure';
import { parseRuleDraft } from '../domain/models/workshop/Workshop';
import type { Repository } from '../domain/ports/Repository';
import type { AgentTypesService } from '../domain/services/agent-types/AgentTypesService';
import type { SkillLibrary } from '../domain/services/library/SkillLibrary';
import type { RulesService } from '../domain/services/rules/RulesService';
import type { WorkshopLibrary } from '../domain/services/workshops/Workshops';

type Saved = Promise<Result<{ id: string }, Failure>>;

/**
 * The library workshops work on: an agent type is read and saved as its AGENT.md, a skill as its SKILL.md, a new guard
 * rail as a RULE.md. Guard rails are changed on their own page, so a workshop only writes new ones.
 */
export function officeWorkshopLibrary(sources: {
  readonly agentTypes: Repository<AgentType>;
  readonly agentTypesService: Pick<AgentTypesService, 'saveManifest'>;
  readonly skills: Pick<SkillLibrary, 'get' | 'add' | 'update'>;
  readonly rules: Pick<RulesService, 'add'>;
}): WorkshopLibrary {
  const { agentTypes, agentTypesService, skills, rules } = sources;
  const settled = <T extends { id: string }>([value, failure]: Result<T, Failure>): Result<{ id: string }, Failure> =>
    failure ? Fail(failure) : Ok({ id: value.id });

  const read = async (kind: WorkshopKind, targetId: string): Promise<Result<string, Failure>> => {
    if (kind === 'skill') {
      const skill = skills.get(targetId);
      return skill ? Ok(skill.text) : Fail(new SkillNotFoundFailure(targetId));
    }
    if (kind === 'rule') return Fail(new RuleNotFoundFailure(targetId));
    const [type, failure] = await agentTypes.get(targetId);
    if (failure) return Fail(failure);
    if (!type || type.temporary) return Fail(new AgentTypeNotFoundFailure(targetId));
    return Ok(manifestOf({ ...type, tools: officeToolsOf(type) }));
  };

  const save = async (kind: WorkshopKind, text: string, targetId?: string, floorId?: string): Saved => {
    if (kind === 'agentType') return settled(await agentTypesService.saveManifest(text, targetId, floorId));
    if (kind === 'skill') return settled(targetId ? skills.update(targetId, text) : skills.add(text, floorId));
    const [draft, invalid] = parseRuleDraft(text);
    if (invalid) return Fail(invalid);
    return settled(await rules.add({ ...draft, ...(floorId ? { floorId } : {}) }));
  };

  return { read, save };
}
