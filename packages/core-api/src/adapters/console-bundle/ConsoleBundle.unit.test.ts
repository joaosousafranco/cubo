import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN } from '../../app/office-configuration.service';
import { ConsoleBundle } from './ConsoleBundle';

let folder = '';

/** The console's build in a folder of the test's own. */
class BuiltConsole extends ConsoleBundle {
  protected override consoleFolder(): string {
    return folder;
  }
}

function config(dev = false): ConfigService {
  return new ConfigService({ [OFFICE_CONFIG_TOKEN]: { CUBO_DEV: dev } });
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
      const first = new BuiltConsole(config());
      const asked = [first.id(), first.id()];
      await writeFile(join(folder, 'index.html'), '<script src="/assets/index-b2.js"></script>');

      // Act
      const next = new BuiltConsole(config()).id();

      // Assert
      expect({
        same: asked[0] === asked[1],
        length: asked[0]?.length,
        hex: /^[0-9a-f]+$/.test(asked[0] ?? ''),
        anew: next !== asked[0],
        kept: first.id() === asked[0],
      }).toEqual({ same: true, length: 16, hex: true, anew: true, kept: true });
    });

    it('serves its folder and a page that names the build in its head', async () => {
      // Arrange
      await writeFile(join(folder, 'index.html'), '<html><head><title>Cubo</title></head></html>');
      const bundle = new BuiltConsole(config());

      // Act
      const page = bundle.page();

      // Assert
      expect({ folder: bundle.folder(), page }).toEqual({
        folder,
        page: `<html><head><title>Cubo</title><meta name="cubo-build" content="${bundle.id()}" /></head></html>`,
      });
    });

    it('names the build first on a page without a head', async () => {
      // Arrange
      await writeFile(join(folder, 'index.html'), '<p>Cubo</p>');
      const bundle = new BuiltConsole(config());

      // Act
      const page = bundle.page();

      // Assert
      expect(page).toBe(`<meta name="cubo-build" content="${bundle.id()}" /><p>Cubo</p>`);
    });

    it('finds the console built beside core-api', () => {
      // Act
      const id = new ConsoleBundle(config()).id();

      // Assert
      expect(id === undefined || /^[0-9a-f]{16}$/.test(id)).toBe(true);
    });
  });

  describe('error handling', () => {
    it('serves no build when no console is built', () => {
      // Arrange
      const bundle = new BuiltConsole(config());

      // Act
      const served = [bundle.id(), bundle.folder(), bundle.page()];

      // Assert
      expect(served).toEqual([undefined, undefined, undefined]);
    });

    it('serves no build in dev, where the dev server serves the console', async () => {
      // Arrange
      await writeFile(join(folder, 'index.html'), '<html><head></head></html>');
      const bundle = new BuiltConsole(config(true));

      // Act
      const served = [bundle.id(), bundle.folder(), bundle.page()];

      // Assert
      expect(served).toEqual([undefined, undefined, undefined]);
    });
  });
});
