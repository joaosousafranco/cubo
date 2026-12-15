import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { Harness } from '../../domain/models/harness/Harness';
import { type NodeRuntime, nodeRuntime } from '../system/NodeRuntime';
import type { LaunchCommand } from './AgentProcess';

const BUNDLED_PACKAGES = { 'claude-agent-acp': '@agentclientprotocol/claude-agent-acp' } as const;

const require = createRequire(import.meta.url);

export function resolveLaunch(harness: Harness, runtime: NodeRuntime = nodeRuntime()): LaunchCommand {
  if (harness.launch.kind === 'command') {
    return { command: harness.launch.command, args: harness.launch.args, env: harness.env };
  }
  const packageJson = require.resolve(`${BUNDLED_PACKAGES[harness.launch.entry]}/package.json`);
  return {
    command: runtime.command,
    args: [join(dirname(packageJson), 'dist', 'index.js')],
    env: { ...runtime.env, ...harness.env },
  };
}
