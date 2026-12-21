import { tmpdir } from 'node:os';
import { basename } from 'node:path';

import { CheckFailure } from '../../domain/models/CheckFailure';
import { AppCheckCommands } from '../app-check-commands/AppCheckCommands';
import { ShellCheckCommands } from './ShellCheckCommands';

const node = (script: string) => `"${process.execPath}" -e "${script}"`;

describe('ShellCheckCommands', () => {
  it('gives what the command printed, trimmed, run in the folder given', async () => {
    // Arrange
    const checks = new ShellCheckCommands();

    // Act
    const [output] = await checks.run(
      node("console.log(' state: ' + require('path').basename(process.cwd()) + ' ')"),
      tmpdir(),
      10_000,
    );

    // Assert
    expect(output).toBe(`state: ${basename(tmpdir())}`);
  });

  it('fails when a check prints more than it may, and gives all an app command prints, however much', async () => {
    // Arrange
    const megabyte = node("process.stdout.write('x'.repeat(1024 * 1024))");
    const checks = new ShellCheckCommands();
    const appCommands = new AppCheckCommands();

    // Act
    const [, tooMuch] = await checks.run(megabyte, tmpdir(), 10_000);
    const [output] = await appCommands.run(megabyte, tmpdir(), 10_000);

    // Assert
    expect({
      failure: tooMuch?.message,
      length: output?.length,
      whole: output === 'x'.repeat(1024 * 1024),
    }).toEqual({
      failure: 'The check did not succeed: stdout maxBuffer length exceeded.',
      length: 1024 * 1024,
      whole: true,
    });
  });

  it('fails, instead of throwing, when the process cannot start: a NUL in its environment', async () => {
    // Arrange
    const appCommands = new AppCheckCommands();

    // Act
    const [, failure] = await appCommands.run(node('1'), tmpdir(), 10_000, 'card\u00007');

    // Assert
    expect(failure).toEqual(
      new CheckFailure(
        expect.stringMatching(/^The check did not succeed: it could not start: .+\.$/),
      ),
    );
  });

  it('fails when the command exits with an error, saying what it wrote', async () => {
    // Arrange
    const checks = new ShellCheckCommands();

    // Act
    const [, failure] = await checks.run(
      node("console.error('no token'); process.exit(3)"),
      tmpdir(),
      10_000,
    );

    // Assert
    expect(failure).toBeInstanceOf(CheckFailure);
    expect(failure?.message).toMatch(/^The check did not succeed: Command failed: .*: no token\.$/);
  });

  it('fails without detail when the failing command wrote nothing', async () => {
    // Arrange
    const checks = new ShellCheckCommands();

    // Act
    const [, failure] = await checks.run(node('process.exit(2)'), tmpdir(), 10_000);

    // Assert
    expect(failure?.message).toMatch(
      /^The check did not succeed: Command failed: .*process\.exit\(2\)"\.$/,
    );
  });

  it('fails when the command takes too long', async () => {
    // Arrange
    const checks = new ShellCheckCommands();

    // Act
    const [, failure] = await checks.run(node('setTimeout(() => {}, 5000)'), tmpdir(), 300);

    // Assert
    expect(failure?.message).toBe('The check did not succeed: it took longer than 0 seconds.');
  });
});
