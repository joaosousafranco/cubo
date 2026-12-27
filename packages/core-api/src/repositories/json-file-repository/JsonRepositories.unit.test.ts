import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { App } from '../../domain/models/App';
import type { Design } from '../../domain/models/Design';
import type { FloorChat } from '../../domain/models/FloorChat';
import type { KeptScript } from '../../domain/models/KeptScript';
import type { MaterializedSet } from '../../domain/models/MaterializedSet';
import type { NotebookEntry } from '../../domain/models/NotebookEntry';
import type { Rule } from '../../domain/models/Rule';
import type { SpecCapability } from '../../domain/models/SpecCapability';
import type { SpecChange } from '../../domain/models/SpecChange';
import type { StaffMember } from '../../domain/models/StaffMember';
import type { Task } from '../../domain/models/Task';
import type { ToolProposal } from '../../domain/models/ToolProposal';
import type { Identified, Repository } from '../../domain/ports/Repository';
import type { ActingRecord } from '../../domain/services/acting-log/ActingLog';
import { JsonActingRecordsRepository } from '../acting-records-repository/JsonActingRecordsRepository';
import { JsonAgentTypeSeedsRepository } from '../agent-type-seeds-repository/JsonAgentTypeSeedsRepository';
import { JsonAgentTypesRepository } from '../agent-types-repository/JsonAgentTypesRepository';
import { JsonAppsRepository } from '../apps-repository/JsonAppsRepository';
import { JsonConnectorSecretsRepository } from '../connector-secrets-repository/JsonConnectorSecretsRepository';
import { JsonConnectorsRepository } from '../connectors-repository/JsonConnectorsRepository';
import { JsonDesignsRepository } from '../designs-repository/JsonDesignsRepository';
import { JsonEventLogRepository } from '../event-log-repository/JsonEventLogRepository';
import { JsonEventSourceSecretsRepository } from '../event-source-secrets-repository/JsonEventSourceSecretsRepository';
import { JsonEventSourcesRepository } from '../event-sources-repository/JsonEventSourcesRepository';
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
import { JsonSpecChangeRepository } from '../spec-change-repository/JsonSpecChangeRepository';
import { JsonSpecRepository } from '../spec-repository/JsonSpecRepository';
import { JsonStaffRepository } from '../staff-repository/JsonStaffRepository';
import { JsonTasksRepository } from '../tasks-repository/JsonTasksRepository';
import { JsonToolProposalsRepository } from '../tool-proposals-repository/JsonToolProposalsRepository';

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
    ['event-log.json', (folder: OfficeDataFolder) => new JsonEventLogRepository(folder)],
    [
      'event-source-secrets.json',
      (folder: OfficeDataFolder) => new JsonEventSourceSecretsRepository(folder),
    ],
    ['event-sources.json', (folder: OfficeDataFolder) => new JsonEventSourcesRepository(folder)],
    ['guard-rails.json', (folder: OfficeDataFolder) => new JsonGuardRailsRepository(folder)],
    ['harnesses.json', (folder: OfficeDataFolder) => new JsonHarnessesRepository(folder)],
    ['playbook-seeds.json', (folder: OfficeDataFolder) => new JsonPlaybookSeedsRepository(folder)],
    ['playbooks.json', (folder: OfficeDataFolder) => new JsonPlaybooksRepository(folder)],
    ['skill-seeds.json', (folder: OfficeDataFolder) => new JsonSkillSeedsRepository(folder)],
    ['skill-sources.json', (folder: OfficeDataFolder) => new JsonSkillSourcesRepository(folder)],
    ['skills.json', (folder: OfficeDataFolder) => new JsonSkillsRepository(folder)],
  ])('keeps its items in %s of the global folder', async (file, make) => {
    // Arrange
    const folder = mock<OfficeDataFolder>({
      globalPath: (...segments: string[]) => join(root, 'global', ...segments),
    });
    await mkdir(join(root, 'global'));
    await writeFile(join(root, 'global', file), JSON.stringify([{ id: 'a' }, { id: 'b' }]));
    const repository = make(folder);

    // Act
    const [listed] = await repository.list();
    await repository.remove('a');

    // Assert
    expect({
      listed,
      kept: JSON.parse(await readFile(join(root, 'global', file), 'utf8')),
    }).toEqual({
      listed: [{ id: 'a' }, { id: 'b' }],
      kept: [{ id: 'b' }],
    });
  });
});

type Split = {
  file: string;
  floor: object;
  global?: object;
  saveFloor: (folder: OfficeDataFolder, files: FloorDataFiles) => Promise<unknown>;
  saveGlobal?: (folder: OfficeDataFolder, files: FloorDataFiles) => Promise<unknown>;
};

function split<T extends Identified>(
  file: string,
  make: (folder: OfficeDataFolder, files: FloorDataFiles) => Repository<T>,
  floor: T,
  global?: T,
): Split {
  return {
    file,
    floor,
    global,
    saveFloor: (folder, files) => make(folder, files).save(floor),
    saveGlobal: global ? (folder, files) => make(folder, files).save(global) : undefined,
  };
}

const splits: [string, Split][] = [
  [
    'tasks',
    split(
      'tasks.json',
      (folder, files) => new JsonTasksRepository(folder, files),
      mock<Task>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'staff',
    split(
      'staff.json',
      (folder, files) => new JsonStaffRepository(folder, files),
      mock<StaffMember>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'floor chats',
    split(
      'chats.json',
      (folder, files) => new JsonFloorChatsRepository(folder, files),
      mock<FloorChat>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'notebook',
    split(
      'notebook.json',
      (folder, files) => new JsonNotebookRepository(folder, files),
      mock<NotebookEntry>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'spec',
    split(
      'spec.json',
      (folder, files) => new JsonSpecRepository(folder, files),
      mock<SpecCapability>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'spec changes',
    split(
      'spec-changes.json',
      (folder, files) => new JsonSpecChangeRepository(folder, files),
      mock<SpecChange>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'acting records',
    split(
      'acting.json',
      (folder, files) => new JsonActingRecordsRepository(folder, files),
      mock<ActingRecord>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'lead entries',
    split(
      'lead.json',
      (folder, files) => new JsonLeadEntriesRepository(folder, files),
      mock<LeadEntry>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'designs',
    split(
      'designs.json',
      (folder, files) => new JsonDesignsRepository(folder, files),
      mock<Design>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'materialized sets',
    split(
      'materialized.json',
      (folder, files) => new JsonMaterializedSetsRepository(folder, files),
      mock<MaterializedSet>({ id: 'floor-1:.claude' }),
    ),
  ],
  [
    'rules',
    split(
      'rules.json',
      (folder, files) => new JsonRulesRepository(folder, files),
      mock<Rule>({ id: 'a', floorId: 'floor-1' }),
      mock<Rule>({ id: 'g' }),
    ),
  ],
  [
    'apps',
    split(
      'apps.json',
      (folder, files) => new JsonAppsRepository(folder, files),
      mock<App>({ id: 'a', floorId: 'floor-1' }),
      mock<App>({ id: 'g', floorId: 'floor-1', global: true }),
    ),
  ],
  [
    'tool proposals',
    split(
      'tools.json',
      (folder, files) => new JsonToolProposalsRepository(folder, files),
      mock<ToolProposal>({ id: 'a', floorId: 'floor-1' }),
    ),
  ],
  [
    'kept scripts',
    split(
      'scripts.json',
      (folder, files) => new JsonKeptScriptsRepository(folder, files),
      mock<KeptScript>({ id: 'a', floorId: 'floor-1', scope: 'floor' }),
      mock<KeptScript>({ id: 'g', floorId: 'floor-1', scope: 'global' }),
    ),
  ],
];

function realFolder(): OfficeDataFolder {
  const config = { get: () => ({ CUBO_DATA_DIR: root }) };
  return new OfficeDataFolder(mock<ConstructorParameters<typeof OfficeDataFolder>[0]>(config));
}

async function floorFolder(id: string): Promise<void> {
  await mkdir(join(root, 'floors', id), { recursive: true });
  await writeFile(join(root, 'floors', id, 'floor.json'), JSON.stringify({ id }));
}

describe('floor split JSON repositories', () => {
  it.each(splits)('%s saves a record under its floor', async (_, spec) => {
    // Arrange
    const folder = realFolder();

    // Act
    await spec.saveFloor(folder, new FloorDataFiles(folder));

    // Assert
    const kept = JSON.parse(await readFile(join(root, 'floors', 'floor-1', spec.file), 'utf8'));
    expect(kept).toEqual([spec.floor]);
  });

  it.each(splits.filter(([, spec]) => spec.saveGlobal))(
    '%s saves an office-wide record under global',
    async (_, spec) => {
      // Arrange
      const folder = realFolder();

      // Act
      await spec.saveGlobal?.(folder, new FloorDataFiles(folder));

      // Assert
      const kept = JSON.parse(await readFile(join(root, 'global', spec.file), 'utf8'));
      expect(kept).toEqual([spec.global]);
    },
  );

  it('reads back a rule written as a sentence with its outcome', async () => {
    // Arrange
    await floorFolder('floor-1');
    const folder = realFolder();
    const rule: Rule = {
      id: 'a',
      kind: 'sentence',
      title: 'Ask me before anything is published',
      text: 'Ask me before anything is published',
      outcome: 'ask',
      floorId: 'floor-1',
      builtIn: false,
      createdAt: '2026-12-27T10:00:00.000Z',
    };
    await new JsonRulesRepository(folder, new FloorDataFiles(folder)).save(rule);

    // Act
    const [listed] = await new JsonRulesRepository(folder, new FloorDataFiles(folder)).list();

    // Assert
    expect(listed).toEqual([rule]);
  });

  it('moves an app that becomes global out of its floor file', async () => {
    // Arrange
    await floorFolder('floor-1');
    const folder = realFolder();
    const files = new FloorDataFiles(folder);
    const repository = new JsonAppsRepository(folder, files);
    await repository.save(mock<App>({ id: 'a', floorId: 'floor-1' }));

    // Act
    await repository.save(mock<App>({ id: 'a', floorId: 'floor-1', global: true }));

    // Assert
    const fresh = new JsonAppsRepository(folder, new FloorDataFiles(folder));
    const [listed] = await fresh.list();
    const onFloor = JSON.parse(
      await readFile(join(root, 'floors', 'floor-1', 'apps.json'), 'utf8'),
    );
    const inGlobal = JSON.parse(await readFile(join(root, 'global', 'apps.json'), 'utf8'));
    expect({ onFloor, inGlobal, listed, count: listed?.length }).toEqual({
      onFloor: [],
      inGlobal: [{ id: 'a', floorId: 'floor-1', global: true }],
      listed: [{ id: 'a', floorId: 'floor-1', global: true }],
      count: 1,
    });
  });

  it('moves a kept script that becomes global out of its floor file', async () => {
    // Arrange
    await floorFolder('floor-1');
    const folder = realFolder();
    const repository = new JsonKeptScriptsRepository(folder, new FloorDataFiles(folder));
    await repository.save(mock<KeptScript>({ id: 'a', floorId: 'floor-1', scope: 'floor' }));

    // Act
    await repository.save(mock<KeptScript>({ id: 'a', floorId: 'floor-1', scope: 'global' }));

    // Assert
    const fresh = new JsonKeptScriptsRepository(folder, new FloorDataFiles(folder));
    const [listed] = await fresh.list();
    const onFloor = JSON.parse(
      await readFile(join(root, 'floors', 'floor-1', 'scripts.json'), 'utf8'),
    );
    const inGlobal = JSON.parse(await readFile(join(root, 'global', 'scripts.json'), 'utf8'));
    expect({ onFloor, inGlobal, listed, count: listed?.length }).toEqual({
      onFloor: [],
      inGlobal: [{ id: 'a', floorId: 'floor-1', scope: 'global' }],
      listed: [{ id: 'a', floorId: 'floor-1', scope: 'global' }],
      count: 1,
    });
  });
});
