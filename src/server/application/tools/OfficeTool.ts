import { Failure, type Result } from '@jsfsi-core/ts-crossplatform';
import type { z } from 'zod';

/** The task whose agent calls a tool. */
export type ToolCaller = { readonly taskId: string };

/** What a tool answers the agent: text, a picture if it took one (PNG in base64), and whether it did what was asked. */
export type ToolReply = { readonly text: string; readonly image?: string; readonly isError: boolean };

/** A tool's answer when it is more than words. */
export type ToolAnswer = { readonly text: string; readonly image: string };

/** Why a tool did not do what the agent asked, in words the agent reads. */
export class ToolRefusal extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}

/** One of the office's own tools, as its MCP server offers it. */
export type OfficeTool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  call(caller: ToolCaller, input: unknown): Promise<ToolReply>;
};

type ToolDefinition<S extends z.ZodObject> = {
  readonly name: string;
  readonly description: string;
  readonly input: S;
  run(caller: ToolCaller, input: z.output<S>): Promise<Result<string | ToolAnswer, ToolRefusal>>;
};

/** A tool that reads its input with its schema and answers a refusal as an error the agent can act on. */
export function defineTool<S extends z.ZodObject>(definition: ToolDefinition<S>): OfficeTool {
  return {
    name: definition.name,
    description: definition.description,
    input: definition.input,
    async call(caller, input) {
      const parsed = definition.input.safeParse(input);
      if (!parsed.success) return { text: `Invalid input: ${parsed.error.message}`, isError: true };
      const [answer, refusal] = await definition.run(caller, parsed.data);
      if (refusal) return { text: refusal.message, isError: true };
      return typeof answer === 'string' ? { text: answer, isError: false } : { ...answer, isError: false };
    },
  };
}
