import { existsSync } from 'node:fs';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { aHarness } from '../../../test/builders';
import { NodeRuntime } from '../node-runtime/NodeRuntime';
import { LaunchResolver } from './LaunchResolver';

const desktopApp = mock<NodeRuntime>({
  command: '/Applications/Cubo.app/Contents/MacOS/Cubo',
  env: { ELECTRON_RUN_AS_NODE: '1' },
});

describe('LaunchResolver', () => {
  const resolver = new LaunchResolver(new NodeRuntime());

  describe('happy path', () => {
    it('runs a command harness as configured', () => {
      // Arrange
      const harness = aHarness({
        launch: { kind: 'command', command: 'gemini', args: ['--acp'] },
        env: { A: '1' },
      });

      // Act
      const launch = resolver.resolve(harness);

      // Assert
      expect(launch).toEqual({ command: 'gemini', args: ['--acp'], env: { A: '1' } });
    });

    it('runs the bundled Claude Code adapter with the current Node.js', () => {
      // Arrange
      const harness = aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' } });

      // Act
      const launch = resolver.resolve(harness);

      // Assert
      expect(launch.command).toBe(process.execPath);
      expect(launch.args).toHaveLength(1);
      expect(launch.args[0]).toMatch(/claude-agent-acp[\\/]dist[\\/]index\.js$/);
      expect(existsSync(launch.args[0]!)).toBe(true);
    });

    it('starts the bundled Claude Code adapter with the harness environment, such as an LLM gateway', () => {
      // Arrange
      const env = { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' };

      // Act
      const launch = resolver.resolve(
        aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' }, env }),
      );

      // Assert
      expect(launch.env).toEqual(env);
    });

    it('asks the desktop app to run the bundled adapter as Node.js, keeping the harness environment', () => {
      // Arrange
      const harness = aHarness({
        launch: { kind: 'bundled', entry: 'claude-agent-acp' },
        env: { A: '1' },
      });

      // Act
      const launch = new LaunchResolver(desktopApp).resolve(harness);

      // Assert
      expect({ command: launch.command, env: launch.env }).toEqual({
        command: '/Applications/Cubo.app/Contents/MacOS/Cubo',
        env: { ELECTRON_RUN_AS_NODE: '1', A: '1' },
      });
    });

    it('leaves a command harness alone inside the desktop app', () => {
      // Arrange
      const harness = aHarness({
        launch: { kind: 'command', command: 'gemini', args: ['--acp'] },
        env: { A: '1' },
      });

      // Act
      const launch = new LaunchResolver(desktopApp).resolve(harness);

      // Assert
      expect(launch).toEqual({ command: 'gemini', args: ['--acp'], env: { A: '1' } });
    });
  });
});
