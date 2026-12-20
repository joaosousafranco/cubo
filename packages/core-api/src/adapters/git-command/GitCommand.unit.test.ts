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

  describe('error handling', () => {
    it('says what git printed when it fails, on either stream: a merge tells its conflicts on stdout', async () => {
      // Arrange: git commit tells there is nothing to commit on stdout only.
      const identity = ['-c', 'user.name=Office', '-c', 'user.email=office@example.com'];

      // Act
      const [, stdout] = await git.run(folder, [...identity, 'commit', '-q', '-m', 'Nothing']);
      const [, stderr] = await git.run(folder, ['rev-parse', '--verify', 'nope']);

      // Assert
      expect({ stdout: stdout?.message, stderr: stderr?.message }).toEqual({
        stdout: expect.stringMatching(/^git -c user\.name=Office failed: .*nothing to commit/s),
        stderr: 'git rev-parse --verify failed: fatal: Needed a single revision',
      });
    });
  });
});
