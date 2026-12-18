import { ELECTRON_RUN_AS_NODE, NodeRuntime } from './NodeRuntime';

class PlainNode extends NodeRuntime {
  protected override readonly versions = { node: '24.1.0' };
  protected override readonly execPath = '/usr/bin/node';
}

class DesktopApp extends NodeRuntime {
  protected override readonly versions = { node: '24.1.0', electron: '40.0.0' };
  protected override readonly execPath = '/Applications/Cubo.app/Contents/MacOS/Cubo';
}

class MarkedProcess extends NodeRuntime {
  override readonly environment: NodeJS.ProcessEnv = {
    [ELECTRON_RUN_AS_NODE]: '1',
    PATH: '/usr/bin',
    HOME: '/home/ana',
  };
}

describe('NodeRuntime', () => {
  describe('happy path', () => {
    it('runs Node.js scripts with this process’s own Node.js, as it is', () => {
      // Arrange
      const runtime = new PlainNode();

      // Act
      const actual = { command: runtime.command, env: runtime.env };

      // Assert
      expect(actual).toEqual({ command: '/usr/bin/node', env: {} });
    });

    it('asks the desktop app’s runtime to behave as plain Node.js when the office runs inside it', () => {
      // Arrange
      const runtime = new DesktopApp();

      // Act
      const actual = { command: runtime.command, env: runtime.env };

      // Assert
      expect(actual).toEqual({
        command: '/Applications/Cubo.app/Contents/MacOS/Cubo',
        env: { [ELECTRON_RUN_AS_NODE]: '1' },
      });
    });

    it('uses this process when given nothing', () => {
      // Arrange
      const runtime = new NodeRuntime();

      // Act
      const command = runtime.command;

      // Assert
      expect(command).toBe(process.execPath);
    });

    it('forgets the desktop app’s marker so that agents and terminals do not inherit it, and keeps the rest', () => {
      // Arrange
      const runtime = new MarkedProcess();

      // Act
      runtime.forgetElectronMarker();

      // Assert
      expect(runtime.environment).toEqual({ PATH: '/usr/bin', HOME: '/home/ana' });
    });
  });
});
