import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import type { ConfigService } from '@nestjs/config';
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { FileNotFoundFailure } from '../../domain/models/FileNotFoundFailure';
import type { ScriptPlace } from '../../domain/models/KeptScript';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { NodeKeptScriptFiles } from './NodeKeptScriptFiles';

const FLOOR: ScriptPlace = { scope: 'floor', floorId: 'floor-1' };
const GLOBAL: ScriptPlace = { scope: 'global' };

let root: string;
let files: NodeKeptScriptFiles;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kept-scripts-'));
  files = new NodeKeptScriptFiles(
    new OfficeDataFolder(mock<ConfigService>({ get: () => ({ CUBO_DATA_DIR: root }) })),
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('NodeKeptScriptFiles', () => {
  describe('happy path', () => {
    it('places a floor’s scripts in its folder and the global ones in the global folder', () => {
      // Act
      const paths = [files.pathOf(FLOOR, 'a.mjs'), files.pathOf(GLOBAL, 'b.py')];

      // Assert
      expect(paths).toEqual([
        join(root, 'floors', 'floor-1', 'scripts', 'a.mjs'),
        join(root, 'global', 'scripts', 'b.py'),
      ]);
    });

    it('writes a script and reads it back as it was', async () => {
      // Act
      const [, failure] = await files.write(FLOOR, 'a.py', "print('é')\n");
      const [text] = await files.read(FLOOR, 'a.py');

      // Assert
      expect({ failure, text }).toEqual({ failure: undefined, text: "print('é')\n" });
    });

    it('moves a script from a floor to the global folder, under a new name', async () => {
      // Arrange
      await files.write(FLOOR, 'a.mjs', 'x');

      // Act
      const [, failure] = await files.move(FLOOR, 'a.mjs', GLOBAL, 'b.mjs');

      // Assert
      expect({
        failure,
        before: await files.exists(FLOOR, 'a.mjs'),
        after: await files.exists(GLOBAL, 'b.mjs'),
      }).toEqual({ failure: undefined, before: false, after: true });
    });

    it('removes a script, and a script already gone, without failing', async () => {
      // Arrange
      await files.write(FLOOR, 'a.mjs', 'x');

      // Act
      const results = [await files.remove(FLOOR, 'a.mjs'), await files.remove(FLOOR, 'a.mjs')];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        there: await files.exists(FLOOR, 'a.mjs'),
      }).toEqual({ failures: [undefined, undefined], there: false });
    });

    it('removes a floor’s whole folder and leaves the global scripts', async () => {
      // Arrange
      await files.write(FLOOR, 'a.mjs', 'x');
      await files.write(GLOBAL, 'b.mjs', 'y');

      // Act
      const [, failure] = await files.removeFloor('floor-1');

      // Assert
      expect({
        failure,
        floor: await files.exists(FLOOR, 'a.mjs'),
        global: await files.exists(GLOBAL, 'b.mjs'),
      }).toEqual({ failure: undefined, floor: false, global: true });
    });

    it('removes nothing, without failing, for a floor that kept nothing', async () => {
      // Act
      const [, failure] = await files.removeFloor('floor-9');

      // Assert
      expect(failure).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('says a script that is not there is not found', async () => {
      // Act
      const [, failure] = await files.read(FLOOR, 'gone.mjs');

      // Assert
      expect(failure).toBeInstanceOf(FileNotFoundFailure);
    });

    it('fails to store what the disk refuses', async () => {
      // Arrange: a file where the floors folder should be.
      await writeFile(join(root, 'floors'), 'not a folder');

      // Act
      const failures = [
        (await files.write(FLOOR, 'a.mjs', 'x'))[1],
        (await files.read(FLOOR, 'a.mjs'))[1],
        (await files.move(FLOOR, 'a.mjs', GLOBAL, 'a.mjs'))[1],
        (await files.remove(FLOOR, 'a.mjs'))[1],
        (await files.removeFloor('floor-1'))[1],
      ];

      // Assert
      expect(failures.map((failure) => failure?.constructor)).toEqual([
        StorageFailure,
        StorageFailure,
        StorageFailure,
        StorageFailure,
        StorageFailure,
      ]);
    });
  });
});
