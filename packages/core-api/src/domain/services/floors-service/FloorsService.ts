import { homedir } from 'node:os';
import type { AutonomyPreset } from '@cubo/contract/kernel/Autonomy';
import type { DepartmentColor } from '@cubo/contract/kernel/DepartmentColor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { DepartmentHasStaffFailure } from '../../models/DepartmentHasStaffFailure';
import { DepartmentNotFoundFailure } from '../../models/DepartmentNotFoundFailure';
import type { Floor } from '../../models/Floor';
import { FloorAlreadyOpenFailure } from '../../models/FloorAlreadyOpenFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type DialChanges, FloorDial } from '../../models/FloorDial';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorRules } from '../../models/FloorRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderDeletion } from '../../models/FolderDeletion';
import { FolderNotDeletableFailure } from '../../models/FolderNotDeletableFailure';
import { FolderNotFoundFailure } from '../../models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../models/FolderNotReadableFailure';
import type { InvalidFloorFailure } from '../../models/InvalidFloorFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffingPolicies } from '../../models/StaffingPolicies';
import type { StaffingChanges } from '../../models/StaffingPolicy';
import type { StaffMember } from '../../models/StaffMember';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFolders } from '../../ports/FloorDataFolders';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, FolderInspector, FolderRemover, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Worktrees } from '../../ports/Worktrees';
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibraryService } from '../floor-library-service/FloorLibraryService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessFolderSync } from '../harness-folder-sync/HarnessFolderSync';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../kept-scripts-service/KeptScriptsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NoticeBoard } from '../notice-board/NoticeBoard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TaskRunner } from '../task-runner/TaskRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsService } from '../tool-proposals-service/ToolProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';

export type DepartmentInput = {
  readonly name: string;
  readonly color?: DepartmentColor;
  readonly defaultAgentTypeId?: string;
};

export type DepartmentChanges = {
  readonly name?: string;
  readonly color?: DepartmentColor;
  readonly defaultAgentTypeId?: string | null;
};

type RemoveDepartmentFailure =
  StorageFailure | DepartmentNotFoundFailure | DepartmentHasStaffFailure;

type FloorEdit<F extends Failure> = (floor: Floor) => Result<Floor, F> | Promise<Result<Floor, F>>;

@Injectable()
export class FloorsService {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
    private readonly folders: FolderInspector,
    private readonly worktrees: Worktrees,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    /** Deletes a floor's folder the user asks to delete, never the user's home or the office's own data. */
    private readonly remover: FolderRemover,
    private readonly dataFolder: OfficeDataFolder,
    private readonly floorRules: FloorRules,
    private readonly staffingPolicies: StaffingPolicies,
    private readonly floorDial: FloorDial,
    private readonly folderDeletion: FolderDeletion,
    private readonly folderAccess: FolderAccess,
    private readonly scripts: KeptScriptsService,
    private readonly toolProposals: ToolProposalsService,
    private readonly spec: SpecService,
    private readonly specChanges: SpecChangeService,
    /** Removes the floor's own folder in the office's data folder, once nothing writes there any more. */
    private readonly floorData: FloorDataFolders,
    private readonly notices: NoticeBoard,
    private readonly library: FloorLibraryService,
    private readonly usage: UsageLedger,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
    /** Takes what the office wrote into the project back out when the floor no longer wants it there. */
    private readonly harnessFolders: HarnessFolderSync,
  ) {}

  /** The floors as the lift shows them, ground floor first. */
  async list(): Promise<Result<readonly Floor[], StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    return failure ? Fail(failure) : Ok(this.floorRules.inLiftOrder(floors));
  }

  /** Moves a floor to another level of the lift, 0 being the ground floor; the floors' numbers follow. */
  async move(
    floorId: string,
    to: number,
  ): Promise<Result<void, FloorNotFoundFailure | StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    const [moved, moveFailure] = this.floorRules.moveFloor(floors, floorId, to);
    if (moveFailure) return Fail(moveFailure);
    for (const floor of moved) {
      const [, saveFailure] = await this.floors.save(floor);
      if (saveFailure) return Fail(saveFailure);
    }
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * Opens a folder as a new floor. A folder the person's account may not open is refused with how to give it access; one
   * it may open but not write in opens, marked `readOnly`, so the person is warned that changes cannot be saved there.
   */
  async open(
    path: string,
    name?: string,
  ): Promise<
    Result<
      OpenedFloor,
      | InvalidFloorFailure
      | FolderNotFoundFailure
      | FolderNotReadableFailure
      | FloorAlreadyOpenFailure
      | StorageFailure
    >
  > {
    const [floor, failure] = this.floorRules.createFloor({
      id: this.ids.newId('opened-floor'),
      path,
      now: this.clock.now(),
      ...(name ? { name } : {}),
    });
    if (failure) return Fail(failure);
    const access = await this.folders.access(floor.path);
    if (access === 'missing') return Fail(new FolderNotFoundFailure(floor.path));
    if (access === 'unreadable') {
      const system = this.folders.system;
      return Fail(
        new FolderNotReadableFailure(
          floor.path,
          system,
          this.folderAccess.accessFixFor(system, [floor.path]),
        ),
      );
    }
    const [existing, listFailure] = await this.floors.list();
    if (listFailure) return Fail(listFailure);
    if (existing.some((f) => this.samePath(f.path, floor.path)))
      return Fail(new FloorAlreadyOpenFailure(floor.path));
    const git = await this.folders.repository(floor.path);
    const [stored, storeFailure] = await this.store(git ? { ...floor, git } : floor);
    if (storeFailure) return Fail(storeFailure);
    return Ok(access === 'readOnly' ? { ...stored, readOnly: true } : stored);
  }

  rename(floorId: string, name: string) {
    return this.edit(floorId, (floor) => this.floorRules.renameFloor(floor, name));
  }

  addDepartment(floorId: string, input: DepartmentInput) {
    return this.edit(floorId, (floor) =>
      this.floorRules.addDepartment(floor, { id: this.ids.newId('department'), ...input }),
    );
  }

  updateDepartment(floorId: string, departmentId: string, changes: DepartmentChanges) {
    return this.edit(floorId, (floor) =>
      this.floorRules.updateDepartment(floor, departmentId, changes),
    );
  }

  setStaffing(floorId: string, changes: StaffingChanges) {
    return this.edit(floorId, (floor) => this.staffingPolicies.setStaffing(floor, changes));
  }

  /**
   * Whether the floor's library is also written into the project, for agents run outside the office; tasks started
   * afterwards follow it. Switched off, the office removes the files it wrote there and leaves the user's own.
   */
  async setLibraryInProject(
    floorId: string,
    on: boolean,
  ): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.edit<StorageFailure>(
      floorId,
      ({ libraryInProject, ...rest }) =>
        Ok(on ? { ...rest, libraryInProject: true as const } : rest),
    );
    if (failure) return Fail(failure);
    if (on) return Ok(floor);
    const [, clearFailure] = await this.harnessFolders.clear(floor);
    return clearFailure ? Fail(clearFailure) : Ok(floor);
  }

  /** Sets the floor's autonomy dial; tasks started afterwards follow it. */
  setAutonomy(floorId: string, changes: DialChanges) {
    return this.edit(floorId, (floor) => this.floorDial.setDial(floor, changes));
  }

  /** Puts every agent of a type on this floor on a preset of its own, or back on the floor's dial with nothing. */
  setTypeDial(floorId: string, agentTypeId: string, preset: AutonomyPreset | null) {
    return this.edit(floorId, (floor) =>
      Ok(this.floorDial.setTypeDial(floor, agentTypeId, preset)),
    );
  }

  /** Removes a department; with `moveTo`, its people move to that department of the floor first. */
  removeDepartment(floorId: string, departmentId: string, moveTo?: string) {
    return this.edit(floorId, async (floor): Promise<Result<Floor, RemoveDepartmentFailure>> => {
      const [everyone, failure] = await this.staff.list();
      if (failure) return Fail(failure);
      const members = everyone.filter((m) => m.departmentId === departmentId);
      if (moveTo !== undefined && members.length > 0) {
        if (moveTo === departmentId || !this.floorRules.findDepartment(floor, moveTo))
          return Fail(new DepartmentNotFoundFailure(moveTo));
        for (const member of members) {
          const [, saveFailure] = await this.staff.save({ ...member, departmentId: moveTo });
          if (saveFailure) return Fail(saveFailure);
        }
        return this.floorRules.removeDepartment(floor, departmentId, 0);
      }
      return this.floorRules.removeDepartment(floor, departmentId, members.length);
    });
  }

  /**
   * Closes a floor: its tasks close (a turn running is cancelled), `release` lets go of what else works in the folder
   * (shells, browsers, chats), its tasks' notices, its people and what only it had in the library go, its worktrees are
   * tidied and, last, its folder in the office's data folder goes. With `deleteFolder`, the folder and its worktrees go
   * from disk too, once the office has checked it may delete them; when it may not, nothing is closed. A data folder that
   * cannot be removed is answered once the floor is gone, and so are notices that cannot be saved.
   */
  async close(
    floorId: string,
    deleteFolder = false,
    release: () => Promise<void> = async () => undefined,
  ): Promise<Result<void, FloorNotFoundFailure | FolderNotDeletableFailure | StorageFailure>> {
    const [floor, getFailure] = await this.floors.get(floorId);
    if (getFailure) return Fail(getFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (deleteFolder) {
      const [, checkFailure] = await this.checkDeletion(floor);
      if (checkFailure) return Fail(checkFailure);
    }
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    // The head desk empties first, as when its director is fired: the watch opens no desk on a floor that is closing.
    const [, leadFailure] = await this.lead.floorClosing(floor);
    if (leadFailure) return Fail(leadFailure);
    const tasks = this.journal.all().filter((task) => task.floorId === floorId);
    for (const task of tasks) {
      await this.runner.dismiss(task.id);
      this.journal.remove(task.id);
    }
    await release();
    // Notices that cannot be saved do not stop the close part way: the rest goes on, and that failure comes last.
    const [, noticesFailure] = await this.notices.dropTasks(tasks.map((task) => task.id));
    const [, failure] = await this.closeRest(
      floor,
      everyone.filter((m) => m.floorId === floorId),
      deleteFolder,
    );
    if (failure) return Fail(failure);
    return noticesFailure ? Fail(noticesFailure) : Ok(undefined);
  }

  /** A close after its tasks: its people, the library, its records, its data folder and, when asked, its folder. */
  private async closeRest(
    floor: Floor,
    people: readonly StaffMember[],
    deleteFolder: boolean,
  ): Promise<Result<void, FolderNotDeletableFailure | StorageFailure>> {
    // From here on, a step that fails tells the windows first: the ones before it already removed what they did.
    // The people go before the library: a source only this floor had is removed only once nobody works as its types.
    for (const member of people) await this.staff.remove(member.id);
    const [, libraryFailure] = await this.library.leaveFloor(floor.id);
    if (libraryFailure) return this.changedWith(libraryFailure);
    const [, removeFailure] = await this.floors.remove(floor.id);
    if (removeFailure) return this.changedWith(removeFailure);
    await this.scripts.removeFloor(floor.id);
    await this.toolProposals.removeFloor(floor.id);
    await this.spec.removeFloor(floor.id);
    await this.specChanges.removeFloor(floor.id);
    this.usage.dropFloor(floor.id);
    if (floor.git) await this.worktrees.tidy(floor.path);
    const [, folderFailure] = await this.floorData.remove(floor.id);
    this.events.publish({ type: 'office.changed' });
    if (folderFailure) return Fail(folderFailure);
    if (!deleteFolder) return Ok(undefined);
    const [, worktreesFailure] = await this.remover.remove(
      this.folderDeletion.worktreesBeside(floor.path),
    );
    if (worktreesFailure) return Fail(worktreesFailure);
    return this.remover.remove(floor.path);
  }

  /** Tells the windows that the office changed, then answers the failure that stopped the change part way. */
  private changedWith(failure: StorageFailure): Result<void, StorageFailure> {
    this.events.publish({ type: 'office.changed' });
    return Fail(failure);
  }

  /** Whether the floor's folder, and the worktrees beside it, may go from disk. */
  private async checkDeletion(
    floor: Floor,
  ): Promise<Result<void, FolderNotDeletableFailure | StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    const otherFloors = floors.filter((other) => other.id !== floor.id).map((other) => other.path);
    const [, checkFailure] = this.folderDeletion.checkFolderDeletion(floor.path, {
      home: homedir(),
      officeData: this.dataFolder.root,
      otherFloors,
    });
    if (checkFailure) return Fail(checkFailure);
    for (const path of [floor.path, this.folderDeletion.worktreesBeside(floor.path)]) {
      if (await this.remover.isLink(path)) {
        return Fail(new FolderNotDeletableFailure('link'));
      }
    }
    return Ok(undefined);
  }

  /** Looks again at whether each floor is a git repository: a folder can become one, or stop being one, between runs. */
  async inspectAll(): Promise<Result<void, StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    for (const floor of floors) {
      const git = await this.folders.repository(floor.path);
      if (JSON.stringify(git) === JSON.stringify(floor.git)) continue;
      const { git: _old, ...rest } = floor;
      const [, saveFailure] = await this.store(git ? { ...rest, git } : rest);
      if (saveFailure) return Fail(saveFailure);
    }
    return Ok(undefined);
  }

  private async edit<F extends Failure>(
    floorId: string,
    change: FloorEdit<F>,
  ): Promise<Result<Floor, F | FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [changed, changeFailure] = await change(floor);
    if (changeFailure) return Fail(changeFailure);
    return this.store(changed);
  }

  private async store(floor: Floor): Promise<Result<Floor, StorageFailure>> {
    const [, failure] = await this.floors.save(floor);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(floor);
  }

  private samePath(a: string, b: string): boolean {
    const normal = (path: string) => path.replace(/[\\/]+$/, '').toLowerCase();
    return normal(a) === normal(b);
  }
}

/** A floor just opened; `readOnly` when the person's account may not write in its folder. */
export type OpenedFloor = Floor & { readonly readOnly?: true };
