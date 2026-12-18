import { dirname, join } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { Harness } from '../../domain/models/Harness';
import type { LaunchCommand } from '../agent-process/AgentProcess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NodeRuntime } from '../node-runtime/NodeRuntime';

const BUNDLED_PACKAGES = { 'claude-agent-acp': '@agentclientprotocol/claude-agent-acp' } as const;

/** How a harness's agent starts: its own command, or a bundled adapter run with the office's Node.js. */
@Injectable()
export class LaunchResolver {
  constructor(private readonly runtime: NodeRuntime) {}

  resolve(harness: Harness): LaunchCommand {
    if (harness.launch.kind === 'command') {
      return { command: harness.launch.command, args: harness.launch.args, env: harness.env };
    }
    const packageJson = require.resolve(`${BUNDLED_PACKAGES[harness.launch.entry]}/package.json`);
    return {
      command: this.runtime.command,
      args: [join(dirname(packageJson), 'dist', 'index.js')],
      env: { ...this.runtime.env, ...harness.env },
    };
  }
}
