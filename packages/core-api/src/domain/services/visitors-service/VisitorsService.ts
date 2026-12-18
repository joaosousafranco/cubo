import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import { MAX_VISITORS, type Visitor } from '../../models/Visitor';
import { VisitorFailure } from '../../models/VisitorFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Visitors } from '../../models/Visitors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime } from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
import { TasksService } from '../tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeSessions } from './OfficeSessions';

/** A floor's door is looked at again only after this long, unless you ask. */
export const LOOK_AGAIN_MS = 60 * 1000;

type Seen = { readonly at: number; readonly visitors: readonly Visitor[] };

type LookFailure = FloorNotFoundFailure | StorageFailure;

/**
 * Visitors: sessions the floor's harnesses keep for its folder that the office did not start, read only, by the floor's
 * entrance. The office asks the harnesses of the floor's people when the floor is looked at (at most once a minute unless
 * you ask again). A visitor whose harness can pick its session up again can move in as an office task.
 */
@Injectable()
export class VisitorsService {
  private readonly seen = new Map<string, Seen>();
  private readonly looking = new Map<string, Promise<Result<readonly Visitor[], LookFailure>>>();

  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly harnesses: HarnessesRepository,
    private readonly runtime: AgentRuntime,
    /** The sessions the office started: its tasks' and its chats'. */
    private readonly sessions: OfficeSessions,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly visitors: Visitors,
    private readonly agentTypeRules: AgentTypeRules,
  ) {}

  /** Every floor's visitors as last seen, leaving those that moved in since. */
  list(): readonly Visitor[] {
    const owned = this.sessions.owned();
    return [...this.seen.values()].flatMap((seen) =>
      seen.visitors.filter((each) => !owned.has(each.sessionId)),
    );
  }

  /** Looks at a floor's door: again at once when asked, else only when the last look is a minute old. */
  look(floorId: string, again = false): Promise<Result<readonly Visitor[], LookFailure>> {
    const last = this.seen.get(floorId);
    if (last && !again && this.now() - last.at < LOOK_AGAIN_MS)
      return Promise.resolve(Ok(last.visitors));
    const under = this.looking.get(floorId);
    if (under) return under;
    const look = this.lookNow(floorId).finally(() => this.looking.delete(floorId));
    this.looking.set(floorId, look);
    return look;
  }

  /** Moves a visitor in: a task for a person of the type, which picks the session up in the floor's folder. */
  async moveIn(
    floorId: string,
    sessionId: string,
    agentTypeId: string,
  ): Promise<Result<{ readonly taskId: string }, Failure>> {
    const visitor = this.list().find(
      (each) => each.floorId === floorId && each.sessionId === sessionId,
    );
    if (!visitor)
      return Fail(new VisitorFailure('That session is no longer at the door. Look again.'));
    if (!visitor.canMoveIn)
      return Fail(new VisitorFailure('Its harness cannot pick that session up again.'));
    const [type, typeFailure] = await this.agentTypes.get(agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    if (!type || this.harnessOf(type) !== visitor.harnessId) {
      return Fail(
        new VisitorFailure('A visitor moves in as an agent type that works on its own harness.'),
      );
    }
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: this.visitors.moveInPrompt(visitor),
      target: { kind: 'agentType', agentTypeId },
      maySplit: false,
      resumeSessionId: sessionId,
    });
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok({ taskId: started.task.id });
  }

  private async lookNow(floorId: string): Promise<Result<readonly Visitor[], LookFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [harnessIds, failure] = await this.harnessesOf(floorId);
    if (failure) return Fail(failure);
    const owned = this.sessions.owned();
    const visitors: Visitor[] = [];
    for (const harnessId of harnessIds) {
      const [harness] = await this.harnesses.get(harnessId);
      if (!harness) continue;
      // A harness that does not start, or cannot list its sessions, has no visitors to show.
      const [listing] = await this.runtime.listSessions(harness, floor.path);
      if (!listing) continue;
      const place = { floorId, harnessId, resumable: listing.resumable };
      visitors.push(...this.visitors.visitorsFrom(listing.sessions, place, owned));
    }
    const seen = visitors.sort((a, b) => this.visitors.byActivity(a, b)).slice(0, MAX_VISITORS);
    this.seen.set(floorId, { at: this.now(), visitors: seen });
    this.events.publish({ type: 'office.changed' });
    return Ok(seen);
  }

  /** The harnesses the floor's people work on. */
  private async harnessesOf(floorId: string): Promise<Result<ReadonlySet<string>, StorageFailure>> {
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const typeIds = new Set(
      everyone.filter((member) => member.floorId === floorId).map((m) => m.agentTypeId),
    );
    return Ok(
      new Set(types.filter((type) => typeIds.has(type.id)).map((type) => this.harnessOf(type))),
    );
  }

  private harnessOf(type: AgentType): string {
    return this.agentTypeRules.harnessIdOf(type, this.settings.current().officeHarnessId);
  }

  private now(): number {
    return Date.parse(this.clock.now());
  }
}
