import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { TestBrowsers } from '../../domain/ports/TestBrowsers';
import type { ActingLog } from '../../domain/services/acting-log/ActingLog';
import type { AppsService } from '../../domain/services/apps-service/AppsService';
import type { DesignStudio } from '../../domain/services/design-studio/DesignStudio';
import type { FloorChats } from '../../domain/services/floor-chats/FloorChats';
import type { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
import type { FloorLead } from '../../domain/services/floor-lead/FloorLead';
import type { FloorsService } from '../../domain/services/floors-service/FloorsService';
import type { KeptScriptsService } from '../../domain/services/kept-scripts-service/KeptScriptsService';
import type { NotebookService } from '../../domain/services/notebook-service/NotebookService';
import type { NoticeBoard } from '../../domain/services/notice-board/NoticeBoard';
import type { OfficeBootstrap } from '../../domain/services/office-bootstrap/OfficeBootstrap';
import type { PeopleLeaving } from '../../domain/services/people-leaving/PeopleLeaving';
import type { PlaybookLibrary } from '../../domain/services/playbook-library/PlaybookLibrary';
import type { RulesService } from '../../domain/services/rules-service/RulesService';
import type { SettingsService } from '../../domain/services/settings-service/SettingsService';
import type { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
import type { SkillSources } from '../../domain/services/skill-sources/SkillSources';
import type { SpecChangeService } from '../../domain/services/spec-change-service/SpecChangeService';
import type { SpecService } from '../../domain/services/spec-service/SpecService';
import type { TasksService } from '../../domain/services/tasks-service/TasksService';
import type { TemporaryStaff } from '../../domain/services/temporary-staff/TemporaryStaff';
import type { ToolProposalsService } from '../../domain/services/tool-proposals-service/ToolProposalsService';
import type { ToolsService } from '../../domain/services/tools-service/ToolsService';
import type { UsageLedger } from '../../domain/services/usage-ledger/UsageLedger';
import type { Workshops } from '../../domain/services/workshops/Workshops';
import type { GuardRailsRepository } from '../../repositories/guard-rails-repository/GuardRailsRepository';
import type { PlaybookSeedsRepository } from '../../repositories/playbook-seeds-repository/PlaybookSeedsRepository';
import type { SkillSeedsRepository } from '../../repositories/skill-seeds-repository/SkillSeedsRepository';
import { OfficeLoading } from './OfficeLoading';

type Step =
  | 'seed'
  | 'settings'
  | 'notices'
  | 'usage'
  | 'chats'
  | 'workshops'
  | 'rules'
  | 'rails'
  | 'acting'
  | 'lead'
  | 'skills'
  | 'sources'
  | 'sync'
  | 'notebook'
  | 'spec'
  | 'specChanges'
  | 'scripts'
  | 'toolProposals'
  | 'apps'
  | 'designs'
  | 'skillSeeds'
  | 'playbooks'
  | 'playbookSeeds'
  | 'testBrowsers'
  | 'floors'
  | 'tasks'
  | 'desks'
  | 'temporaryStaff'
  | 'leaving'
  | 'tools';

function loadingThat(failing?: Step) {
  const steps: Step[] = [];
  const step = (name: Step) => async () => {
    steps.push(name);
    return name === failing ? Fail(new StorageFailure(`${name} broke`)) : Ok(undefined);
  };
  const rules = mock<RulesService>({ load: step('rules'), importRails: vi.fn() });
  const loading = new OfficeLoading(
    mock<OfficeBootstrap>({ seed: step('seed') }),
    mock<SettingsService>({ load: step('settings') }),
    mock<NoticeBoard>({ load: step('notices') }),
    mock<UsageLedger>({ load: step('usage') }),
    mock<FloorChats>({ load: step('chats') }),
    mock<Workshops>({ sweep: async () => void steps.push('workshops') }),
    rules,
    mock<GuardRailsRepository>({
      list: async () => {
        steps.push('rails');
        return failing === 'rails'
          ? Fail(new StorageFailure('rails broke'))
          : Ok([{ id: 'rail-1' }]);
      },
    }),
    mock<ActingLog>({ load: step('acting') }),
    mock<FloorLead>({ load: step('lead') }),
    mock<SkillLibrary>({ load: step('skills'), seed: step('skillSeeds') }),
    mock<SkillSources>({ load: step('sources'), syncAtStart: async () => void steps.push('sync') }),
    mock<SkillSeedsRepository>(),
    mock<NotebookService>({ load: step('notebook') }),
    mock<AppsService>({ load: step('apps') }),
    mock<DesignStudio>({ load: step('designs') }),
    mock<PlaybookLibrary>({ load: step('playbooks'), seed: step('playbookSeeds') }),
    mock<PlaybookSeedsRepository>(),
    mock<TestBrowsers>({ closeAll: async () => void steps.push('testBrowsers') }),
    mock<FloorsService>({ inspectAll: step('floors') }),
    mock<TasksService>({ recover: step('tasks') }),
    mock<TemporaryStaff>({ sweep: step('temporaryStaff') }),
    mock<PeopleLeaving>({ sweep: step('leaving') }),
    mock<KeptScriptsService>({ load: step('scripts') }),
    mock<ToolProposalsService>({ load: step('toolProposals') }),
    mock<ToolsService>({ check: async () => void steps.push('tools') }),
    mock<FloorDirector>({ openDesks: async () => void steps.push('desks') }),
    mock<SpecService>({ load: step('spec') }),
    mock<SpecChangeService>({ load: step('specChanges') }),
  );
  return { loading, steps, rules };
}

describe('OfficeLoading', () => {
  describe('happy path', () => {
    it('brings the data in so each step finds what it reads already there', async () => {
      // Arrange
      const { loading, steps } = loadingThat();

      // Act
      const [, failure] = await loading.load();

      // Assert
      expect(failure).toBeUndefined();
      expect(steps).toEqual([
        'seed',
        'settings',
        'notices',
        'usage',
        'chats',
        'workshops',
        'rules',
        'rails',
        'acting',
        'lead',
        'skills',
        'sources',
        'sync',
        'notebook',
        'spec',
        'specChanges',
        'scripts',
        'toolProposals',
        'apps',
        'designs',
        'skillSeeds',
        'playbooks',
        'playbookSeeds',
        'testBrowsers',
        'floors',
        'tasks',
        'desks',
        'temporaryStaff',
        'leaving',
        'tools',
      ]);
    });

    it('turns the legacy guard rails into rules', async () => {
      // Arrange
      const { loading, rules } = loadingThat();

      // Act
      await loading.load();

      // Assert
      expect(rules.importRails).toHaveBeenCalledWith([{ id: 'rail-1' }]);
    });

    it('imports no rails when their file cannot be read', async () => {
      // Arrange
      const { loading, rules } = loadingThat('rails');

      // Act
      const [, failure] = await loading.load();

      // Assert
      expect(failure).toBeUndefined();
      expect(rules.importRails).toHaveBeenCalledWith([]);
    });
  });

  describe('error handling', () => {
    it('stops at the first step that fails, before syncing skill sources', async () => {
      // Arrange
      const { loading, steps } = loadingThat('usage');

      // Act
      const [, failure] = await loading.load();

      // Assert
      expect(failure).toEqual(new StorageFailure('usage broke'));
      expect(steps).toEqual(['seed', 'settings', 'notices', 'usage']);
    });

    it('stops at a failing step after the skill sources sync', async () => {
      // Arrange
      const { loading, steps } = loadingThat('floors');

      // Act
      const [, failure] = await loading.load();

      // Assert
      expect(failure).toEqual(new StorageFailure('floors broke'));
      expect(steps.at(-1)).toBe('floors');
    });
  });
});
