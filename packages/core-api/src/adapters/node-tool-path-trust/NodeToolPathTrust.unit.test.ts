import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../domain/models/Floor';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { TrustedToolFolders } from '../../domain/models/TrustedToolFolders';
import type { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { NodeToolPathTrust } from './NodeToolPathTrust';

/** The trusted folders of the test: the temp folders, not the machine's. */
class RootedFolders extends TrustedToolFolders {
  constructor(private readonly trusted: readonly string[]) {
    super();
  }
  override roots(): readonly string[] {
    return this.trusted;
  }
}

async function office() {
  const base = await mkdtemp(join(tmpdir(), 'cubo-trust-'));
  const folder = (name: string) =>
    mkdir(join(base, name), { recursive: true }).then(() => join(base, name));
  const [trusted, untrusted, data, floor] = await Promise.all(
    ['trusted', 'untrusted', 'data', 'floor'].map(folder),
  );
  const program = async (dir: string | undefined, name = 'jq') => {
    const path = join(dir!, name);
    await writeFile(path, '');
    return path;
  };
  const floors = mock<FloorsRepository>({
    list: async () => Ok([{ id: 'f', path: floor! } as Floor]),
  });
  const trust = (list: FloorsRepository = floors, roots: readonly string[] = [trusted!]) =>
    new NodeToolPathTrust(new RootedFolders(roots), mock<OfficeDataFolder>({ root: data! }), list);
  return { base, trusted, untrusted, data, floor, program, trust };
}

describe('NodeToolPathTrust', () => {
  describe('trusts', () => {
    it('trusts a program in a trusted folder', async () => {
      // Arrange
      const { trusted, program, trust } = await office();

      // Act
      const trusts = await trust().trusts(await program(trusted));

      // Assert
      expect(trusts).toBe(true);
    });

    it('does not trust a program in an untrusted folder', async () => {
      // Arrange
      const { untrusted, program, trust } = await office();

      // Act
      const trusts = await trust().trusts(await program(untrusted));

      // Assert
      expect(trusts).toBe(false);
    });

    it('does not trust a path that is not there', async () => {
      // Arrange
      const { trusted, trust } = await office();

      // Act
      const trusts = await trust().trusts(join(trusted!, 'missing'));

      // Assert
      expect(trusts).toBe(false);
    });

    it.skipIf(process.platform === 'win32')(
      'trusts a link in an untrusted folder that leads into a trusted one',
      async () => {
        // Arrange
        const { trusted, untrusted, program, trust } = await office();
        const link = join(untrusted!, 'jq');
        await symlink(await program(trusted), link);

        // Act
        const trusts = await trust().trusts(link);

        // Assert
        expect(trusts).toBe(true);
      },
    );

    it.skipIf(process.platform === 'win32')(
      'does not trust a link in a trusted folder that leads into an untrusted one',
      async () => {
        // Arrange
        const { trusted, untrusted, program, trust } = await office();
        const link = join(trusted!, 'jq');
        await symlink(await program(untrusted), link);

        // Act
        const trusts = await trust().trusts(link);

        // Assert
        expect(trusts).toBe(false);
      },
    );

    it.skipIf(process.platform === 'win32')(
      'trusts a program under a trusted folder that is itself a link, as /bin is on many systems',
      async () => {
        // Arrange
        const { base, trusted, program, trust } = await office();
        const path = await program(trusted);
        const viaLink = join(base, 'via');
        await symlink(trusted!, viaLink);

        // Act
        const trusts = await trust(undefined, [viaLink]).trusts(path);

        // Assert
        expect(trusts).toBe(true);
      },
    );

    it('refuses a program in the office’s data folder even when it sits under a trusted folder', async () => {
      // Arrange
      const { data, program, trust } = await office();

      // Act
      const trusts = await trust(undefined, [data!]).trusts(await program(data));

      // Assert
      expect(trusts).toBe(false);
    });

    it('refuses a program in a floor’s folder even when it sits under a trusted folder', async () => {
      // Arrange
      const { floor, program, trust } = await office();

      // Act
      const trusts = await trust(undefined, [floor!]).trusts(await program(floor));

      // Assert
      expect(trusts).toBe(false);
    });

    it('refuses a program in the folder where a floor’s task worktrees go, beside the floor', async () => {
      // Arrange
      const { base, floor, program, trust } = await office();
      const worktrees = `${floor}.worktrees`;
      await mkdir(worktrees);

      // Act
      const trusts = await trust(undefined, [base]).trusts(await program(worktrees));

      // Assert
      expect(trusts).toBe(false);
    });

    it('trusts nothing when the floors cannot be listed: it cannot tell which folders are the office’s', async () => {
      // Arrange
      const { trusted, program, trust } = await office();
      const broken = mock<FloorsRepository>({ list: async () => Fail(new StorageFailure('disk')) });

      // Act
      const trusts = await trust(broken).trusts(await program(trusted));

      // Assert
      expect(trusts).toBe(false);
    });
  });
});
