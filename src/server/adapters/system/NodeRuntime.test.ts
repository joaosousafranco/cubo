import { ELECTRON_RUN_AS_NODE, forgetElectronMarker, nodeRuntime } from './NodeRuntime';

describe('NodeRuntime', () => {
  it('runs Node.js scripts with this process’s own Node.js, as it is', () => {
    // Act
    const runtime = nodeRuntime({ node: '24.1.0' }, '/usr/bin/node');

    // Assert
    expect(runtime).toEqual({ command: '/usr/bin/node', env: {} });
  });

  it('asks the desktop app’s runtime to behave as plain Node.js when the office runs inside it', () => {
    // Act
    const runtime = nodeRuntime({ node: '24.1.0', electron: '40.0.0' }, '/Applications/Cubo.app/Contents/MacOS/Cubo');

    // Assert
    expect(runtime).toEqual({
      command: '/Applications/Cubo.app/Contents/MacOS/Cubo',
      env: { [ELECTRON_RUN_AS_NODE]: '1' },
    });
  });

  it('uses this process when given nothing', () => {
    // Act
    const runtime = nodeRuntime();

    // Assert
    expect(runtime.command).toBe(process.execPath);
  });

  it('forgets the desktop app’s marker so that agents and terminals do not inherit it, and keeps the rest', () => {
    // Arrange
    const env: NodeJS.ProcessEnv = { [ELECTRON_RUN_AS_NODE]: '1', PATH: '/usr/bin', HOME: '/home/ana' };

    // Act
    forgetElectronMarker(env);

    // Assert
    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/ana' });
  });
});
