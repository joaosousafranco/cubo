import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OfficeTesting } from '../../../test/OfficeTesting';
import { ConsoleBundle } from '../../adapters/console-bundle/ConsoleBundle';

/** Where the office looks for the console's build, as it ships; put back after each test. */
const SHIPPED = Object.getOwnPropertyDescriptor(ConsoleBundle.prototype, 'consoleFolder');

/**
 * The snapshot names the console build the office serves, so an open tab can tell it was updated: on the real server,
 * with the console's build in a folder of the test's own (never the one built beside core-api, which another build may be
 * writing meanwhile).
 */
describe('The console build the snapshot names (end to end)', () => {
  let office: OfficeTesting;
  let built = '';

  beforeEach(async () => {
    office = await OfficeTesting.create();
    built = await mkdtemp(join(tmpdir(), 'cubo-console-dist-'));
    const folder = built;
    Object.defineProperty(ConsoleBundle.prototype, 'consoleFolder', {
      value: () => folder,
      configurable: true,
    });
  });

  afterEach(async () => {
    if (SHIPPED) Object.defineProperty(ConsoleBundle.prototype, 'consoleFolder', SHIPPED);
    await office.dispose();
    await rm(built, { recursive: true, force: true });
  });

  describe('happy path', () => {
    it('names the build while it is served, the same on every snapshot, and anew once index.html changes and the office restarts', async () => {
      // Arrange
      await writeFile(join(built, 'index.html'), '<script src="/assets/index-a1.js"></script>');
      await office.start();
      const first = (await office.snapshot()).buildId;
      const again = (await office.snapshot()).buildId;
      await office.stop();
      await writeFile(join(built, 'index.html'), '<script src="/assets/index-b2.js"></script>');

      // Act
      await office.start();
      const next = (await office.snapshot()).buildId;

      // Assert
      expect({
        first: /^[0-9a-f]{16}$/.test(first ?? ''),
        same: again === first,
        anew: next !== undefined && next !== first,
      }).toEqual({ first: true, same: true, anew: true });
    }, 60_000);
  });

  describe('error handling', () => {
    it('names no build when no console is built, and the snapshot still answers', async () => {
      // Act
      await office.start();
      const snapshot = await office.snapshot();

      // Assert
      expect({ hasBuildId: 'buildId' in snapshot, floors: snapshot.floors }).toEqual({
        hasBuildId: false,
        floors: [],
      });
    }, 60_000);
  });
});
