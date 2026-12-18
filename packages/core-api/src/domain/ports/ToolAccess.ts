/** Where a task's agent reaches the office's own tools, and the key that tells the office which task calls. */
export type ToolEndpoint = { readonly name: string; readonly url: string; readonly token: string };

/** Hands each task a key to the office's tools; none until the office's server listens. */
export abstract class ToolAccess {
  abstract grant(taskId: string): ToolEndpoint | undefined;
  abstract revoke(taskId: string): void;
}

/** An MCP server a session's agent starts itself, over stdio: a test browser, say. */
export type StdioToolServer = {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};
