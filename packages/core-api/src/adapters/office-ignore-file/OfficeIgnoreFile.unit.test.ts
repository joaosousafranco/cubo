import { existsSync } from 'node:fs';
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GitCommand } from '../git-command/GitCommand';
import { OfficeIgnoreFile } from './OfficeIgnoreFile';

const SCRATCH = 'attachments/\nscripts/\nproposals/\n.gitignore\n';

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('OfficeIgnoreFile', () => {
  let folder: string;
  let office: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-office-ignore-'));
    office = join(folder, '.cubo');
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  describe('happy path', () => {
    it('writes the scratch rules where there is no ignore file yet', async () => {
      // Arrange
      const ignore = new OfficeIgnoreFile(new GitCommand());

      // Act
      await ignore.ignoreScratch(folder);

      // Assert
      expect(await readFile(join(office, '.gitignore'), 'utf8')).toBe(SCRATCH);
    });

    it.each(['*', '*\n', '  *  \n\n', '\n*\r\n'])(
      'replaces an old ignore file of only %j, which hid the apps too',
      async (old) => {
        // Arrange
        await mkdir(office);
        await writeFile(join(office, '.gitignore'), old);
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        await ignore.ignoreScratch(folder);
        const created = await readFile(join(office, '.gitignore'), 'utf8');
        await writeFile(join(office, '.gitignore'), old);
        await ignore.replaceOld(folder);

        // Assert
        expect({
          created,
          replaced: await readFile(join(office, '.gitignore'), 'utf8'),
        }).toEqual({ created: SCRATCH, replaced: SCRATCH });
      },
    );

    it.each(['attachments/\n', '*\n!apps/\n', '**\n'])(
      'leaves an ignore file of other content, %j, as it is',
      async (own) => {
        // Arrange
        await mkdir(office);
        await writeFile(join(office, '.gitignore'), own);
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        await ignore.ignoreScratch(folder);
        await ignore.replaceOld(folder);

        // Assert
        expect(await readFile(join(office, '.gitignore'), 'utf8')).toBe(own);
      },
    );

    it('replaces an old ignore file the repository does not track, and leaves one it tracks', async () => {
      // Arrange: a repository that keeps an old `*` ignore file, and a checkout of it with an old one of its own.
      const tracked = join(folder, 'tracked');
      const loose = join(folder, 'loose');
      for (const repository of [tracked, loose]) {
        await mkdir(join(repository, '.cubo'), { recursive: true });
        await git(repository, 'init', '-q', '-b', 'main');
        await writeFile(join(repository, '.cubo', '.gitignore'), '*\n');
      }
      await git(tracked, 'add', '--force', '.cubo/.gitignore');
      const ignore = new OfficeIgnoreFile(new GitCommand());

      // Act
      await ignore.ignoreScratch(tracked);
      await ignore.replaceOld(tracked);
      await ignore.ignoreScratch(loose);

      // Assert
      expect({
        tracked: await readFile(join(tracked, '.cubo', '.gitignore'), 'utf8'),
        loose: await readFile(join(loose, '.cubo', '.gitignore'), 'utf8'),
      }).toEqual({ tracked: '*\n', loose: SCRATCH });
    });

    it('replaces an old ignore file with a new file, leaving another name of the old one as it was', async () => {
      // Arrange: the old ignore file is also a file outside the checkout, by a hard link.
      const outside = join(folder, 'outside');
      await writeFile(outside, '*\n');
      await mkdir(office);
      await link(outside, join(office, '.gitignore'));

      // Act
      await new OfficeIgnoreFile(new GitCommand()).ignoreScratch(folder);

      // Assert: nothing is left behind of the temporary file it renamed over the old one.
      expect({
        ignore: await readFile(join(office, '.gitignore'), 'utf8'),
        outside: await readFile(outside, 'utf8'),
        office: await readdir(office),
      }).toEqual({ ignore: SCRATCH, outside: '*\n', office: ['.gitignore'] });
    });

    it('only replaces an old ignore file: where there is none, it writes none', async () => {
      // Arrange
      await mkdir(office);

      // Act
      await new OfficeIgnoreFile(new GitCommand()).replaceOld(folder);

      // Assert
      expect(existsSync(join(office, '.gitignore'))).toBe(false);
    });
  });

  describe('error handling', () => {
    it.skipIf(process.platform === 'win32')(
      'writes nothing through a .cubo that is a link',
      async () => {
        // Arrange
        const elsewhere = join(folder, 'elsewhere');
        await mkdir(elsewhere);
        await writeFile(join(elsewhere, '.gitignore'), '*\n');
        await symlink(elsewhere, office);
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        await ignore.ignoreScratch(folder);
        await ignore.replaceOld(folder);

        // Assert
        expect(await readFile(join(elsewhere, '.gitignore'), 'utf8')).toBe('*\n');
      },
    );

    it.skipIf(process.platform === 'win32')(
      'writes nothing through an ignore file that is a link, broken or not',
      async () => {
        // Arrange
        const broken = join(folder, 'broken');
        const linked = join(folder, 'linked');
        const target = join(folder, 'old-ignore');
        await writeFile(target, '*\n');
        for (const [checkout, to] of [
          [broken, join(folder, 'nowhere')],
          [linked, target],
        ] as const) {
          await mkdir(join(checkout, '.cubo'), { recursive: true });
          await symlink(to, join(checkout, '.cubo', '.gitignore'));
        }
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        for (const checkout of [broken, linked]) {
          await ignore.ignoreScratch(checkout);
          await ignore.replaceOld(checkout);
        }

        // Assert
        expect({
          nowhere: existsSync(join(folder, 'nowhere')),
          target: await readFile(target, 'utf8'),
        }).toEqual({ nowhere: false, target: '*\n' });
      },
    );

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'leaves an ignore file it cannot read as it is',
      async () => {
        // Arrange
        await mkdir(office);
        await writeFile(join(office, '.gitignore'), '*\n');
        await chmod(join(office, '.gitignore'), 0o200);
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        await ignore.ignoreScratch(folder);
        await chmod(join(office, '.gitignore'), 0o600);

        // Assert
        expect(await readFile(join(office, '.gitignore'), 'utf8')).toBe('*\n');
      },
    );

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'gives up quietly when .cubo may not be written to',
      async () => {
        // Arrange
        await mkdir(office, { mode: 0o500 });
        const ignore = new OfficeIgnoreFile(new GitCommand());

        // Act
        const done = ignore.ignoreScratch(folder);

        // Assert
        await expect(done).resolves.toBeUndefined();
        await chmod(office, 0o700);
        expect(existsSync(join(office, '.gitignore'))).toBe(false);
      },
    );

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'leaves an old ignore file as it is when .cubo may not be written to',
      async () => {
        // Arrange
        await mkdir(office);
        await writeFile(join(office, '.gitignore'), '*\n');
        await chmod(office, 0o500);

        // Act
        const done = new OfficeIgnoreFile(new GitCommand()).ignoreScratch(folder);

        // Assert
        await expect(done).resolves.toBeUndefined();
        await chmod(office, 0o700);
        expect(await readdir(office)).toEqual(['.gitignore']);
      },
    );

    it('gives up quietly when the ignore file cannot be written', async () => {
      // Arrange
      await mkdir(join(office, '.gitignore'), { recursive: true });

      // Act
      const done = new OfficeIgnoreFile(new GitCommand()).ignoreScratch(folder);

      // Assert
      await expect(done).resolves.toBeUndefined();
    });

    it('does nothing where there is no .cubo, nor a folder to make one in', async () => {
      // Arrange
      const file = join(folder, 'file');
      await writeFile(file, 'not a folder');
      const ignore = new OfficeIgnoreFile(new GitCommand());

      // Act
      await ignore.ignoreScratch(file);
      await ignore.replaceOld(folder);

      // Assert
      expect(existsSync(office)).toBe(false);
    });
  });
});
