import { Repository } from '../../domain/ports/Repository';
import { ActingRecordsRepository } from '../acting-records-repository/ActingRecordsRepository';
import { AgentTypeSeedsRepository } from '../agent-type-seeds-repository/AgentTypeSeedsRepository';
import { AgentTypesRepository } from '../agent-types-repository/AgentTypesRepository';
import { AppsRepository } from '../apps-repository/AppsRepository';
import { ConnectorSecretsRepository } from '../connector-secrets-repository/ConnectorSecretsRepository';
import { ConnectorsRepository } from '../connectors-repository/ConnectorsRepository';
import { DesignsRepository } from '../designs-repository/DesignsRepository';
import { EventLogRepository } from '../event-log-repository/EventLogRepository';
import { EventSourceSecretsRepository } from '../event-source-secrets-repository/EventSourceSecretsRepository';
import { EventSourcesRepository } from '../event-sources-repository/EventSourcesRepository';
import { FloorChatsRepository } from '../floor-chats-repository/FloorChatsRepository';
import { FloorsRepository } from '../floors-repository/FloorsRepository';
import { GuardRailsRepository } from '../guard-rails-repository/GuardRailsRepository';
import { HarnessesRepository } from '../harnesses-repository/HarnessesRepository';
import { KeptScriptsRepository } from '../kept-scripts-repository/KeptScriptsRepository';
import { LeadEntriesRepository } from '../lead-entries-repository/LeadEntriesRepository';
import { MaterializedSetsRepository } from '../materialized-sets-repository/MaterializedSetsRepository';
import { NotebookRepository } from '../notebook-repository/NotebookRepository';
import { PlaybookSeedsRepository } from '../playbook-seeds-repository/PlaybookSeedsRepository';
import { PlaybooksRepository } from '../playbooks-repository/PlaybooksRepository';
import { RulesRepository } from '../rules-repository/RulesRepository';
import { SkillSeedsRepository } from '../skill-seeds-repository/SkillSeedsRepository';
import { SkillSourcesRepository } from '../skill-sources-repository/SkillSourcesRepository';
import { SkillsRepository } from '../skills-repository/SkillsRepository';
import { StaffRepository } from '../staff-repository/StaffRepository';
import { TasksRepository } from '../tasks-repository/TasksRepository';

describe('repository tokens', () => {
  it.each([
    ['ActingRecordsRepository', ActingRecordsRepository],
    ['AgentTypeSeedsRepository', AgentTypeSeedsRepository],
    ['AgentTypesRepository', AgentTypesRepository],
    ['AppsRepository', AppsRepository],
    ['ConnectorSecretsRepository', ConnectorSecretsRepository],
    ['ConnectorsRepository', ConnectorsRepository],
    ['DesignsRepository', DesignsRepository],
    ['EventLogRepository', EventLogRepository],
    ['EventSourceSecretsRepository', EventSourceSecretsRepository],
    ['EventSourcesRepository', EventSourcesRepository],
    ['FloorChatsRepository', FloorChatsRepository],
    ['FloorsRepository', FloorsRepository],
    ['GuardRailsRepository', GuardRailsRepository],
    ['HarnessesRepository', HarnessesRepository],
    ['LeadEntriesRepository', LeadEntriesRepository],
    ['MaterializedSetsRepository', MaterializedSetsRepository],
    ['KeptScriptsRepository', KeptScriptsRepository],
    ['NotebookRepository', NotebookRepository],
    ['PlaybookSeedsRepository', PlaybookSeedsRepository],
    ['PlaybooksRepository', PlaybooksRepository],
    ['RulesRepository', RulesRepository],
    ['SkillSeedsRepository', SkillSeedsRepository],
    ['SkillSourcesRepository', SkillSourcesRepository],
    ['SkillsRepository', SkillsRepository],
    ['StaffRepository', StaffRepository],
    ['TasksRepository', TasksRepository],
  ])('%s is a repository token of its own', (name, token) => {
    // Arrange
    const expected = name;

    // Act
    const actual = token.name;

    // Assert
    expect(actual).toBe(expected);
    expect(Object.getPrototypeOf(token)).toBe(Repository);
  });
});
