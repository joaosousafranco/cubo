import type {
  AgentTypeView,
  OfficeSnapshot,
  SkillView,
  WorkshopView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { AgentType } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppRules } from '../../models/AppRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignRules } from '../../models/DesignRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
import type { Skill } from '../../models/Skill';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalViews } from '../../models/ToolProposalViews';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopRules } from '../../models/WorkshopRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleBuild } from '../../ports/ConsoleBuild';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingLog } from '../acting-log/ActingLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsService } from '../apps-service/AppsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsService } from '../connectors-service/ConnectorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignStudio } from '../design-studio/DesignStudio';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesService } from '../event-sources-service/EventSourcesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventTriggerProposals } from '../event-trigger-proposals/EventTriggerProposals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../floor-browsers/FloorBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../floor-terminals/FloorTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsService } from '../floors-service/FloorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesService } from '../harnesses-service/HarnessesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../kept-scripts-service/KeptScriptsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NoticeBoard } from '../notice-board/NoticeBoard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSources } from '../skill-sources/SkillSources';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsService } from '../tool-proposals-service/ToolProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../tools-service/ToolsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { VisitorsService } from '../visitors-service/VisitorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Workshops } from '../workshops/Workshops';

/** What the windows read of the office: everything they show, in one snapshot. */
@Injectable()
export class OfficeQueries {
  constructor(
    private readonly floors: FloorsService,
    private readonly staff: StaffService,
    private readonly agentTypes: AgentTypesService,
    private readonly harnesses: HarnessesService,
    private readonly tasks: TasksService,
    private readonly settings: SettingsService,
    private readonly notices: NoticeBoard,
    private readonly terminals: FloorTerminals,
    private readonly browsers: FloorBrowsers,
    private readonly chats: FloorChats,
    private readonly rules: RulesService,
    private readonly acting: ActingLog,
    private readonly skills: SkillLibrary,
    private readonly skillSources: SkillSources,
    private readonly usage: UsageLedger,
    private readonly lead: FloorLead,
    private readonly connectors: ConnectorsService,
    private readonly playbooks: PlaybookLibrary,
    private readonly notebook: NotebookService,
    private readonly apps: AppsService,
    private readonly visitors: VisitorsService,
    private readonly workshops: Workshops,
    private readonly designs: DesignStudio,
    private readonly playbookRules: PlaybookRules,
    private readonly appRules: AppRules,
    private readonly designRules: DesignRules,
    private readonly scripts: KeptScriptsService,
    private readonly tools: ToolsService,
    private readonly toolProposals: ToolProposalsService,
    private readonly toolProposalViews: ToolProposalViews,
    private readonly spec: SpecService,
    private readonly specChanges: SpecChangeService,
    private readonly consoleBuild: ConsoleBuild,
    private readonly eventSources: EventSourcesService,
    private readonly eventProposals: EventTriggerProposals,
    private readonly workshopRules: WorkshopRules,
  ) {}

  async snapshot(): Promise<Result<OfficeSnapshot, StorageFailure>> {
    const [floors, floorsFailure] = await this.floors.list();
    if (floorsFailure) return Fail(floorsFailure);
    const [staff, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const [agentTypes, agentTypesFailure] = await this.agentTypes.list();
    if (agentTypesFailure) return Fail(agentTypesFailure);
    const [harnesses, harnessesFailure] = await this.harnesses.list();
    if (harnessesFailure) return Fail(harnessesFailure);
    const [connectors, connectorsFailure] = await this.connectors.list();
    if (connectorsFailure) return Fail(connectorsFailure);
    const [eventSources, eventSourcesFailure] = await this.eventSources.list();
    if (eventSourcesFailure) return Fail(eventSourcesFailure);
    const [eventTriggerProposals, proposalsFailure] = await this.eventProposals.pending();
    if (proposalsFailure) return Fail(proposalsFailure);
    const tasks = this.tasks.list();
    const settings = this.settings.current();
    const today = this.usage.today();
    const tokens = (from: ReadonlyMap<string, number>, id: string) => {
      const count = from.get(id);
      return count ? { tokensToday: count } : {};
    };
    return Ok({
      floors: floors.map((floor) => ({ ...floor, ...tokens(today.floors, floor.id) })),
      staff: staff.map((member) => ({ ...member, ...tokens(today.staff, member.id) })),
      agentTypes: agentTypes
        .filter((type) => !type.proposal)
        .map((type) => this.typeView(type, settings.officeHarnessId)),
      agentTypeProposals: agentTypes.flatMap(({ proposal, ...type }) =>
        proposal ? [{ ...this.typeView(type, settings.officeHarnessId), proposal }] : [],
      ),
      harnesses: harnesses.map(({ env, ...harness }) => ({
        ...harness,
        envNames: Object.keys(env),
      })),
      tasks,
      settings,
      notices: this.notices.list(),
      terminals: this.terminals.list(),
      browserTabs: this.browsers.list(),
      floorChats: this.chats.list().map(({ sessionId: _session, ...chat }) => chat),
      // What an "Always" rule keeps of its request stays in the office.
      rules: this.rules.list().map(({ digest: _digest, ...rule }) => rule),
      ...(this.rules.checksSentences() ? { sentenceRules: true as const } : {}),
      acting: this.acting.list(),
      leadLog: this.lead.list(),
      ...this.buildOf(this.consoleBuild.id()),
      connectors,
      eventSources,
      eventTriggerProposals,
      skills: this.skills.list().map((skill) => this.skillView(skill)),
      skillProposals: this.skills.proposals().map((skill) => ({
        ...this.skillView(skill),
        text: skill.text,
        proposal: skill.proposal,
      })),
      ...this.workshopViews(),
      playbooks: this.playbooks
        .list()
        .map(({ createdAt: _created, updatedAt: _updated, ...playbook }) => ({
          ...playbook,
          record: this.playbookRules.playbookRecord(playbook.id, tasks),
        })),
      skillSources: this.skillSources.list().map(({ addedAt: _added, ...source }) => source),
      notebook: this.notebook.list().map((entry) => {
        const { updatedAt: _updated, ...view } = entry;
        return { ...view, ...this.notebook.flags(entry) };
      }),
      spec: this.spec.list(),
      specChanges: this.specChanges.views(),
      tools: this.tools.snapshot(),
      toolProposals: this.toolProposals
        .list()
        .map((proposal) =>
          this.toolProposalViews.view(
            proposal,
            this.toolProposals.approveOffered(proposal),
            this.toolProposals.approveRefused(proposal),
            this.toolProposals.replaced(proposal),
          ),
        ),
      scripts: this.scripts.list().map((script) => {
        const { text: _text, stagedPath: _staged, taskId: _task, ...view } = script;
        const path = this.scripts.pathOf(script);
        return { ...view, ...(path ? { path } : {}), missing: this.scripts.isMissing(script.id) };
      }),
      apps: this.apps.list().map((app) => this.appRules.appView(app, this.apps.runningOf(app.id))),
      visitors: this.visitors.list(),
      designs: this.designs.list().map((design) => this.designRules.withoutPages(design)),
    });
  }

  private workshopViews(): { workshops?: readonly WorkshopView[] } {
    const workshops = this.workshops.list().map(({ folder: _folder, ...workshop }) => ({
      ...workshop,
      ...this.coveringOf(workshop),
    }));
    return workshops.length > 0 ? { workshops } : {};
  }

  /** Read as saving it would read it, however the draft writes its kind. */
  private coveringOf({ kind, draft }: Pick<WorkshopView, 'kind' | 'draft'>) {
    if (kind !== 'rule' || !draft) return {};
    const [rule] = this.workshopRules.parseRuleDraft(draft);
    return rule?.kind === 'allow' ? { coversByTitle: true as const } : {};
  }

  private buildOf(buildId: string | undefined): Pick<OfficeSnapshot, 'buildId'> {
    return buildId ? { buildId } : {};
  }
  private typeView(type: AgentType, officeHarnessId: string): AgentTypeView {
    return type.harnessId
      ? { ...type, harnessId: type.harnessId }
      : { ...type, harnessId: officeHarnessId, anyHarness: true };
  }

  private skillView(skill: Skill): SkillView {
    const { id, description, userInvocable, builtIn, floors, files, registry } = skill;
    return {
      id,
      description,
      userInvocable,
      builtIn,
      ...(floors ? { floors } : {}),
      ...(files?.length
        ? { files: files.map((file) => ({ path: file.path, size: file.text.length })) }
        : {}),
      ...(registry ? { registry } : {}),
    };
  }
}
