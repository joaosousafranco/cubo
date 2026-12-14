import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeSnapshot, WorkshopView } from '#shared/contract/OfficeSnapshot';
import { withoutPages } from '../domain/models/design/Design';
import { releaseDue, staffingPolicy } from '../domain/models/floor/StaffingPolicy';
import { playbookRecord } from '../domain/models/playbook/Playbook';
import type { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import { withoutWorkSince } from '../domain/models/staff/Staffing';
import type { ActingLog } from '../domain/services/acting/ActingLog';
import type { AgentTypesService } from '../domain/services/agent-types/AgentTypesService';
import type { AppsService } from '../domain/services/apps/AppsService';
import type { FloorBrowsers } from '../domain/services/browsers/FloorBrowsers';
import type { FloorChats } from '../domain/services/chats/FloorChats';
import type { ConnectorsService } from '../domain/services/connectors/ConnectorsService';
import type { DesignStudio } from '../domain/services/designs/DesignStudio';
import type { FloorsService } from '../domain/services/floors/FloorsService';
import type { HarnessesService } from '../domain/services/harnesses/HarnessesService';
import type { FloorLead } from '../domain/services/lead/FloorLead';
import type { SkillLibrary } from '../domain/services/library/SkillLibrary';
import type { SkillSources } from '../domain/services/library/SkillSources';
import type { NotebookService } from '../domain/services/notebook/NotebookService';
import type { PlaybookLibrary } from '../domain/services/playbooks/PlaybookLibrary';
import type { RulesService } from '../domain/services/rules/RulesService';
import type { SettingsService } from '../domain/services/settings/SettingsService';
import type { StaffService } from '../domain/services/staff/StaffService';
import type { TasksService } from '../domain/services/tasks/TasksService';
import type { FloorTerminals } from '../domain/services/terminals/FloorTerminals';
import type { UsageLedger } from '../domain/services/usage/UsageLedger';
import type { VisitorsService } from '../domain/services/visitors/VisitorsService';
import type { Workshops } from '../domain/services/workshops/Workshops';
import type { NoticeBoard } from './notices/NoticeBoard';

export class OfficeQueries {
  constructor(
    private readonly floors: FloorsService,
    private readonly staff: StaffService,
    private readonly agentTypes: AgentTypesService,
    private readonly harnesses: HarnessesService,
    private readonly tasks: TasksService,
    private readonly settings: SettingsService,
    private readonly notices: Pick<NoticeBoard, 'list'>,
    private readonly terminals: Pick<FloorTerminals, 'list'>,
    private readonly browsers: Pick<FloorBrowsers, 'list'>,
    private readonly chats: Pick<FloorChats, 'list'>,
    private readonly rules: Pick<RulesService, 'list'>,
    private readonly acting: Pick<ActingLog, 'list'>,
    private readonly skills: Pick<SkillLibrary, 'list'>,
    private readonly skillSources: Pick<SkillSources, 'list'>,
    private readonly usage?: Pick<UsageLedger, 'today'>,
    private readonly lead?: Pick<FloorLead, 'list'>,
    private readonly connectors?: Pick<ConnectorsService, 'list'>,
    private readonly playbooks?: Pick<PlaybookLibrary, 'list'>,
    private readonly notebook?: Pick<NotebookService, 'list' | 'flags'>,
    private readonly apps?: Pick<AppsService, 'list' | 'runningOf'>,
    private readonly visitors?: Pick<VisitorsService, 'list'>,
    private readonly workshops?: Pick<Workshops, 'list'>,
    private readonly designs?: Pick<DesignStudio, 'list'>,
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
    const [connectors, connectorsFailure] = this.connectors ? await this.connectors.list() : Ok([]);
    if (connectorsFailure) return Fail(connectorsFailure);
    const tasks = this.tasks.list();
    const settings = this.settings.current();
    const today = this.usage?.today();
    const tokens = (from: ReadonlyMap<string, number> | undefined, id: string) => {
      const count = from?.get(id);
      return count ? { tokensToday: count } : {};
    };
    return Ok({
      floors: floors.map((floor) => ({ ...floor, ...tokens(today?.floors, floor.id) })),
      staff: staff.map((member) => {
        const floor = floors.find((f) => f.id === member.floorId);
        const since = withoutWorkSince(member, tasks);
        const releaseAt = floor && since ? releaseDue(staffingPolicy(floor), since) : undefined;
        return { ...member, ...(releaseAt ? { releaseAt } : {}), ...tokens(today?.staff, member.id) };
      }),
      agentTypes: agentTypes.map((type) =>
        type.harnessId
          ? { ...type, harnessId: type.harnessId }
          : { ...type, harnessId: settings.officeHarnessId, anyHarness: true },
      ),
      harnesses,
      tasks,
      settings,
      notices: this.notices.list(),
      terminals: this.terminals.list(),
      browserTabs: this.browsers.list(),
      floorChats: this.chats.list().map(({ sessionId: _session, ...chat }) => chat),
      rules: this.rules.list(),
      acting: this.acting.list(),
      leadLog: this.lead?.list() ?? [],
      connectors,
      skills: this.skills.list().map(({ id, description, userInvocable, text, builtIn, floors, files, registry }) => ({
        id,
        description,
        userInvocable,
        text,
        builtIn,
        ...(floors ? { floors } : {}),
        ...(files?.length ? { files: files.map((file) => ({ path: file.path, size: file.text.length })) } : {}),
        ...(registry ? { registry } : {}),
      })),
      ...this.workshopViews(),
      playbooks: (this.playbooks?.list() ?? []).map(({ createdAt: _created, updatedAt: _updated, ...playbook }) => ({
        ...playbook,
        record: playbookRecord(playbook.id, tasks),
      })),
      skillSources: this.skillSources.list().map(({ addedAt: _added, ...source }) => source),
      notebook: (this.notebook?.list() ?? []).map((entry) => {
        const { updatedAt: _updated, ...view } = entry;
        return { ...view, ...this.notebook!.flags(entry) };
      }),
      apps: (this.apps?.list() ?? []).map(({ pageHtml: _page, ...app }) => ({
        ...app,
        running: this.apps!.runningOf(app.id),
      })),
      visitors: this.visitors?.list() ?? [],
      designs: (this.designs?.list() ?? []).map(withoutPages),
    });
  }

  private workshopViews(): { workshops?: readonly WorkshopView[] } {
    const workshops = (this.workshops?.list() ?? []).map(({ folder: _folder, ...workshop }) => workshop);
    return workshops.length > 0 ? { workshops } : {};
  }
}
