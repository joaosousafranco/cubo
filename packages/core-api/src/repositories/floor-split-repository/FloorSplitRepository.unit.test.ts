import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { FloorDataFiles } from './FloorDataFiles';
import { FloorSplitRepository } from './FloorSplitRepository';

type Thing = { id: string; floorId?: string };

class Things extends FloorSplitRepository<Thing> {
  constructor(folder: OfficeDataFolder, files: FloorDataFiles, withGlobal = true) {
    super(folder, files, 'things.json', withGlobal);
  }

  protected placeOf(item: Thing): string | undefined {
    return item.floorId;
  }
}

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-floor-split-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function folderOver(): OfficeDataFolder {
  const config = { get: () => ({ CUBO_DATA_DIR: root }) };
  return new OfficeDataFolder(mock<ConstructorParameters<typeof OfficeDataFolder>[0]>(config));
}

function repositoryOver(withGlobal = true, files = new FloorDataFiles(folderOver())): Things {
  return new Things(folderOver(), files, withGlobal);
}

async function floorFile(id: string, content?: string, floorJsonId = id): Promise<string> {
  await mkdir(join(root, 'floors', id), { recursive: true });
  await writeFile(join(root, 'floors', id, 'floor.json'), JSON.stringify({ id: floorJsonId }));
  const path = join(root, 'floors', id, 'things.json');
  if (content !== undefined) await writeFile(path, content);
  return path;
}

async function globalFile(content: string): Promise<void> {
  await mkdir(join(root, 'global'), { recursive: true });
  await writeFile(join(root, 'global', 'things.json'), content);
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe('FloorSplitRepository', () => {
  describe('happy path', () => {
    it('lists the records of every floor folder and the global file', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      await floorFile('b', JSON.stringify([{ id: '2', floorId: 'b' }]));
      await globalFile(JSON.stringify([{ id: '3' }]));
      const repository = repositoryOver();

      // Act
      const [listed] = await repository.list();

      // Assert
      expect([...(listed ?? [])].sort((x, y) => x.id.localeCompare(y.id))).toEqual([
        { id: '1', floorId: 'a' },
        { id: '2', floorId: 'b' },
        { id: '3' },
      ]);
    });

    it('gets a record by its id', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      const repository = repositoryOver();

      // Act
      const [found] = await repository.get('1');

      // Assert
      expect(found).toEqual({ id: '1', floorId: 'a' });
    });

    it('saves a record only to its floor file', async () => {
      // Arrange
      await floorFile('a');
      await floorFile('b');
      const repository = repositoryOver();

      // Act
      await repository.save({ id: '1', floorId: 'a' });

      // Assert
      expect({
        a: JSON.parse(await readFile(join(root, 'floors', 'a', 'things.json'), 'utf8')),
        b: await exists(join(root, 'floors', 'b', 'things.json')),
        global: await exists(join(root, 'global', 'things.json')),
      }).toEqual({ a: [{ id: '1', floorId: 'a' }], b: false, global: false });
    });

    it('moves a record whose place changed', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.save({ id: '1', floorId: 'a' });

      // Act
      await repository.save({ id: '1' });

      // Assert
      const [fresh] = await repositoryOver().list();
      expect({
        a: JSON.parse(await readFile(join(root, 'floors', 'a', 'things.json'), 'utf8')),
        global: JSON.parse(await readFile(join(root, 'global', 'things.json'), 'utf8')),
        fresh,
      }).toEqual({ a: [], global: [{ id: '1' }], fresh: [{ id: '1' }] });
    });

    it('keeps a record in its file when saved again in the same place', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.save({ id: '1', floorId: 'a' });

      // Act
      await repository.save({ id: '1', floorId: 'a' });

      // Assert
      const [listed] = await repository.list();
      expect(listed).toEqual([{ id: '1', floorId: 'a' }]);
    });

    it('removes a record from the file it was in', async () => {
      // Arrange
      await floorFile(
        'a',
        JSON.stringify([
          { id: '1', floorId: 'a' },
          { id: '2', floorId: 'a' },
        ]),
      );
      const repository = repositoryOver();

      // Act
      await repository.remove('1');

      // Assert
      expect(JSON.parse(await readFile(join(root, 'floors', 'a', 'things.json'), 'utf8'))).toEqual([
        { id: '2', floorId: 'a' },
      ]);
    });

    it('removes a record from every file that holds a copy of it', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      const stray = await floorFile(
        'b',
        JSON.stringify([
          { id: '1', floorId: 'a' },
          { id: '2', floorId: 'b' },
        ]),
      );
      const another = await floorFile('c', JSON.stringify([{ id: '1', floorId: 'a' }]));
      const repository = repositoryOver();

      // Act
      const [, failure] = await repository.remove('1');

      // Assert
      const [fresh] = await repositoryOver().get('1');
      expect({
        failure,
        fresh,
        b: JSON.parse(await readFile(stray, 'utf8')),
        c: JSON.parse(await readFile(another, 'utf8')),
      }).toEqual({ failure: undefined, fresh: undefined, b: [{ id: '2', floorId: 'b' }], c: [] });
    });

    it('writes no copy of a removed record back into a floor it forgot', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      await floorFile('b', JSON.stringify([{ id: '1', floorId: 'a' }]));
      const repository = repositoryOver();
      await repository.list();
      await repository.forgetFloor('b');
      await rm(join(root, 'floors', 'b'), { recursive: true, force: true });

      // Act
      await repository.remove('1');

      // Assert
      expect(await exists(join(root, 'floors', 'b'))).toBe(false);
    });

    it('removing an unknown record succeeds', async () => {
      // Arrange
      const repository = repositoryOver();

      // Act
      const [, failure] = await repository.remove('nope');

      // Assert
      expect(failure).toBeUndefined();
    });

    it('reads nothing from a floor folder copied in under another name and never writes it', async () => {
      // Arrange
      const both = JSON.stringify([
        { id: '1', floorId: 'a' },
        { id: '2', floorId: 'a' },
      ]);
      const live = await floorFile('a', both);
      const copy = await floorFile('a copy', both, 'a');
      const repository = repositoryOver();

      // Act
      const [listed] = await repository.list();
      await repository.save({ id: '1', floorId: 'a' });

      // Assert
      expect({
        listed,
        live: JSON.parse(await readFile(live, 'utf8')),
        copy: await readFile(copy, 'utf8'),
      }).toEqual({
        listed: [
          { id: '1', floorId: 'a' },
          { id: '2', floorId: 'a' },
        ],
        live: [
          { id: '1', floorId: 'a' },
          { id: '2', floorId: 'a' },
        ],
        copy: both,
      });
    });

    it('forgets a floor', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      await floorFile('b', JSON.stringify([{ id: '2', floorId: 'b' }]));
      const repository = repositoryOver();
      await repository.list();

      // Act
      await repository.forgetFloor('a');

      // Assert
      const [listed] = await repository.list();
      const [found] = await repository.get('1');
      expect({ listed, found }).toEqual({ listed: [{ id: '2', floorId: 'b' }], found: undefined });
    });

    it('forgets a floor it never loaded', async () => {
      // Arrange
      const repository = repositoryOver();

      // Act
      await repository.forgetFloor('zzz');

      // Assert
      const [listed] = await repository.list();
      expect(listed).toEqual([]);
    });

    it('writes nothing into a floor removed this run', async () => {
      // Arrange
      await floorFile('a');
      const files = new FloorDataFiles(folderOver());
      const repository = repositoryOver(true, files);
      await repository.list();
      await files.remove('a');

      // Act
      const [, failure] = await repository.save({ id: '1', floorId: 'a' });

      // Assert
      const [listed] = await repository.list();
      expect({ failure, listed, folder: await exists(join(root, 'floors', 'a')) }).toEqual({
        failure: undefined,
        listed: [],
        folder: false,
      });
    });

    it('does not bring back a floor whose removal began while a save waited to load', async () => {
      // Arrange
      await floorFile('a');
      const files = new FloorDataFiles(folderOver());
      const repository = repositoryOver(true, files);

      // Act
      const saving = repository.save({ id: '1', floorId: 'a' });
      const [, failure] = await files.remove('a');
      const [, saveFailure] = await saving;
      await repository.list();

      // Assert
      expect({ failure, saveFailure, folder: await exists(join(root, 'floors', 'a')) }).toEqual({
        failure: undefined,
        saveFailure: undefined,
        folder: false,
      });
    });

    it('waits for a pending write before forgetting', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.list();
      const order: string[] = [];
      const saving = repository.save({ id: '1', floorId: 'a' }).then(() => order.push('written'));

      // Act
      const forgetting = repository.forgetFloor('a').then(() => order.push('forgot'));
      await Promise.all([saving, forgetting]);

      // Assert
      expect(order).toEqual(['written', 'forgot']);
    });

    it('keeps the copy in the file of its place when a record is in two files', async () => {
      // Arrange
      const stray = await floorFile(
        'a',
        JSON.stringify([{ id: '1', floorId: 'b', copy: 'stray' }]),
      );
      await floorFile('b', JSON.stringify([{ id: '1', floorId: 'b', copy: 'right' }]));
      const repository = repositoryOver();

      // Act
      const [found] = await repository.get('1');
      await repository.save({ id: '2', floorId: 'a' });

      // Assert
      expect({ found, a: JSON.parse(await readFile(stray, 'utf8')) }).toEqual({
        found: { id: '1', floorId: 'b', copy: 'right' },
        a: [{ id: '2', floorId: 'a' }],
      });
    });

    it('keeps the copy of the first file by path when both copies are in their place', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      await globalFile(JSON.stringify([{ id: '1' }]));

      // Act
      const found = await Promise.all(
        [1, 2, 3, 4, 5].map(async () => (await repositoryOver().get('1'))[0]),
      );

      // Assert
      expect(found).toEqual(Array(5).fill({ id: '1', floorId: 'a' }));
    });
  });

  describe('error handling', () => {
    it('reports a file it cannot write when removing a record', async () => {
      // Arrange
      await floorFile('a', JSON.stringify([{ id: '1', floorId: 'a' }]));
      const repository = repositoryOver();
      await repository.list();
      await rm(join(root, 'floors', 'a', 'things.json'));
      await mkdir(join(root, 'floors', 'a', 'things.json', 'blocked'), { recursive: true });

      // Act
      const [, failure] = await repository.remove('1');

      // Assert
      expect(failure?.constructor.name).toBe('StorageFailure');
    });

    it('keeps a save that came while a failing write ran', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.list();
      await mkdir(join(root, 'global', 'things.json', 'blocked'), { recursive: true });

      // Act
      const failing = repository.save({ id: '1' });
      const saving = repository.save({ id: '1', floorId: 'a' });
      const [[, failure]] = await Promise.all([failing, saving]);

      // Assert
      const [found] = await repository.get('1');
      expect({ failure: failure?.constructor.name, found }).toEqual({
        failure: 'StorageFailure',
        found: { id: '1', floorId: 'a' },
      });
    });

    it('forgets a new record whose write failed', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.list();
      await mkdir(join(root, 'floors', 'a', 'things.json', 'blocked'), { recursive: true });

      // Act
      const [, failure] = await repository.save({ id: '1', floorId: 'a' });

      // Assert
      const [found] = await repository.get('1');
      expect({ failure: failure?.constructor.name, found }).toEqual({
        failure: 'StorageFailure',
        found: undefined,
      });
    });

    it('keeps a record where it was when the write that moves it fails', async () => {
      // Arrange
      await floorFile('a');
      const repository = repositoryOver();
      await repository.save({ id: '1', floorId: 'a' });
      await mkdir(join(root, 'global', 'things.json', 'blocked'), { recursive: true });

      // Act
      const [, failure] = await repository.save({ id: '1' });

      // Assert
      const [found] = await repository.get('1');
      await repository.save({ id: '2', floorId: 'a' });
      expect({
        failure: failure?.constructor.name,
        found,
        a: JSON.parse(await readFile(join(root, 'floors', 'a', 'things.json'), 'utf8')),
      }).toEqual({
        failure: 'StorageFailure',
        found: { id: '1', floorId: 'a' },
        a: [
          { id: '1', floorId: 'a' },
          { id: '2', floorId: 'a' },
        ],
      });
    });
    it('skips a damaged floor file and keeps loading the others', async () => {
      // Arrange
      await floorFile('a', '{oops');
      await floorFile('b', JSON.stringify([{ id: '2', floorId: 'b' }]));
      await floorFile('c', JSON.stringify({ not: 'a list' }));
      const repository = repositoryOver();

      // Act
      const [listed] = await repository.list();

      // Assert
      expect(listed).toEqual([{ id: '2', floorId: 'b' }]);
    });

    it('skips an entry of a file that is no record with an id', async () => {
      // Arrange
      await floorFile(
        'a',
        JSON.stringify([null, 5, 'text', { floorId: 'a' }, { id: 7 }, { id: '1', floorId: 'a' }]),
      );
      const repository = repositoryOver();

      // Act
      const [listed] = await repository.list();

      // Assert
      expect(listed).toEqual([{ id: '1', floorId: 'a' }]);
    });

    it('refuses to write a damaged file', async () => {
      // Arrange
      const path = await floorFile('a', '{oops');
      const repository = repositoryOver();

      // Act
      const [, failure] = await repository.save({ id: '1', floorId: 'a' });

      // Assert
      expect({
        failure: failure?.constructor.name,
        message: String(failure && 'error' in failure ? failure.error : ''),
        kept: await readFile(path, 'utf8'),
      }).toEqual({
        failure: 'StorageFailure',
        message: expect.stringContaining(path),
        kept: '{oops',
      });
    });

    it('refuses a global record when there is no global file', async () => {
      // Arrange
      const repository = repositoryOver(false);

      // Act
      const [, failure] = await repository.save({ id: '1' });

      // Assert
      expect(failure?.constructor.name).toBe('StorageFailure');
    });
  });
});
