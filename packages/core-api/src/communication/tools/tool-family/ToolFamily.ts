import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { z } from 'zod';

import type { OfficeTool, ToolAnswer, ToolCaller, ToolRefusal } from '../office-tool/OfficeTool';

/** What a tool family writes for each of its tools: its name, what it does, its input and how it runs. */
export type ToolDefinition<S extends z.ZodObject> = {
  readonly name: string;
  readonly description: string;
  readonly input: S;
  run(caller: ToolCaller, input: z.output<S>): Promise<Result<string | ToolAnswer, ToolRefusal>>;
};

/**
 * A family of the office's own tools (colleagues, terminal, web…). Each tool reads its input with its schema and answers
 * a refusal as an error the agent can act on.
 */
export abstract class ToolFamily {
  abstract tools(): OfficeTool[];

  protected define<S extends z.ZodObject>(definition: ToolDefinition<S>): OfficeTool {
    return {
      name: definition.name,
      description: definition.description,
      input: definition.input,
      async call(caller, input) {
        const parsed = definition.input.safeParse(input);
        if (!parsed.success)
          return { text: `Invalid input: ${parsed.error.message}`, isError: true };
        const [answer, refusal] = await definition.run(caller, parsed.data);
        if (refusal) return { text: refusal.message, isError: true };
        return typeof answer === 'string'
          ? { text: answer, isError: false }
          : { ...answer, isError: false };
      },
    };
  }
}
