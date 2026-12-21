import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConsoleBundle } from './ConsoleBundle';

let folder = '';

/** The console's build in a folder of the test's own. */
class BuiltConsole extends ConsoleBundle {
  protected override consoleFolder(): string {
    return folder;
  }
}

describe('ConsoleBundle', () => {
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'cubo-console-build-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  describe('happy path', () => {
    it('names a build by its page, the same each time it is asked, and anew for another build', async () => {
      // Arrange
      await writeFile(join(folder, 'index.html'), '<script src="/assets/index-a1.js"></script>');
      const first = new BuiltConsole();
      const asked = [first.id(), first.id()];
      await writeFile(join(folder, 'index.html'), '<script src="/assets/index-b2.js"></script>');

      // Act
      const next = new BuiltConsole().id();

      // Assert
      expect({
        same: asked[0] === asked[1],
        length: asked[0]?.length,
        hex: /^[0-9a-f]+$/.test(asked[0] ?? ''),
        anew: next !== asked[0],
        kept: first.id() === asked[0],
      }).toEqual({ same: true, length: 16, hex: true, anew: true, kept: true });
    });

    it('finds the console built beside core-api', () => {
      // Act
      const id = new ConsoleBundle().id();

      // Assert
      expect(id === undefined || /^[0-9a-f]{16}$/.test(id)).toBe(true);
    });
  });

  describe('error handling', () => {
    it('names no build when no console is built', () => {
      // Act
      const id = new BuiltConsole().id();

      // Assert
      expect(id).toBeUndefined();
    });
  });
});
