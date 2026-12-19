import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../domain/models/Floor';
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { JsonFloorsRepository } from './JsonFloorsRepository';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-floors-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function repositoryOver(): { repository: JsonFloorsRepository; files: FloorDataFiles } {
  const config = { get: () => ({ CUBO_DATA_DIR: root }) };
  const folder = new OfficeDataFolder(
    mock<ConstructorParameters<typeof OfficeDataFolder>[0]>(config),
  );
  const files = new FloorDataFiles(folder);
  return { repository: new JsonFloorsRepository(folder, files), files };
}

async function floorFile(folderName: string, content: string): Promise<void> {
  await mkdir(join(root, 'floors', folderName), { recursive: true });
  await writeFile(join(root, 'floors', folderName, 'floor.json'), content);
}

const floor = (id: string): Floor => mock<Floor>({ id, name: id });

describe('JsonFloorsRepository', () => {
  it('lists the floors of the floor folders', async () => {
    // Arrange
    await floorFile('floor-1', JSON.stringify({ id: 'floor-1', name: 'One' }));
    await floorFile('floor-2', JSON.stringify({ id: 'floor-2', name: 'Two' }));
    const { repository } = repositoryOver();

    // Act
    const [listed] = await repository.list();
    const [one] = await repository.get('floor-1');

    // Assert
    expect({ ids: listed?.map((f) => f.id).sort(), one: one?.name }).toEqual({
      ids: ['floor-1', 'floor-2'],
      one: 'One',
    });
  });

  it('writes no floor.json into a floor removed this run', async () => {
    // Arrange
    await floorFile('floor-1', JSON.stringify({ id: 'floor-1', name: 'One' }));
    const { repository, files } = repositoryOver();
    await repository.list();
    await files.remove('floor-1');

    // Act
    const [, failure] = await repository.save(floor('floor-1'));

    // Assert
    const exists = await access(join(root, 'floors', 'floor-1')).then(
      () => true,
      () => false,
    );
    expect({ failure, exists }).toEqual({ failure: undefined, exists: false });
  });

  it('saves a floor to its floor.json', async () => {
    // Arrange
    const { repository } = repositoryOver();
    await repository.save(mock<Floor>({ id: 'floor-1', name: 'Old' }));

    // Act
    await repository.save(floor('floor-1'));

    // Assert
    const kept = JSON.parse(await readFile(join(root, 'floors', 'floor-1', 'floor.json'), 'utf8'));
    expect(kept).toEqual({ id: 'floor-1', name: 'floor-1' });
  });

  it("skips a floor.json whose id is no longer its folder's name once listed", async () => {
    // Arrange
    await floorFile('floor-1', JSON.stringify({ id: 'other' }));
    const { repository, files } = repositoryOver();
    vi.spyOn(files, 'floorIds').mockResolvedValue(['floor-1']);

    // Act
    const [listed] = await repository.list();

    // Assert
    expect(listed).toEqual([]);
  });

  it('skips a floor.json it can no longer read once listed', async () => {
    // Arrange
    await floorFile('floor-1', '{ not json');
    await floorFile('floor-2', 'null');
    const { repository, files } = repositoryOver();
    vi.spyOn(files, 'floorIds').mockResolvedValue(['floor-1', 'floor-2']);

    // Act
    const [listed] = await repository.list();

    // Assert
    expect(listed).toEqual([]);
  });

  it('remove leaves the folder for the data folders to delete', async () => {
    // Arrange
    await floorFile('floor-1', JSON.stringify({ id: 'floor-1' }));
    await writeFile(join(root, 'floors', 'floor-1', 'tasks.json'), '[]');
    const { repository } = repositoryOver();
    await repository.list();

    // Act
    await repository.remove('floor-1');

    // Assert
    const [listed] = await repository.list();
    const folderKept = await access(join(root, 'floors', 'floor-1', 'tasks.json')).then(
      () => true,
      () => false,
    );
    const floorKept = await access(join(root, 'floors', 'floor-1', 'floor.json')).then(
      () => true,
      () => false,
    );
    expect({ listed, folderKept, floorKept }).toEqual({
      listed: [],
      folderKept: true,
      floorKept: false,
    });
  });

  it('lets go of a floor when its data folder is removed', async () => {
    // Arrange
    const { repository, files } = repositoryOver();
    await repository.save(floor('floor-1'));

    // Act
    await files.remove('floor-1');

    // Assert
    const [listed] = await repository.list();
    expect(listed).toEqual([]);
  });
  it('keeps no file of a floor it removed', async () => {
    // Arrange
    const { repository } = repositoryOver();
    await repository.save(floor('floor-1'));

    // Act
    const [, failure] = await repository.remove('nope');
    await repository.remove('floor-1');

    // Assert
    expect({ failure, files: repository['files'].size }).toEqual({ failure: undefined, files: 0 });
  });
});
