import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { BUILT_IN_PLAYBOOKS } from '../../domain/models/BuiltInPlaybooks';
import { BUILT_IN_SKILLS } from '../../domain/models/BuiltInSkills';
import type { StorageFailure } from '../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TestBrowsers } from '../../domain/ports/TestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingLog } from '../../domain/services/acting-log/ActingLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsService } from '../../domain/services/apps-service/AppsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignStudio } from '../../domain/services/design-studio/DesignStudio';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../../domain/services/floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLead } from '../../domain/services/floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsService } from '../../domain/services/floors-service/FloorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../../domain/services/kept-scripts-service/KeptScriptsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../../domain/services/notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NoticeBoard } from '../../domain/services/notice-board/NoticeBoard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeBootstrap } from '../../domain/services/office-bootstrap/OfficeBootstrap';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PeopleLeaving } from '../../domain/services/people-leaving/PeopleLeaving';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../../domain/services/playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../../domain/services/rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../../domain/services/settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSources } from '../../domain/services/skill-sources/SkillSources';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../../domain/services/spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../../domain/services/spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../../domain/services/tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TemporaryStaff } from '../../domain/services/temporary-staff/TemporaryStaff';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsService } from '../../domain/services/tool-proposals-service/ToolProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../../domain/services/tools-service/ToolsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../../domain/services/usage-ledger/UsageLedger';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Workshops } from '../../domain/services/workshops/Workshops';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GuardRailsRepository } from '../../repositories/guard-rails-repository/GuardRailsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookSeedsRepository } from '../../repositories/playbook-seeds-repository/PlaybookSeedsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSeedsRepository } from '../../repositories/skill-seeds-repository/SkillSeedsRepository';

type Step = () => Promise<Result<unknown, StorageFailure>>;

/**
 * Brings the office's data in as it starts, in an order where each step finds what it reads already there: the
 * seeds and settings first, then what people made, then the floors and the tasks that were open when it closed.
 */
@Injectable()
export class OfficeLoading {
  constructor(
    private readonly bootstrap: OfficeBootstrap,
    private readonly settings: SettingsService,
    private readonly notices: NoticeBoard,
    private readonly usage: UsageLedger,
    private readonly chats: FloorChats,
    private readonly workshops: Workshops,
    private readonly rules: RulesService,
    private readonly guardRails: GuardRailsRepository,
    private readonly acting: ActingLog,
    private readonly lead: FloorLead,
    private readonly skills: SkillLibrary,
    private readonly skillSources: SkillSources,
    private readonly skillSeeds: SkillSeedsRepository,
    private readonly notebook: NotebookService,
    private readonly apps: AppsService,
    private readonly designs: DesignStudio,
    private readonly playbooks: PlaybookLibrary,
    private readonly playbookSeeds: PlaybookSeedsRepository,
    private readonly testBrowsers: TestBrowsers,
    private readonly floors: FloorsService,
    private readonly tasks: TasksService,
    private readonly temporaryStaff: TemporaryStaff,
    private readonly leaving: PeopleLeaving,
    private readonly scripts: KeptScriptsService,
    private readonly toolProposals: ToolProposalsService,
    private readonly tools: ToolsService,
    private readonly director: FloorDirector,
    private readonly spec: SpecService,
    private readonly specChanges: SpecChangeService,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [, dataFailure] = await this.inOrder([
      () => this.bootstrap.seed(),
      () => this.settings.load(),
      () => this.notices.load(),
      () => this.usage.load(),
      () => this.chats.load(),
      async () => Ok(await this.workshops.sweep()),
      () => this.rules.load(),
      () => this.importLegacyRails(),
      () => this.acting.load(),
      () => this.lead.load(),
      () => this.skills.load(),
      () => this.skillSources.load(),
    ]);
    if (dataFailure) return Fail(dataFailure);
    void this.skillSources.syncAtStart();
    return this.inOrder([
      () => this.notebook.load(),
      () => this.spec.load(),
      () => this.specChanges.load(),
      () => this.scripts.load(),
      () => this.toolProposals.load(),
      () => this.apps.load(),
      () => this.designs.load(),
      () => this.skills.seed(BUILT_IN_SKILLS, this.skillSeeds),
      () => this.playbooks.load(),
      () => this.playbooks.seed(BUILT_IN_PLAYBOOKS, this.playbookSeeds),
      // Test browsers an office that stopped abruptly left behind.
      async () => Ok(await this.testBrowsers.closeAll()),
      () => this.floors.inspectAll(),
      () => this.tasks.recover(),
      // Once the seats and the tasks are in: a director seated before desks gets one.
      async () => Ok(await this.director.openDesks()),
      // One-task types whose task closed while the office was not there to see it.
      () => this.temporaryStaff.sweep(),
      // People whom nothing holds any more, as an earlier office left them waiting to be let go: they leave now, in one notice.
      () => this.leaving.sweep(),
      // Last, and not waited for: a look at the tools never holds the office back, or stops it.
      async () => Ok(void this.tools.check()),
    ]);
  }

  private async importLegacyRails(): Promise<Result<void, StorageFailure>> {
    const [rails] = await this.guardRails.list();
    this.rules.importRails(rails ?? []);
    return Ok(undefined);
  }

  private async inOrder(steps: readonly Step[]): Promise<Result<void, StorageFailure>> {
    for (const step of steps) {
      const [, failure] = await step();
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }
}
