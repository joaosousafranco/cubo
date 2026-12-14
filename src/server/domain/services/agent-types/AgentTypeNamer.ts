import type { AgentTypeInput } from '../../models/agent-type/AgentType';
import { fallbackTitle, parseTypeIdentity, typeIdentityInstruction } from '../../models/agent-type/TypeIdentity';
import type { OfficeOracle } from '../oracle/OfficeOracle';

/**
 * Gives a type the user described only by its instructions a title, and a description when it has none, from the office's
 * model. When the model cannot answer, the title comes from the instructions themselves.
 */
export class AgentTypeNamer {
  constructor(private readonly oracle: Pick<OfficeOracle, 'ask'>) {}

  async name(input: AgentTypeInput): Promise<AgentTypeInput> {
    const instructions = input.instructions?.trim() ?? '';
    if (input.title?.trim() || !instructions) return input;
    const [answer] = await this.oracle.ask({ kind: 'type-name', instruction: typeIdentityInstruction(instructions) });
    const identity = answer === undefined ? {} : parseTypeIdentity(answer);
    const description = input.description?.trim() || identity.description;
    return {
      ...input,
      title: identity.title ?? fallbackTitle(instructions),
      ...(description ? { description } : {}),
    };
  }
}
