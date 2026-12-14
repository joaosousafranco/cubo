import type * as acp from '@agentclientprotocol/sdk';

import type { StdioToolServer, ToolEndpoint } from '../../domain/ports/ToolAccess';

/** A command that bridges the office's MCP server to stdio, for agents that only start MCP servers themselves. */
export type ToolShim = {
  readonly command: string;
  readonly args: readonly string[];
  /** What the command needs in its environment, such as the desktop app's marker to run as Node.js. */
  readonly env?: Readonly<Record<string, string>>;
};

export const SHIM_URL_VARIABLE = 'CUBO_MCP_URL';
export const SHIM_TOKEN_VARIABLE = 'CUBO_MCP_TOKEN';

/**
 * The MCP servers a session gets: the office's own, over HTTP when the agent can reach one, through the stdio shim when it
 * cannot, and none when the session has no tools or there is no way to reach them.
 */
export function toolServersFor(
  tools: ToolEndpoint | undefined,
  capabilities: acp.AgentCapabilities,
  shim: ToolShim | undefined,
): acp.McpServer[] {
  if (!tools) return [];
  if (capabilities.mcpCapabilities?.http) {
    return [
      {
        type: 'http',
        name: tools.name,
        url: tools.url,
        headers: [{ name: 'Authorization', value: `Bearer ${tools.token}` }],
      },
    ];
  }
  if (!shim) return [];
  return [
    {
      name: tools.name,
      command: shim.command,
      args: [...shim.args],
      env: [
        ...Object.entries(shim.env ?? {}).map(([name, value]) => ({ name, value })),
        { name: SHIM_URL_VARIABLE, value: tools.url },
        { name: SHIM_TOKEN_VARIABLE, value: tools.token },
      ],
    },
  ];
}

/** A server the agent starts itself, as ACP describes it. */
export function stdioServer(server: StdioToolServer): acp.McpServer {
  return {
    name: server.name,
    command: server.command,
    args: [...server.args],
    env: Object.entries(server.env ?? {}).map(([name, value]) => ({ name, value })),
  };
}
