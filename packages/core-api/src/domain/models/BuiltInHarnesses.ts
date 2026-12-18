import { Injectable } from '@nestjs/common';
import type { Harness } from './Harness';

export const CLAUDE_CODE_HARNESS_ID = 'claude-code';

/** Where a harness with no convention of its own keeps its skills and agents: the cross-harness folder the office reads. */
export const DEFAULT_HARNESS_HOME = '.agents';
export const BUILT_IN_HARNESSES: readonly Harness[] = [
  {
    id: CLAUDE_CODE_HARNESS_ID,
    name: 'Claude Code',
    description:
      "Anthropic's Claude Code, through the bundled claude-agent-acp adapter. Uses your Claude sign-in.",
    launch: { kind: 'bundled', entry: 'claude-agent-acp' },
    env: {},
    modeMap: {
      manual: 'default',
      plan: 'plan',
      streamlined: 'acceptEdits',
      yolo: 'bypassPermissions',
    },
    builtIn: true,
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    description: "Google's Gemini CLI in ACP mode. Needs `gemini` on your PATH.",
    launch: { kind: 'command', command: 'gemini', args: ['--acp'] },
    env: {},
    modeMap: { manual: 'default', streamlined: 'autoEdit', yolo: 'yolo' },
    builtIn: true,
  },
  {
    id: 'codex',
    name: 'Codex',
    description: "OpenAI's Codex through the codex-acp adapter, started with npx.",
    launch: {
      kind: 'command',
      command: 'npx',
      args: ['-y', '@agentclientprotocol/codex-acp@2.14.0'],
    },
    env: {},
    modeMap: { plan: 'read-only', streamlined: 'auto', yolo: 'full-access' },
    builtIn: true,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    description: 'OpenCode in ACP mode. Needs `opencode` on your PATH.',
    launch: { kind: 'command', command: 'opencode', args: ['acp'] },
    env: {},
    modeMap: {},
    builtIn: true,
  },
  {
    id: 'goose',
    name: 'Goose',
    description: 'Block’s Goose in ACP mode. Needs `goose` on your PATH.',
    launch: { kind: 'command', command: 'goose', args: ['acp'] },
    env: {},
    modeMap: {},
    builtIn: true,
  },
];

/** Where each harness keeps a floor's library in the floor's folder. */
@Injectable()
export class BuiltInHarnesses {
  /**
   * The folder a harness keeps its skills and agents in, where the office writes the floor's library so the harness reads
   * it there too: Claude Code's own `.claude`, and the cross-harness `.agents` for the rest.
   */
  harnessHome(harness: Pick<Harness, 'id'>): string {
    return harness.id === CLAUDE_CODE_HARNESS_ID ? '.claude' : DEFAULT_HARNESS_HOME;
  }
}
