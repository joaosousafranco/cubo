import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GitCommand } from './GitCommand';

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
  });
});
