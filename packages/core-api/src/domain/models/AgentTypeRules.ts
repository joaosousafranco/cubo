// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { AgentType, AgentTypeInput } from './AgentType';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';
import { MAX_TYPE_TITLE } from './TypeIdentity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TypeIdentityReading } from './TypeIdentityReading';

/** Makes and changes agent types, checked, and reads what follows from one: its harness and its initials. */
@Injectable()
export class AgentTypeRules {
  constructor(
    private readonly typeIdentityReading: TypeIdentityReading,
    private readonly officeTools: OfficeTools,
  ) {}

  createAgentType(
    id: string,
    input: AgentTypeInput,
    floorId?: string,
  ): Result<AgentType, InvalidAgentTypeFailure> {
    const [valid, failure] = this.validInput(input);
    if (failure) {
      return Fail(failure);
    }
    return Ok({ id, ...valid, builtIn: false, ...(floorId ? { floorId } : {}) });
  }

  updateAgentType(
    type: AgentType,
    input: AgentTypeInput,
  ): Result<AgentType, InvalidAgentTypeFailure> {
    const [valid, failure] = this.validInput(input);
    if (failure) {
      return Fail(failure);
    }
    const { model: _old, effort: _effort, harnessId: _harness, ...rest } = type;
    return Ok({ ...rest, ...valid });
  }

  private validInput(
    input: AgentTypeInput,
  ): Result<Omit<AgentType, 'id' | 'builtIn'>, InvalidAgentTypeFailure> {
    const instructions = input.instructions?.trim() ?? '';
    const given = input.title?.trim() ?? '';
    if (given.length === 0 && instructions.length === 0) {
      return Fail(new InvalidAgentTypeFailure('An agent type needs a title or instructions.'));
    }
    const title = given || this.typeIdentityReading.fallbackTitle(instructions);
    if (title.length > MAX_TYPE_TITLE) {
      return Fail(
        new InvalidAgentTypeFailure(
          `An agent type needs a title of 1 to ${MAX_TYPE_TITLE} characters.`,
        ),
      );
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
      ...(input.tools ? { tools: this.officeTools.chosenTools(input.tools) } : {}),
      ...(input.recurrent === undefined ? {} : { recurrent: input.recurrent }),
      ...(input.mayWrite === undefined ? {} : { mayWrite: input.mayWrite }),
      ...(input.mayRun === undefined ? {} : { mayRun: input.mayRun }),
      ...(input.skills
        ? { skills: [...new Set(input.skills.map((id) => id.trim()).filter(Boolean))] }
        : {}),
    });
  }

  /** The harness a type's people run on: the type's own, else the office's. */
  harnessIdOf(type: Pick<AgentType, 'harnessId'>, officeHarnessId: string): string {
    return type.harnessId ?? officeHarnessId;
  }

  initialsOf(title: string): string {
    const words = title.trim().split(/\s+/).filter(Boolean);
    const letters =
      words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? '?').slice(0, 2);
    return letters.toUpperCase();
  }
}
