import { Injectable } from '@nestjs/common';
import type { AgentTypeInput } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TypeIdentityReading } from '../../models/TypeIdentityReading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';

/**
 * Gives a type the user described only by its instructions a title, and a description when it has none, from the office's
 * model. When the model cannot answer, the title comes from the instructions themselves.
 */
@Injectable()
export class AgentTypeNamer {
  constructor(
    private readonly oracle: OfficeOracle,
    private readonly typeIdentityReading: TypeIdentityReading,
  ) {}

  async name(input: AgentTypeInput): Promise<AgentTypeInput> {
    const instructions = input.instructions?.trim() ?? '';
    if (input.title?.trim() || !instructions) return input;
    const [answer] = await this.oracle.ask({
      kind: 'type-name',
      instruction: this.typeIdentityReading.typeIdentityInstruction(instructions),
    });
    const identity = answer === undefined ? {} : this.typeIdentityReading.parseTypeIdentity(answer);
    const description = input.description?.trim() || identity.description;
    return {
      ...input,
      title: identity.title ?? this.typeIdentityReading.fallbackTitle(instructions),
      ...(description ? { description } : {}),
    };
  }
}
