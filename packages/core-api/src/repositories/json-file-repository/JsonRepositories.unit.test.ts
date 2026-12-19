import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';
import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { OfficeDataFolder as RealFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { JsonActingRecordsRepository } from '../acting-records-repository/JsonActingRecordsRepository';
import { JsonAgentTypeSeedsRepository } from '../agent-type-seeds-repository/JsonAgentTypeSeedsRepository';
import { JsonAgentTypesRepository } from '../agent-types-repository/JsonAgentTypesRepository';
import { JsonAppsRepository } from '../apps-repository/JsonAppsRepository';
import { JsonConnectorSecretsRepository } from '../connector-secrets-repository/JsonConnectorSecretsRepository';
import { JsonConnectorsRepository } from '../connectors-repository/JsonConnectorsRepository';
import { JsonDesignsRepository } from '../designs-repository/JsonDesignsRepository';
import { JsonFloorChatsRepository } from '../floor-chats-repository/JsonFloorChatsRepository';
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { JsonGuardRailsRepository } from '../guard-rails-repository/JsonGuardRailsRepository';
import { JsonHarnessesRepository } from '../harnesses-repository/JsonHarnessesRepository';
import { JsonKeptScriptsRepository } from '../kept-scripts-repository/JsonKeptScriptsRepository';
import { JsonLeadEntriesRepository } from '../lead-entries-repository/JsonLeadEntriesRepository';
import { JsonMaterializedSetsRepository } from '../materialized-sets-repository/JsonMaterializedSetsRepository';
import { JsonNotebookRepository } from '../notebook-repository/JsonNotebookRepository';
import { JsonPlaybookSeedsRepository } from '../playbook-seeds-repository/JsonPlaybookSeedsRepository';
import { JsonPlaybooksRepository } from '../playbooks-repository/JsonPlaybooksRepository';
import { JsonRulesRepository } from '../rules-repository/JsonRulesRepository';
import { JsonSkillSeedsRepository } from '../skill-seeds-repository/JsonSkillSeedsRepository';
import { JsonSkillSourcesRepository } from '../skill-sources-repository/JsonSkillSourcesRepository';
import { JsonSkillsRepository } from '../skills-repository/JsonSkillsRepository';
import { JsonStaffRepository } from '../staff-repository/JsonStaffRepository';
import { JsonTasksRepository } from '../tasks-repository/JsonTasksRepository';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-repositories-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('JSON repositories', () => {
  it.each([
    [
      'agent-type-seeds.json',
      (folder: OfficeDataFolder) => new JsonAgentTypeSeedsRepository(folder),
    ],
    ['agent-types.json', (folder: OfficeDataFolder) => new JsonAgentTypesRepository(folder)],
    [
      'connector-secrets.json',
      (folder: OfficeDataFolder) => new JsonConnectorSecretsRepository(folder),
    ],
    ['connectors.json', (folder: OfficeDataFolder) => new JsonConnectorsRepository(folder)],
    ['guard-rails.json', (folder: OfficeDataFolder) => new JsonGuardRailsRepository(folder)],
    ['harnesses.json', (folder: OfficeDataFolder) => new JsonHarnessesRepository(folder)],
    ['playbook-seeds.json', (folder: OfficeDataFolder) => new JsonPlaybookSeedsRepository(folder)],
    ['playbooks.json', (folder: OfficeDataFolder) => new JsonPlaybooksRepository(folder)],
    ['skill-seeds.json', (folder: OfficeDataFolder) => new JsonSkillSeedsRepository(folder)],
    ['skill-sources.json', (folder: OfficeDataFolder) => new JsonSkillSourcesRepository(folder)],
    ['skills.json', (folder: OfficeDataFolder) => new JsonSkillsRepository(folder)],
  ])('keeps its items in %s of the data folder', async (file, make) => {
    // Arrange
    const folder = mock<OfficeDataFolder>({
      path: (...segments: string[]) => join(root, ...segments),
    });
    await writeFile(join(root, file), JSON.stringify([{ id: 'a' }, { id: 'b' }]));
    const repository = make(folder);

    // Act
    const [listed] = await repository.list();
    await repository.remove('a');

    // Assert
    expect({ listed, kept: JSON.parse(await readFile(join(root, file), 'utf8')) }).toEqual({
      listed: [{ id: 'a' }, { id: 'b' }],
      kept: [{ id: 'b' }],
    });
  });
});

type Split = {
  file: string;
  make: (folder: RealFolder, files: FloorDataFiles) => { save(item: never): Promise<unknown> };
  floor: object;
  global?: object;
};

const splits: [string, Split][] = [
  [
    'tasks',
    {
      file: 'tasks.json',
      make: (f, d) => new JsonTasksRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'staff',
    {
      file: 'staff.json',
      make: (f, d) => new JsonStaffRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'floor chats',
    {
      file: 'chats.json',
      make: (f, d) => new JsonFloorChatsRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'notebook',
    {
      file: 'notebook.json',
      make: (f, d) => new JsonNotebookRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'acting records',
    {
      file: 'acting.json',
      make: (f, d) => new JsonActingRecordsRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'lead entries',
    {
      file: 'lead.json',
      make: (f, d) => new JsonLeadEntriesRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'designs',
    {
      file: 'designs.json',
      make: (f, d) => new JsonDesignsRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
    },
  ],
  [
    'materialized sets',
    {
      file: 'materialized.json',
      make: (f, d) => new JsonMaterializedSetsRepository(f, d),
      floor: { id: 'floor-1:.claude' },
    },
  ],
  [
    'rules',
    {
      file: 'rules.json',
      make: (f, d) => new JsonRulesRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
      global: { id: 'g' },
    },
  ],
  [
    'apps',
    {
      file: 'apps.json',
      make: (f, d) => new JsonAppsRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1' },
      global: { id: 'g', floorId: 'floor-1', global: true },
    },
  ],
  [
    'kept scripts',
    {
      file: 'scripts.json',
      make: (f, d) => new JsonKeptScriptsRepository(f, d),
      floor: { id: 'a', floorId: 'floor-1', scope: 'floor' },
      global: { id: 'g', floorId: 'floor-1', scope: 'global' },
    },
  ],
];

function realFolder(): RealFolder {
  const config = { get: () => ({ CUBO_DATA_DIR: root }) };
  return new RealFolder(mock<ConstructorParameters<typeof RealFolder>[0]>(config));
}

describe('floor split JSON repositories', () => {
  it.each(splits)('%s saves a record under its floor', async (_, spec) => {
    // Arrange
    const folder = realFolder();
    const repository = spec.make(folder, new FloorDataFiles(folder));

    // Act
    await repository.save(spec.floor as never);

    // Assert
    const kept = JSON.parse(await readFile(join(root, 'floors', 'floor-1', spec.file), 'utf8'));
    expect(kept).toEqual([spec.floor]);
  });

  it.each(splits.filter(([, spec]) => spec.global))(
    '%s saves an office-wide record under global',
    async (_, spec) => {
      // Arrange
      const folder = realFolder();
      const repository = spec.make(folder, new FloorDataFiles(folder));

      // Act
      await repository.save(spec.global as never);

      // Assert
      const kept = JSON.parse(await readFile(join(root, 'global', spec.file), 'utf8'));
      expect(kept).toEqual([spec.global]);
    },
  );
});
