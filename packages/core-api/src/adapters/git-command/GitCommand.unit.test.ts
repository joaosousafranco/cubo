import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isFailure } from '@jsfsi-core/ts-crossplatform';

import { GitCommand } from './GitCommand';
import { GitFailure } from './GitFailure';

describe('GitCommand', () => {
  let folder: string;
  const git = new GitCommand();

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-git-command-'));
    await git.run(folder, ['init', '-q', '-b', 'main']);
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  describe('happy path', () => {
    it('gives git what it reads on its standard input', async () => {
      // Act
      const [hash] = await git.runWithInput(folder, ['hash-object', '--stdin'], 'hello\n');

      // Assert
      expect(hash?.trim()).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    });
  });

  describe('error handling', () => {
    it('says what git printed when it fails, on either stream: a merge tells its conflicts on stdout', async () => {
      // Arrange: git commit tells there is nothing to commit on stdout only.
      const identity = ['-c', 'user.name=Office', '-c', 'user.email=office@example.com'];

      // Act
      const [, stdout] = await git.run(folder, [...identity, 'commit', '-q', '-m', 'Nothing']);
      const [, stderr] = await git.run(folder, ['rev-parse', '--verify', 'nope']);
      const [, withInput] = await git.runWithInput(folder, ['rev-parse', '--verify', 'nope'], '');

      // Assert
      expect({
        stdout: stdout?.message,
        stderr: stderr?.message,
        withInput: withInput?.message,
      }).toEqual({
        stdout: expect.stringMatching(/^git -c user\.name=Office failed: .*nothing to commit/s),
        stderr: 'git rev-parse --verify failed: fatal: Needed a single revision',
        withInput: 'git rev-parse --verify failed: fatal: Needed a single revision',
      });
    });

    it('tells the failure, never a broken pipe, when git exits before reading all its input', async () => {
      // Arrange: a program that exits at once, given more input than a pipe holds, so writing it always breaks.
      class QuitsAtOnce extends GitCommand {
        protected override readonly program = process.execPath;
      }

      // Act
      const [, failure] = await new QuitsAtOnce().runWithInput(
        folder,
        ['-e', 'process.exit(3)'],
        'x'.repeat(1024 * 1024),
      );

      // Assert
      expect(isFailure(GitFailure)(failure) && failure.exitCode).toBe(3);
    });

    it('tells the code git exited with, and none when git could not run at all', async () => {
      // Arrange
      class Missing extends GitCommand {
        protected override readonly program = 'no-such-git-program';
      }

      // Act
      const [, exited] = await git.run(folder, ['rev-parse', '--verify', 'nope']);
      const [, missing] = await new Missing().run(folder, ['status']);

      // Assert
      expect({
        exited: isFailure(GitFailure)(exited) && exited.exitCode,
        missing: isFailure(GitFailure)(missing),
      }).toEqual({ exited: 128, missing: false });
    });
  });
});
