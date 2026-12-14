import { LOGIN_SHELL_TIMEOUT_MS, loginShellPath, runCommand } from './LoginShellPath';

describe('loginShellPath', () => {
  it('asks the user’s login shell for the PATH they have in a terminal', async () => {
    // Arrange
    const calls: { file: string; args: readonly string[] }[] = [];
    const run = async (file: string, args: readonly string[]) => {
      calls.push({ file, args });
      return 'Welcome!\n__CUBO_PATH__/opt/homebrew/bin:/usr/bin__CUBO_PATH__';
    };

    // Act
    const path = await loginShellPath('darwin', { SHELL: '/bin/zsh' }, run);

    // Assert
    expect({ path, calls }).toEqual({
      path: '/opt/homebrew/bin:/usr/bin',
      calls: [{ file: '/bin/zsh', args: ['-ilc', `printf '__CUBO_PATH__%s__CUBO_PATH__' "$PATH"`] }],
    });
  });

  it('uses the system shell when the user has none set', async () => {
    // Arrange
    const shells: string[] = [];
    const run = async (file: string) => {
      shells.push(file);
      return '__CUBO_PATH__/usr/bin__CUBO_PATH__';
    };

    // Act
    await loginShellPath('linux', {}, run);

    // Assert
    expect(shells).toEqual(['/bin/sh']);
  });

  it.each([
    ['the shell fails', undefined],
    ['the shell prints no PATH', 'nothing useful'],
    ['the PATH is empty', '__CUBO_PATH____CUBO_PATH__'],
  ])('has none when %s', async (_case, output) => {
    // Act
    const path = await loginShellPath('linux', { SHELL: '/bin/bash' }, async () => output);

    // Assert
    expect(path).toBeUndefined();
  });

  it('does not ask on Windows, where apps get the user’s PATH already', async () => {
    // Arrange
    let asked = false;

    // Act
    const path = await loginShellPath('win32', {}, async () => {
      asked = true;
      return '__CUBO_PATH__C:\\bin__CUBO_PATH__';
    });

    // Assert
    expect({ path, asked }).toEqual({ path: undefined, asked: false });
  });
});

describe('runCommand', () => {
  it('gives what a command printed', async () => {
    // Act
    const printed = await runCommand(process.execPath, ['-e', 'process.stdout.write("hello")']);

    // Assert
    expect(printed).toBe('hello');
  });

  it('gives nothing when the command fails or takes too long', async () => {
    // Act
    const printed = await Promise.all([
      runCommand(process.execPath, ['-e', 'process.exit(3)']),
      runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], 100),
    ]);

    // Assert
    expect({ printed, timeout: LOGIN_SHELL_TIMEOUT_MS }).toEqual({ printed: [undefined, undefined], timeout: 5000 });
  });
});
