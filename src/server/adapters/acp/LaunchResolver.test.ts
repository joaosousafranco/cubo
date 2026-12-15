import { existsSync } from 'node:fs';

import { aHarness } from '../../test/builders';
import { resolveLaunch } from './LaunchResolver';

describe('LaunchResolver', () => {
  it('runs a command harness as configured', () => {
    const harness = aHarness({ launch: { kind: 'command', command: 'gemini', args: ['--acp'] }, env: { A: '1' } });

    expect(resolveLaunch(harness)).toEqual({ command: 'gemini', args: ['--acp'], env: { A: '1' } });
  });

  it('runs the bundled Claude Code adapter with the current Node.js', () => {
    const launch = resolveLaunch(aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' } }));

    expect(launch.command).toBe(process.execPath);
    expect(launch.args).toHaveLength(1);
    expect(launch.args[0]).toMatch(/claude-agent-acp[\\/]dist[\\/]index\.js$/);
    expect(existsSync(launch.args[0]!)).toBe(true);
  });

  it('starts the bundled Claude Code adapter with the harness environment, such as an LLM gateway', () => {
    const env = { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' };

    const launch = resolveLaunch(aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' }, env }));

    expect(launch.env).toEqual(env);
  });

  it('asks the desktop app to run the bundled adapter as Node.js, keeping the harness environment', () => {
    // Arrange
    const runtime = { command: '/Applications/Cubo.app/Contents/MacOS/Cubo', env: { ELECTRON_RUN_AS_NODE: '1' } };
    const harness = aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' }, env: { A: '1' } });

    // Act
    const launch = resolveLaunch(harness, runtime);

    // Assert
    expect({ command: launch.command, env: launch.env }).toEqual({
      command: '/Applications/Cubo.app/Contents/MacOS/Cubo',
      env: { ELECTRON_RUN_AS_NODE: '1', A: '1' },
    });
  });

  it('leaves a command harness alone inside the desktop app', () => {
    // Arrange
    const runtime = { command: '/Applications/Cubo.app/Contents/MacOS/Cubo', env: { ELECTRON_RUN_AS_NODE: '1' } };
    const harness = aHarness({ launch: { kind: 'command', command: 'gemini', args: ['--acp'] }, env: { A: '1' } });

    // Act
    const launch = resolveLaunch(harness, runtime);

    // Assert
    expect(launch).toEqual({ command: 'gemini', args: ['--acp'], env: { A: '1' } });
  });
});
