import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestModels } from '../../../test/TestModels';

import { MAX_READ_BYTES } from '../../domain/models/Files';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { GitCommand } from '../git-command/GitCommand';
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';
import { GitChangesReader } from './GitChangesReader';

const models = new TestModels();

/** Git as another program: a missing one, or a script that answers as the test needs. */
class ProgramGit extends GitCommand {
  constructor(protected override readonly program: string) {
    super();
  }
}

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

async function repository(parent: string) {
  const folder = join(parent, 'orders-api');
  await mkdir(folder);
  await git(folder, 'init', '-q', '-b', 'main');
  await git(folder, 'config', 'user.email', 'office@example.com');
  await git(folder, 'config', 'user.name', 'Office');
  await git(folder, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(folder, 'README.md'), '# Orders\n');
  await writeFile(join(folder, 'old.ts'), 'old\n');
  await writeFile(join(folder, 'logo.png'), new Uint8Array([137, 80, 0, 1]));
  await writeFile(join(folder, 'big.log'), Buffer.alloc(MAX_READ_BYTES + 1, 65));
  await git(folder, 'add', '.');
  await git(folder, 'commit', '-q', '-m', 'First');
  return folder;
}

describe('GitChangesReader', () => {
  let parent: string;
  let folder: string;
  const reader = new GitChangesReader(
    new GitCommand(),
    models.files,
    new OfficeIgnoreFile(new GitCommand()),
  );

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-changes-'));
    folder = await repository(parent);
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  describe('status', () => {
    it('lists the files that differ from the last commit, and those git does not track', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await unlink(join(folder, 'old.ts'));
      await mkdir(join(folder, 'src'));
      await writeFile(join(folder, 'src', 'app.ts'), 'export {};\n');

      // Act
      const [changes] = await reader.status(folder);

      // Assert
      expect(changes).toEqual([
        { path: 'README.md', change: 'modified' },
        { path: 'old.ts', change: 'deleted' },
        { path: 'src/app.ts', change: 'untracked' },
      ]);
    });

    it('fails outside a repository', async () => {
      // Act
      const [, failure] = await reader.status(parent);

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });
  });

  describe('atBase', () => {
    it('reads a file as it was where the branch left its base', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada');
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await git(folder, 'commit', '-q', '-am', 'Rename');

      // Act
      const [base] = await reader.atBase(folder, 'main', 'README.md');
      const [here] = await reader.atBase(folder, undefined, 'README.md');
      const [, unknown] = await reader.atBase(folder, 'nope', 'README.md');

      // Assert
      expect({ base, here, unknown: unknown instanceof WorkspaceFailure }).toEqual({
        base: { kind: 'text', text: '# Orders\n', size: 9 },
        here: { kind: 'text', text: '# Orders API\n', size: 13 },
        unknown: true,
      });
    });
  });

  describe('original', () => {
    it('reads a file as the last commit has it', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');

      // Act
      const [text] = await reader.original(folder, 'README.md');
      const [binary] = await reader.original(folder, 'logo.png');
      const [large] = await reader.original(folder, 'big.log');
      const [missing] = await reader.original(folder, 'new.ts');

      // Assert
      expect([text, binary, large, missing]).toEqual([
        { kind: 'text', text: '# Orders\n', size: 9 },
        { kind: 'binary', size: 4 },
        { kind: 'tooLarge', size: MAX_READ_BYTES + 1 },
        undefined,
      ]);
    });

    it('fails outside a repository, or in one without a commit', async () => {
      // Arrange
      const empty = join(parent, 'empty');
      await mkdir(empty);
      await git(empty, 'init', '-q');

      // Act
      const [, outside] = await reader.original(parent, 'README.md');
      const [, noCommit] = await new GitChangesReader(
        new GitCommand(),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      ).original(empty, 'README.md');

      // Assert
      expect([outside, noCommit].map((failure) => failure instanceof WorkspaceFailure)).toEqual([
        true,
        true,
      ]);
    });

    it('fails when git cannot show a file it listed', async () => {
      // Arrange
      const reading = new GitChangesReader(
        new ProgramGit(join(parent, 'fake-git')),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      );
      await writeFile(
        join(parent, 'fake-git'),
        '#!/bin/sh\nif [ "$1" = "ls-tree" ]; then printf "100644 blob abc 9\\tREADME.md\\n"; exit 0; fi\nexit 1\n',
        { mode: 0o755 },
      );

      // Act
      const [, failure] = await reading.original(folder, 'README.md');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });
  });

  describe('sinceBase', () => {
    async function onBranch() {
      await git(folder, 'checkout', '-q', '-b', 'office/ada');
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await git(folder, 'mv', 'old.ts', 'renamed.ts');
      await git(folder, 'commit', '-q', '-am', 'Work');
      await unlink(join(folder, 'logo.png'));
      await writeFile(join(folder, 'notes.md'), 'notes\n');
    }

    it('lists what changed since the base branch, committed or not, new files included', async () => {
      // Arrange
      await onBranch();

      // Act
      const [artifacts] = await reader.sinceBase(folder, 'main');

      // Assert
      expect(artifacts).toEqual([
        { path: 'README.md', change: 'changed' },
        { path: 'logo.png', change: 'deleted' },
        { path: 'renamed.ts', change: 'new' },
        { path: 'notes.md', change: 'new' },
      ]);
    });

    it('replaces an old ignore file of only * before it lists, so the apps it hid are listed', async () => {
      // Arrange: a checkout from before, whose untracked `.cubo/.gitignore` of `*` hides an app built there.
      await mkdir(join(folder, '.cubo', 'apps', 'board'), { recursive: true });
      await writeFile(join(folder, '.cubo', '.gitignore'), '*\n');
      await writeFile(join(folder, '.cubo', 'apps', 'board', 'APP.md'), 'app\n');

      // Act
      const [artifacts] = await reader.sinceBase(folder, 'main');

      // Assert
      expect({
        artifacts,
        ignore: await readFile(join(folder, '.cubo', '.gitignore'), 'utf8'),
      }).toEqual({
        artifacts: [{ path: '.cubo/apps/board/APP.md', change: 'new' }],
        ignore: 'attachments/\nscripts/\nproposals/\n.gitignore\n',
      });
    });

    it('lists what a branch committed since the base, read from the repository', async () => {
      // Arrange
      await onBranch();
      await git(folder, 'stash', '-u', '-q');
      await git(folder, 'checkout', '-q', 'main');

      // Act
      const [artifacts] = await reader.sinceBase(folder, 'main', 'office/ada');

      // Assert
      expect(artifacts).toEqual([
        { path: 'README.md', change: 'changed' },
        { path: 'renamed.ts', change: 'new' },
      ]);
    });

    it('compares with the last commit without a base branch', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');

      // Act
      const [artifacts] = await reader.sinceBase(folder, undefined);

      // Assert
      expect(artifacts).toEqual([{ path: 'README.md', change: 'changed' }]);
    });

    it.each([
      ['finding where the branch left', 'merge-base'],
      ['comparing', 'diff'],
      ['listing new files', 'ls-files'],
    ])('fails when git fails %s', async (_, command) => {
      // Arrange
      const fake = join(parent, 'fake-git');
      await writeFile(fake, `#!/bin/sh\nif [ "$1" = "${command}" ]; then exit 1; fi\necho abc\n`, {
        mode: 0o755,
      });

      // Act
      const [, failure] = await new GitChangesReader(
        new ProgramGit(fake),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      ).sinceBase(folder, 'main');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });

    it('fails when git fails comparing a branch', async () => {
      // Act
      const [, failure] = await reader.sinceBase(folder, 'main', 'no-such-branch');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });
  });
  describe('commit', () => {
    const subject = (root: string) => git(root, 'log', '-1', '--format=%s');
    const inHead = async (root: string) =>
      (await git(root, 'ls-tree', '-r', '--name-only', 'HEAD')).split('\n').filter(Boolean);
    const status = (root: string) => git(root, 'status', '--porcelain=v1');

    it('commits a modified file, a new file and a deleted file, and gives the short hash', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      await unlink(join(folder, 'old.ts'));

      // Act
      const [hash, failure] = await reader.commit(
        folder,
        [{ path: 'README.md' }, { path: 'notes.md' }, { path: 'old.ts' }],
        'Update the docs',
      );

      // Assert
      expect({
        failure,
        hash,
        head: (await git(folder, 'rev-parse', '--short', 'HEAD')).trim(),
        subject: (await subject(folder)).trim(),
        files: await inHead(folder),
        left: await status(folder),
      }).toEqual({
        failure: undefined,
        hash: expect.stringMatching(/^[0-9a-f]{7,}$/),
        head: hash,
        subject: 'Update the docs',
        files: ['README.md', 'big.log', 'logo.png', 'notes.md'],
        left: '',
      });
    });

    it('commits a staged rename with its old path gone', async () => {
      // Arrange
      await git(folder, 'mv', 'old.ts', 'new.ts');

      // Act
      const [, failure] = await reader.commit(
        folder,
        [{ path: 'new.ts', from: 'old.ts' }],
        'Rename it',
      );

      // Assert
      expect({ failure, files: await inHead(folder), left: await status(folder) }).toEqual({
        failure: undefined,
        files: ['README.md', 'big.log', 'logo.png', 'new.ts'],
        left: '',
      });
    });

    it('takes a path with a wildcard literally', async () => {
      // Arrange
      await writeFile(join(folder, 'a*.md'), 'star\n');
      await writeFile(join(folder, 'ab.md'), 'other\n');

      // Act
      const [, failure] = await reader.commit(folder, [{ path: 'a*.md' }], 'Star');

      // Assert
      expect({ failure, files: await inHead(folder), left: await status(folder) }).toEqual({
        failure: undefined,
        files: ['README.md', 'a*.md', 'big.log', 'logo.png', 'old.ts'],
        left: '?? ab.md\n',
      });
    });

    it('leaves the changes not chosen uncommitted, and what the user staged and did not choose staged', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await writeFile(join(folder, 'old.ts'), 'older\n');
      await writeFile(join(folder, 'staged.md'), 'staged\n');
      await git(folder, 'add', 'staged.md');
      await writeFile(join(folder, 'free.md'), 'free\n');

      // Act
      const [, failure] = await reader.commit(folder, [{ path: 'README.md' }], 'Docs only');

      // Assert
      expect({ failure, files: await inHead(folder), left: await status(folder) }).toEqual({
        failure: undefined,
        files: ['README.md', 'big.log', 'logo.png', 'old.ts'],
        left: ' M old.ts\nA  staged.md\n?? free.md\n',
      });
    });

    it('fails when a pre-commit hook refuses, leaving the work as it was', async () => {
      // Arrange
      const hook = join(folder, '.git', 'hooks', 'pre-commit');
      await writeFile(hook, '#!/bin/sh\necho "no commits today" >&2\nexit 1\n', { mode: 0o755 });
      await writeFile(join(folder, 'notes.md'), 'notes\n');

      // Act
      const [, failure] = await reader.commit(folder, [{ path: 'notes.md' }], 'Notes');

      // Assert
      expect({
        failure: failure instanceof WorkspaceFailure,
        message: failure?.message,
        subject: (await subject(folder)).trim(),
      }).toEqual({
        failure: true,
        message: expect.stringContaining('no commits today'),
        subject: 'First',
      });
    });

    it('fails when git does not know who commits', async () => {
      // Arrange
      await git(folder, 'config', '--unset', 'user.email');
      await git(folder, 'config', '--unset', 'user.name');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      const alone = join(parent, 'home');
      await mkdir(alone);
      const fake = join(parent, 'git-without-identity');
      await writeFile(
        fake,
        `#!/bin/sh\nunset GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL EMAIL\nHOME='${alone}' XDG_CONFIG_HOME='${alone}' GIT_CONFIG_NOSYSTEM=1 exec git -c user.useConfigOnly=true "$@"\n`,
        { mode: 0o755 },
      );
      const quiet = new GitChangesReader(
        new ProgramGit(fake),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      );

      // Act
      const [, failure] = await quiet.commit(folder, [{ path: 'notes.md' }], 'Notes');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });

    it('fails outside a repository', async () => {
      // Act
      const [, failure] = await reader.commit(parent, [{ path: 'a.md' }], 'A');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });

    it('fails when the hash of the new commit cannot be read', async () => {
      // Arrange
      const fake = join(parent, 'fake-git');
      await writeFile(
        fake,
        '#!/bin/sh\nif [ "$1" = "rev-parse" ]; then exit 1; fi\ncat >/dev/null\n',
        {
          mode: 0o755,
        },
      );

      // Act
      const [, failure] = await new GitChangesReader(
        new ProgramGit(fake),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      ).commit(folder, [{ path: 'a.md' }], 'A');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });

    it('fails when the commit does not follow staging', async () => {
      // Arrange
      const fake = join(parent, 'fake-git');
      await writeFile(
        fake,
        '#!/bin/sh\nif [ "$1" = "--literal-pathspecs" ] && [ "$2" = "commit" ]; then exit 1; fi\ncat >/dev/null\n',
        {
          mode: 0o755,
        },
      );

      // Act
      const [, failure] = await new GitChangesReader(
        new ProgramGit(fake),
        models.files,
        new OfficeIgnoreFile(new GitCommand()),
      ).commit(folder, [{ path: 'a.md' }], 'A');

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
    });
  });
});
