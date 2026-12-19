import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { JsonActingRecordsRepository } from '../acting-records-repository/JsonActingRecordsRepository';
import { JsonAgentTypeSeedsRepository } from '../agent-type-seeds-repository/JsonAgentTypeSeedsRepository';
import { JsonAgentTypesRepository } from '../agent-types-repository/JsonAgentTypesRepository';
import { JsonAppsRepository } from '../apps-repository/JsonAppsRepository';
import { JsonConnectorSecretsRepository } from '../connector-secrets-repository/JsonConnectorSecretsRepository';
import { JsonConnectorsRepository } from '../connectors-repository/JsonConnectorsRepository';
import { JsonDesignsRepository } from '../designs-repository/JsonDesignsRepository';
import { JsonFloorChatsRepository } from '../floor-chats-repository/JsonFloorChatsRepository';
import { JsonFloorsRepository } from '../floors-repository/JsonFloorsRepository';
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
    ['acting.json', (folder: OfficeDataFolder) => new JsonActingRecordsRepository(folder)],
    [
      'agent-type-seeds.json',
      (folder: OfficeDataFolder) => new JsonAgentTypeSeedsRepository(folder),
    ],
    ['agent-types.json', (folder: OfficeDataFolder) => new JsonAgentTypesRepository(folder)],
    ['apps.json', (folder: OfficeDataFolder) => new JsonAppsRepository(folder)],
    [
      'connector-secrets.json',
      (folder: OfficeDataFolder) => new JsonConnectorSecretsRepository(folder),
    ],
    ['connectors.json', (folder: OfficeDataFolder) => new JsonConnectorsRepository(folder)],
    ['designs.json', (folder: OfficeDataFolder) => new JsonDesignsRepository(folder)],
    ['floor-chats.json', (folder: OfficeDataFolder) => new JsonFloorChatsRepository(folder)],
    ['floors.json', (folder: OfficeDataFolder) => new JsonFloorsRepository(folder)],
    ['guard-rails.json', (folder: OfficeDataFolder) => new JsonGuardRailsRepository(folder)],
    ['harnesses.json', (folder: OfficeDataFolder) => new JsonHarnessesRepository(folder)],
    ['lead.json', (folder: OfficeDataFolder) => new JsonLeadEntriesRepository(folder)],
    ['materialized.json', (folder: OfficeDataFolder) => new JsonMaterializedSetsRepository(folder)],
    ['scripts.json', (folder: OfficeDataFolder) => new JsonKeptScriptsRepository(folder)],
    ['notebook.json', (folder: OfficeDataFolder) => new JsonNotebookRepository(folder)],
    ['playbook-seeds.json', (folder: OfficeDataFolder) => new JsonPlaybookSeedsRepository(folder)],
    ['playbooks.json', (folder: OfficeDataFolder) => new JsonPlaybooksRepository(folder)],
    ['rules.json', (folder: OfficeDataFolder) => new JsonRulesRepository(folder)],
    ['skill-seeds.json', (folder: OfficeDataFolder) => new JsonSkillSeedsRepository(folder)],
    ['skill-sources.json', (folder: OfficeDataFolder) => new JsonSkillSourcesRepository(folder)],
    ['skills.json', (folder: OfficeDataFolder) => new JsonSkillsRepository(folder)],
    ['staff.json', (folder: OfficeDataFolder) => new JsonStaffRepository(folder)],
    ['tasks.json', (folder: OfficeDataFolder) => new JsonTasksRepository(folder)],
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
