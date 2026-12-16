import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { AutonomyPreset } from '#shared/kernel/Autonomy';
import type { DepartmentColor } from '#shared/kernel/DepartmentColor';
import {
  addDepartment,
  createFloor,
  type Floor,
  findDepartment,
  inLiftOrder,
  moveFloor,
  removeDepartment,
  renameFloor,
  updateDepartment,
} from '../../models/floor/Floor';
import { type DialChanges, setDial, setTypeDial } from '../../models/floor/FloorDial';
import { checkFolderDeletion, worktreesBeside } from '../../models/floor/FolderDeletion';
import type { DepartmentHasStaffFailure } from '../../models/floor/failures/DepartmentHasStaffFailure';
import { DepartmentNotFoundFailure } from '../../models/floor/failures/DepartmentNotFoundFailure';
import { FloorAlreadyOpenFailure } from '../../models/floor/failures/FloorAlreadyOpenFailure';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { FolderNotDeletableFailure } from '../../models/floor/failures/FolderNotDeletableFailure';
import { FolderNotFoundFailure } from '../../models/floor/failures/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../models/floor/failures/FolderNotReadableFailure';
import type { InvalidFloorFailure } from '../../models/floor/failures/InvalidFloorFailure';
import { type StaffingChanges, setStaffing } from '../../models/floor/StaffingPolicy';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { StaffMember } from '../../models/staff/StaffMember';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, FolderInspector, FolderRemoval, IdGenerator } from '../../ports/System';
import type { Worktrees } from '../../ports/Worktrees';
import type { TaskJournal } from '../tasks/TaskJournal';
import type { TaskRunner } from '../tasks/TaskRunner';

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

type RemoveDepartmentFailure = StorageFailure | DepartmentNotFoundFailure | DepartmentHasStaffFailure;

type FloorEdit<F extends Failure> = (floor: Floor) => Result<Floor, F> | Promise<Result<Floor, F>>;

export class FloorsService {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly staff: Repository<StaffMember>,
    private readonly journal: TaskJournal,
    private readonly runner: TaskRunner,
    private readonly folders: FolderInspector,
    private readonly worktrees: Pick<Worktrees, 'tidy'>,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly removal: FolderRemoval,
  ) {}

  /** The floors as the lift shows them, ground floor first. */
  async list(): Promise<Result<readonly Floor[], StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    return failure ? Fail(failure) : Ok(inLiftOrder(floors));
  }

  /** Moves a floor to another level of the lift, 0 being the ground floor; the floors' numbers follow. */
  async move(floorId: string, to: number): Promise<Result<void, FloorNotFoundFailure | StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    const [moved, moveFailure] = moveFloor(floors, floorId, to);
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
      InvalidFloorFailure | FolderNotFoundFailure | FolderNotReadableFailure | FloorAlreadyOpenFailure | StorageFailure
    >
  > {
    const [floor, failure] = createFloor({
      id: this.ids.newId(),
      path,
      now: this.clock.now(),
      ...(name ? { name } : {}),
    });
    if (failure) return Fail(failure);
    const access = await this.folders.access(floor.path);
    if (access === 'missing') return Fail(new FolderNotFoundFailure(floor.path));
    if (access === 'unreadable') return Fail(new FolderNotReadableFailure(floor.path, this.folders.system));
    const [existing, listFailure] = await this.floors.list();
    if (listFailure) return Fail(listFailure);
    if (existing.some((f) => samePath(f.path, floor.path))) return Fail(new FloorAlreadyOpenFailure(floor.path));
    const git = await this.folders.repository(floor.path);
    const [stored, storeFailure] = await this.store(git ? { ...floor, git } : floor);
    if (storeFailure) return Fail(storeFailure);
    return Ok(access === 'readOnly' ? { ...stored, readOnly: true } : stored);
  }

  rename(floorId: string, name: string) {
    return this.edit(floorId, (floor) => renameFloor(floor, name));
  }

  addDepartment(floorId: string, input: DepartmentInput) {
    return this.edit(floorId, (floor) => addDepartment(floor, { id: this.ids.newId(), ...input }));
  }

  updateDepartment(floorId: string, departmentId: string, changes: DepartmentChanges) {
    return this.edit(floorId, (floor) => updateDepartment(floor, departmentId, changes));
  }

  setStaffing(floorId: string, changes: StaffingChanges) {
    return this.edit(floorId, (floor) => setStaffing(floor, changes));
  }

  /** Sets the floor's autonomy dial; tasks started afterwards follow it. */
  setAutonomy(floorId: string, changes: DialChanges) {
    return this.edit(floorId, (floor) => setDial(floor, changes));
  }

  /** Puts every agent of a type on this floor on a preset of its own, or back on the floor's dial with nothing. */
  setTypeDial(floorId: string, agentTypeId: string, preset: AutonomyPreset | null) {
    return this.edit(floorId, (floor) => Ok(setTypeDial(floor, agentTypeId, preset)));
  }

  /** Removes a department; with `moveTo`, its people move to that department of the floor first. */
  removeDepartment(floorId: string, departmentId: string, moveTo?: string) {
    return this.edit(floorId, async (floor): Promise<Result<Floor, RemoveDepartmentFailure>> => {
      const [everyone, failure] = await this.staff.list();
      if (failure) return Fail(failure);
      const members = everyone.filter((m) => m.departmentId === departmentId);
      if (moveTo !== undefined && members.length > 0) {
        if (moveTo === departmentId || !findDepartment(floor, moveTo))
          return Fail(new DepartmentNotFoundFailure(moveTo));
        for (const member of members) {
          const [, saveFailure] = await this.staff.save({ ...member, departmentId: moveTo });
          if (saveFailure) return Fail(saveFailure);
        }
        return removeDepartment(floor, departmentId, 0);
      }
      return removeDepartment(floor, departmentId, members.length);
    });
  }

  /**
   * Closes a floor: its tasks close (a turn running is cancelled), its people leave and its worktrees are tidied. With
   * `deleteFolder`, the folder and its worktrees go from disk too, once the office has checked it may delete them; when it
   * may not, nothing is closed. `release` lets go of what else works in the folder (shells, browsers, chats) before it goes.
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
    const tasks = this.journal.all().filter((task) => task.floorId === floorId);
    for (const task of tasks) {
      await this.runner.dismiss(task.id);
      this.journal.remove(task.id);
    }
    for (const member of everyone.filter((m) => m.floorId === floorId)) {
      await this.staff.remove(member.id);
    }
    const [, removeFailure] = await this.floors.remove(floorId);
    if (removeFailure) return Fail(removeFailure);
    if (floor.git) await this.worktrees.tidy(floor.path);
    this.events.publish({ type: 'office.changed' });
    await release();
    if (!deleteFolder) return Ok(undefined);
    const [, worktreesFailure] = await this.removal.folders.remove(worktreesBeside(floor.path));
    if (worktreesFailure) return Fail(worktreesFailure);
    return this.removal.folders.remove(floor.path);
  }

  /** Whether the floor's folder, and the worktrees beside it, may go from disk. */
  private async checkDeletion(floor: Floor): Promise<Result<void, FolderNotDeletableFailure | StorageFailure>> {
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    const otherFloors = floors.filter((other) => other.id !== floor.id).map((other) => other.path);
    const [, checkFailure] = checkFolderDeletion(floor.path, {
      home: this.removal.home,
      officeData: this.removal.officeData,
      otherFloors,
    });
    if (checkFailure) return Fail(checkFailure);
    for (const path of [floor.path, worktreesBeside(floor.path)]) {
      if (await this.removal.folders.isLink(path)) {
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
}

/** A floor just opened; `readOnly` when the person's account may not write in its folder. */
export type OpenedFloor = Floor & { readonly readOnly?: true };

function samePath(a: string, b: string): boolean {
  const normal = (path: string) => path.replace(/[\\/]+$/, '').toLowerCase();
  return normal(a) === normal(b);
}
