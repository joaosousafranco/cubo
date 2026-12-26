import { homedir } from 'node:os';

import { Fail } from '@jsfsi-core/ts-crossplatform';

import { aFloor, aStaffMember, aTask } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { DepartmentHasStaffFailure } from '../../models/DepartmentHasStaffFailure';
import { DepartmentNotFoundFailure } from '../../models/DepartmentNotFoundFailure';
import { FloorAlreadyOpenFailure } from '../../models/FloorAlreadyOpenFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { FolderNotDeletableFailure } from '../../models/FolderNotDeletableFailure';
import { FolderNotFoundFailure } from '../../models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../models/FolderNotReadableFailure';
import { InvalidFloorFailure } from '../../models/InvalidFloorFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { ToolProposal } from '../../models/ToolProposal';

const STORAGE = new StorageFailure('disk full');

/** A tool the user declined on a floor: kept with the floor until it closes. */
const proposalOn = (floorId: string): ToolProposal => ({
  id: 'tool-proposal-0',
  floorId,
  tool: 'jq',
  ids: {},
  why: 'To read JSON.',
  taskIds: [],
  state: 'declined',
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
});
const ENGINEERING = {
  id: 'dep-1',
  name: 'Engineering',
  color: 'violet' as const,
  defaultAgentTypeId: 'software-engineer',
};
const QUALITY = { id: 'dep-2', name: 'Quality', color: 'teal' as const };

describe('FloorsService', () => {
  describe('happy path', () => {
    it('opens a folder as a new floor', async () => {
      const office = testOffice({ floors: [] });

      const [floor] = await office.floorsService.open('/work/billing');
      const [floors] = await office.floorsService.list();

      expect(floor).toEqual({
        id: 'opened-floor-1',
        name: 'billing',
        path: '/work/billing',
        departments: [],
        createdAt: TEST_NOW,
        interview: { state: 'pending' },
      });
      expect(floors).toEqual([floor]);
      expect(office.events.ofType('office.changed')).toHaveLength(1);
    });

    it('tags a folder at the top of a git repository as a git floor, with the branch it is on', async () => {
      // Arrange
      const office = testOffice({
        floors: [],
        repositories: { '/work/billing': { baseBranch: 'main' } },
      });

      // Act
      const [floor] = await office.floorsService.open('/work/billing');

      // Assert
      expect(floor!.git).toEqual({ baseBranch: 'main' });
    });

    it('looks again at which floors are git repositories', async () => {
      // Arrange
      const office = testOffice({
        floors: [
          aFloor(),
          aFloor({ id: 'floor-2', path: '/work/billing', git: {} }),
          aFloor({ id: 'floor-3', path: '/work/web' }),
        ],
        repositories: { '/work/orders-api': { baseBranch: 'main' } },
      });

      // Act
      const [, failure] = await office.floorsService.inspectAll();

      // Assert
      const [floors] = await office.floorsService.list();
      expect({ failure, git: floors!.map((floor) => floor.git) }).toEqual({
        failure: undefined,
        git: [{ baseBranch: 'main' }, undefined, undefined],
      });
    });

    it.each(['list', 'save'] as const)(
      'reports floors it cannot %s while looking at them again',
      async (operation) => {
        // Arrange
        const office = testOffice({ repositories: { '/work/orders-api': {} } });
        office.floors.failOn(operation, new StorageFailure(new Error('disk')));

        // Act
        const [, failure] = await office.floorsService.inspectAll();

        // Assert
        expect(failure).toBeInstanceOf(StorageFailure);
      },
    );

    it('opens a folder with a chosen name', async () => {
      const office = testOffice({ floors: [] });

      const [floor] = await office.floorsService.open('/work/billing', 'Billing');

      expect(floor!.name).toBe('Billing');
    });

    it('renames a floor', async () => {
      const office = testOffice();

      const [floor] = await office.floorsService.rename('floor-1', 'Orders');

      expect(office.floors.find('floor-1')).toEqual({ ...aFloor(), name: 'Orders' });
      expect(floor).toEqual(office.floors.find('floor-1'));
    });

    it('adds, updates and removes a department', async () => {
      const office = testOffice({ staff: [] });

      await office.floorsService.addDepartment('floor-1', { name: 'Quality' });
      await office.floorsService.updateDepartment('floor-1', 'department-1', {
        name: 'QA',
        defaultAgentTypeId: 'tester',
      });
      const added = office.floors.find('floor-1')!.departments[1];
      await office.floorsService.removeDepartment('floor-1', 'department-1');

      expect(added).toEqual({
        id: 'department-1',
        name: 'QA',
        color: 'emerald',
        defaultAgentTypeId: 'tester',
      });
      expect(office.floors.find('floor-1')!.departments).toEqual(aFloor().departments);
    });

    it('empties the head desk before it lets go of the tasks, and forgets the overlaps told on the floor', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } })],
        staff: [aStaffMember()],
        tasks: [aTask({ status: 'idle' })],
      });
      await office.journal.load();
      await office.leadRecords.save({
        id: 'told',
        floorId: 'floor-1',
        at: TEST_NOW,
        kind: 'conflict',
        leadId: 'staff-1',
        leadName: 'Rita',
        key: 'a|b',
      });
      await office.lead.load();
      const leadWhenDismissed: unknown[] = [];
      const dismiss = office.runner.dismiss.bind(office.runner);
      vi.spyOn(office.runner, 'dismiss').mockImplementation(async (taskId) => {
        leadWhenDismissed.push(office.floors.find('floor-1')?.lead);
        return dismiss(taskId);
      });

      // Act
      const [, failure] = await office.floorsService.close('floor-1');

      // Assert
      expect({
        failure,
        leadWhenDismissed,
        conflicts: office.lead.list().filter((entry) => entry.kind === 'conflict'),
      }).toEqual({ failure: undefined, leadWhenDismissed: [undefined], conflicts: [] });
    });

    it('closes a floor with its people, tasks and kept scripts', async () => {
      // Arrange
      const office = testOffice({
        tasks: [aTask({ status: 'idle' }), aTask({ id: 'task-2', floorId: 'floor-2' })],
        toolProposals: [
          { ...proposalOn('floor-1'), id: 'tool-proposal-1' },
          { ...proposalOn('floor-2'), id: 'tool-proposal-2' },
        ],
        scripts: [
          {
            id: 'script-1',
            floorId: 'floor-1',
            scope: 'floor',
            name: 'db-report',
            file: 'db-report.mjs',
            description: 'Counts.',
            usage: 'node {path}',
            source: { kind: 'you' },
            kept: true,
            createdAt: '2026-12-01T10:00:00.000Z',
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
        ],
      });
      await office.journal.load();
      await office.scripts.load();
      await office.toolProposals.load();

      // Act
      const [, failure] = await office.floorsService.close('floor-1');

      // Assert
      expect({
        failure,
        floors: office.floors.all(),
        staff: office.staff.all(),
        tasks: office.journal.all().map((t) => t.id),
        tidied: office.worktrees.tidied,
        scripts: office.scriptRecords.all(),
        toolProposals: office.toolProposalRecords.all().map((proposal) => proposal.id),
      }).toEqual({
        failure: undefined,
        floors: [],
        staff: [],
        tasks: ['task-2'],
        tidied: [],
        scripts: [],
        toolProposals: ['tool-proposal-2'],
      });
    });

    it("closing deletes the floor's data folder last", async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ git: { baseBranch: 'main' } })],
        tasks: [aTask({ status: 'idle' })],
      });
      await office.journal.load();
      const steps = {
        dismiss: vi.spyOn(office.runner, 'dismiss'),
        forgetTask: vi.spyOn(office.journal, 'remove'),
        dropNotices: vi.spyOn(office.notices, 'dropTasks'),
        removeStaff: vi.spyOn(office.staff, 'remove'),
        leaveLibrary: vi.spyOn(office.floorLibrary, 'leaveFloor'),
        removeFloor: vi.spyOn(office.floors, 'remove'),
        removeScripts: vi.spyOn(office.scripts, 'removeFloor'),
        removeToolProposals: vi.spyOn(office.toolProposals, 'removeFloor'),
        removeSpec: vi.spyOn(office.spec, 'removeFloor'),
        removeSpecChanges: vi.spyOn(office.specChanges, 'removeFloor'),
        dropUsage: vi.spyOn(office.usage, 'dropFloor'),
        tidy: vi.spyOn(office.worktrees, 'tidy'),
        removeFolder: vi.spyOn(office.floorData, 'remove'),
      };
      const release = vi.fn(async () => undefined);
      let changedBefore = 0;
      office.floorData.onRemove = () => {
        changedBefore = office.events.ofType('office.changed').length;
      };

      // Act
      const [, failure] = await office.floorsService.close('floor-1', false, release);

      // Assert
      const order = Object.entries({ ...steps, release })
        .map(([name, spy]) => [name, spy.mock.invocationCallOrder[0]] as const)
        .sort(([, a], [, b]) => a! - b!)
        .map(([name]) => name);
      expect({
        failure,
        order,
        removed: office.floorData.removed,
        changedAfter: office.events.ofType('office.changed').length - changedBefore,
      }).toEqual({
        failure: undefined,
        order: [
          'dismiss',
          'forgetTask',
          'release',
          'dropNotices',
          'removeStaff',
          'leaveLibrary',
          'removeFloor',
          'removeScripts',
          'removeToolProposals',
          'removeSpec',
          'removeSpecChanges',
          'dropUsage',
          'tidy',
          'removeFolder',
        ],
        removed: ['floor-1'],
        changedAfter: 1,
      });
    });

    it("closing stops the floor's work before removing its records", async () => {
      // Arrange
      const office = testOffice({ tasks: [aTask({ status: 'idle' })] });
      await office.journal.load();
      const seen: unknown[] = [];

      // Act
      await office.floorsService.close('floor-1', false, async () => {
        seen.push({
          tasks: office.journal.all().length,
          staff: office.staff.all().length,
          floors: office.floors.all().length,
        });
      });

      // Assert
      expect(seen).toEqual([{ tasks: 0, staff: 1, floors: 1 }]);
    });

    it("closing drops the notices of the floor's tasks", async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/billing' })],
        tasks: [aTask({ status: 'idle' }), aTask({ id: 'task-2', floorId: 'floor-2' })],
      });
      await office.journal.load();
      for (const taskId of ['task-1', 'task-2']) {
        office.notices.publish({
          type: 'notice',
          notice: { kind: 'taskFailed', taskId, title: 'Fix it', message: 'Broke.' },
        });
      }

      // Act
      await office.floorsService.close('floor-1');

      // Assert
      expect(office.notices.list().map((notice) => 'taskId' in notice && notice.taskId)).toEqual([
        'task-2',
      ]);
    });

    it('closing answers the folder failure after the floor is gone', async () => {
      // Arrange
      const office = testOffice();
      office.floorData.failing = STORAGE;
      let changedBefore = 0;
      office.floorData.onRemove = () => {
        changedBefore = office.events.ofType('office.changed').length;
      };

      // Act
      const [, failure] = await office.floorsService.close('floor-1', true);

      // Assert
      expect({
        failure,
        floors: office.floors.all(),
        changedAfter: office.events.ofType('office.changed').length - changedBefore,
        deleted: office.folderRemover.removed,
      }).toEqual({ failure: STORAGE, floors: [], changedAfter: 1, deleted: [] });
    });

    it('reports a library it cannot leave when closing, before removing the floor', async () => {
      // Arrange
      const office = testOffice();
      office.agentTypes.failOn('list', STORAGE);

      // Act
      const [, failure] = await office.floorsService.close('floor-1');

      // Assert
      expect({ failure, floors: office.floors.all().length }).toEqual({
        failure: STORAGE,
        floors: 1,
      });
    });

    it('closing tells the windows when the library cannot be left after the tasks and people went', async () => {
      // Arrange
      const office = testOffice({ tasks: [aTask()] });
      await office.journal.load();
      let changedBefore = 0;
      vi.spyOn(office.floorLibrary, 'leaveFloor').mockImplementation(async () => {
        changedBefore = office.events.ofType('office.changed').length;
        return Fail(STORAGE);
      });

      // Act
      const [, failure] = await office.floorsService.close('floor-1');

      // Assert
      expect({
        failure,
        changedAfter: office.events.ofType('office.changed').length - changedBefore,
        floors: office.floors.all().length,
      }).toEqual({ failure: STORAGE, changedAfter: 1, floors: 1 });
    });

    it('closing carries on when the notices cannot be saved, and reports that at the end', async () => {
      // Arrange
      const office = testOffice({ tasks: [aTask()], staff: [aStaffMember()] });
      await office.journal.load();
      const leave = vi.spyOn(office.floorLibrary, 'leaveFloor');
      vi.spyOn(office.notices, 'dropTasks').mockResolvedValue(Fail(STORAGE));

      // Act
      const [, failure] = await office.floorsService.close('floor-1', true);

      // Assert
      expect({
        failure,
        left: leave.mock.calls.length,
        staff: office.staff.all().length,
        floors: office.floors.all().length,
        folder: office.floorData.removed,
        deleted: office.folderRemover.removed,
        changed: office.events.ofType('office.changed').length > 0,
      }).toEqual({
        failure: STORAGE,
        left: 1,
        staff: 0,
        floors: 0,
        folder: ['floor-1'],
        deleted: ['/work/orders-api.worktrees', '/work/orders-api'],
        changed: true,
      });
    });

    it('tidies the worktrees of a git floor it closes', async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor({ git: { baseBranch: 'main' } })] });

      // Act
      await office.floorsService.close('floor-1');

      // Assert
      expect(office.worktrees.tidied).toEqual(['/work/orders-api']);
    });
    it("moves a department's people to another department before removing it", async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor({ departments: [ENGINEERING, QUALITY] })] });

      // Act
      const [floor] = await office.floorsService.removeDepartment('floor-1', 'dep-1', 'dep-2');

      // Assert
      expect({
        departments: floor?.departments,
        person: office.staff.find('staff-1')?.departmentId,
      }).toEqual({
        departments: [QUALITY],
        person: 'dep-2',
      });
    });

    it('writes the library into the project only once asked, and takes it back out when switched off', async () => {
      // Arrange
      const office = testOffice();
      const before = office.floors.find('floor-1')?.libraryInProject;

      // Act
      const [on] = await office.floorsService.setLibraryInProject('floor-1', true);
      const clearedWhileOn = [...office.clearedLibraries];
      const [off] = await office.floorsService.setLibraryInProject('floor-1', false);

      // Assert
      expect({
        before,
        on: on?.libraryInProject,
        clearedWhileOn,
        off: off && 'libraryInProject' in off,
        cleared: office.clearedLibraries,
      }).toEqual({
        before: undefined,
        on: true,
        clearedWhileOn: [],
        off: false,
        cleared: ['floor-1'],
      });
    });

    it('answers a failure to take the library back out, or to find the floor', async () => {
      // Arrange
      const office = testOffice();
      const storage = new StorageFailure(new Error('disk'));
      vi.spyOn(office.harnessFolders, 'clear').mockResolvedValue(Fail(storage));

      // Act
      const [, clearFailure] = await office.floorsService.setLibraryInProject('floor-1', false);
      const [, missing] = await office.floorsService.setLibraryInProject('nope', true);

      // Assert
      expect([clearFailure === storage, missing?.name]).toEqual([true, 'FloorNotFoundFailure']);
    });

    it("sets a floor's own staffing, hands auto-hire back to the office, and keeps a release an earlier office stored", async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ staffing: { release: false, releaseAfterHours: 12 } })],
      });

      // Act
      const [own] = await office.floorsService.setStaffing('floor-1', { autoHire: false });
      const [same] = await office.floorsService.setStaffing('floor-1', {});
      const [back] = await office.floorsService.setStaffing('floor-1', { autoHire: null });

      // Assert
      expect({ own: own?.staffing, same: same?.staffing, back: back?.staffing }).toEqual({
        own: { autoHire: false, release: false, releaseAfterHours: 12 },
        same: { autoHire: false, release: false, releaseAfterHours: 12 },
        back: { release: false, releaseAfterHours: 12 },
      });
    });

    it('puts an agent type on a preset of its own, and back on the floor’s dial', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [own] = await office.floorsService.setTypeDial(
        'floor-1',
        'software-engineer',
        'careful',
      );
      const [back] = await office.floorsService.setTypeDial('floor-1', 'software-engineer', null);

      // Assert
      expect({ own: own?.typeDials, back: back?.typeDials }).toEqual({
        own: { 'software-engineer': 'careful' },
        back: undefined,
      });
    });
  });

  describe('error handling', () => {
    it('closes nothing when it cannot empty the head desk', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } })],
        staff: [aStaffMember()],
        tasks: [aTask({ status: 'idle' })],
      });
      await office.journal.load();
      office.floors.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.floorsService.close('floor-1');

      // Assert
      expect({
        failure,
        floors: office.floors.all().length,
        tasks: office.journal.all().length,
      }).toEqual({ failure: STORAGE, floors: 1, tasks: 1 });
    });

    it('refuses a relative path, a missing folder and a folder already open', async () => {
      const office = testOffice({ folders: ['/work/orders-api/'] });

      const [, relative] = await office.floorsService.open('work');
      const [, missing] = await office.floorsService.open('/nowhere');
      const [, open] = await office.floorsService.open('/work/orders-api/');

      expect(relative).toEqual(new InvalidFloorFailure('A floor needs an absolute folder path.'));
      expect(missing).toEqual(new FolderNotFoundFailure('/nowhere'));
      expect(open).toEqual(new FloorAlreadyOpenFailure('/work/orders-api/'));
    });

    it('refuses a folder the person may not open, saying how to give it access', async () => {
      // Arrange
      const office = testOffice({ floors: [] });
      office.folderInspector.unreadable.add('/srv/notes');

      // Act
      const [, failure] = await office.floorsService.open('/srv/notes');

      // Assert
      expect(failure).toEqual(
        new FolderNotReadableFailure(
          '/srv/notes',
          'linux',
          `sudo chown -R "$USER" '/srv/notes' && sudo chmod -R u+rwX '/srv/notes'`,
        ),
      );
      expect(failure).toHaveProperty(
        'fix',
        `sudo chown -R "$USER" '/srv/notes' && sudo chmod -R u+rwX '/srv/notes'`,
      );
    });

    it('opens a folder the person may read but not write, marked so they are warned', async () => {
      // Arrange
      const office = testOffice({ floors: [] });
      office.folderInspector.readOnly.add('/work/billing');

      // Act
      const [floor] = await office.floorsService.open('/work/billing');
      const [floors] = await office.floorsService.list();

      // Assert
      expect({ readOnly: floor?.readOnly, stored: floors?.[0]?.path }).toEqual({
        readOnly: true,
        stored: '/work/billing',
      });
      expect(floors?.[0]).not.toHaveProperty('readOnly');
    });

    it.each(['list', 'save'] as const)(
      'reports a storage failure from floors.%s when opening',
      async (operation) => {
        const office = testOffice();
        office.floors.failOn(operation, STORAGE);

        const [, failure] = await office.floorsService.open('/work/billing');

        expect(failure).toEqual(STORAGE);
      },
    );

    it('moves a floor in the lift, saving only the floors whose place changed, and reports what fails', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/two' })],
      });
      const failing = testOffice();
      failing.floors.failOn('list', STORAGE);
      const unsaved = testOffice();
      unsaved.floors.failOn('save', STORAGE);

      // Act
      const [, moved] = await office.floorsService.move('floor-2', 0);
      const [floors] = await office.floorsService.list();
      const [, missing] = await office.floorsService.move('nope', 0);
      const [, unlisted] = await failing.floorsService.move('floor-1', 0);
      const [, unread] = await failing.floorsService.list();
      const [, notSaved] = await unsaved.floorsService.move('floor-1', 0);

      // Assert
      expect({
        moved,
        floors: floors?.map((floor) => `${floor.id}:${floor.position}`),
        changed: office.events.ofType('office.changed').length,
        failures: [missing, unlisted, unread, notSaved],
      }).toEqual({
        moved: undefined,
        floors: ['floor-2:0', 'floor-1:1'],
        changed: 1,
        failures: [new FloorNotFoundFailure('nope'), STORAGE, STORAGE, STORAGE],
      });
    });

    it('refuses to change an unknown floor or department', async () => {
      const office = testOffice();

      const [, floor] = await office.floorsService.rename('nope', 'X');
      const [, department] = await office.floorsService.updateDepartment('floor-1', 'nope', {
        name: 'X',
      });

      expect(floor).toEqual(new FloorNotFoundFailure('nope'));
      expect(department).toEqual(new DepartmentNotFoundFailure('nope'));
    });

    it("refuses to move a department's people to a department that is not another one of the floor", async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [, missing] = await office.floorsService.removeDepartment('floor-1', 'dep-1', 'nope');
      const [, itself] = await office.floorsService.removeDepartment('floor-1', 'dep-1', 'dep-1');

      // Assert
      expect({ missing, itself }).toEqual({
        missing: new DepartmentNotFoundFailure('nope'),
        itself: new DepartmentNotFoundFailure('dep-1'),
      });
    });

    it("reports a storage failure when moving a department's people", async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor({ departments: [ENGINEERING, QUALITY] })] });
      office.staff.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.floorsService.removeDepartment('floor-1', 'dep-1', 'dep-2');

      // Assert
      expect(failure).toEqual(STORAGE);
    });

    it('refuses to remove a department with people in it', async () => {
      const office = testOffice();

      const [, failure] = await office.floorsService.removeDepartment('floor-1', 'dep-1');

      expect(failure).toEqual(new DepartmentHasStaffFailure('dep-1'));
    });

    it('reports storage failures when editing a floor', async () => {
      const office = testOffice();
      office.floors.failOn('get', STORAGE);
      const other = testOffice();
      other.staff.failOn('list', STORAGE);

      const [, getFailure] = await office.floorsService.rename('floor-1', 'X');
      const [, staffFailure] = await other.floorsService.removeDepartment('floor-1', 'dep-1');

      expect(getFailure).toEqual(STORAGE);
      expect(staffFailure).toEqual(STORAGE);
    });

    it('refuses to close an unknown floor, and stops the work in progress on one it closes', async () => {
      // Arrange
      const office = testOffice({ tasks: [aTask()] });
      await office.journal.load();
      void office.runner.start('task-1', { kind: 'first' });
      await flush();
      const released: string[] = [];

      // Act
      const [, missing] = await office.floorsService.close('nope');
      const [, closed] = await office.floorsService.close('floor-1', false, async () => {
        released.push('shells, browsers, chats');
      });

      // Assert
      expect({
        missing,
        closed,
        tasks: office.journal.all(),
        released,
        deleted: office.folderRemover.removed,
      }).toEqual({
        missing: new FloorNotFoundFailure('nope'),
        closed: undefined,
        tasks: [],
        released: ['shells, browsers, chats'],
        deleted: [],
      });
    });

    it('deletes the folder and its worktrees from disk when asked, after letting go of what works there', async () => {
      // Arrange
      const office = testOffice();
      const order: string[] = [];

      // Act
      const [, failure] = await office.floorsService.close('floor-1', true, async () => {
        order.push(`released with ${office.folderRemover.removed.length} deleted`);
      });

      // Assert
      expect({
        failure,
        order,
        deleted: office.folderRemover.removed,
        floors: office.floors.all(),
      }).toEqual({
        failure: undefined,
        order: ['released with 0 deleted'],
        deleted: ['/work/orders-api.worktrees', '/work/orders-api'],
        floors: [],
      });
    });

    it('closes nothing when the folder may not be deleted', async () => {
      // Arrange
      const office = testOffice({
        floors: [
          aFloor({ id: 'top', path: '/work' }),
          aFloor({ id: 'home', path: `${homedir()}/` }),
          aFloor({ id: 'parent', path: '/srv/projects' }),
          aFloor({ id: 'child', path: '/srv/projects/shop' }),
          aFloor({ id: 'linked', path: '/srv/linked' }),
          aFloor({ id: 'worktrees-linked', path: '/srv/wt' }),
        ],
      });
      office.folderRemover.links.add('/srv/linked');
      office.folderRemover.links.add('/srv/wt.worktrees');

      // Act
      const failures = await Promise.all(
        ['top', 'home', 'parent', 'linked', 'worktrees-linked'].map(
          async (id) => (await office.floorsService.close(id, true))[1],
        ),
      );

      // Assert
      expect({
        failures,
        floors: office.floors.all().length,
        deleted: office.folderRemover.removed,
      }).toEqual({
        failures: [
          new FolderNotDeletableFailure('top'),
          new FolderNotDeletableFailure('guarded'),
          new FolderNotDeletableFailure('floor'),
          new FolderNotDeletableFailure('link'),
          new FolderNotDeletableFailure('link'),
        ],
        floors: 6,
        deleted: [],
      });
    });

    it('reports a floor list it cannot read before deleting, and a folder it cannot delete', async () => {
      // Arrange
      const unread = testOffice();
      unread.floors.failOn('list', STORAGE);
      const stuck = testOffice();
      stuck.folderRemover.failing = STORAGE;

      // Act
      const [, unlisted] = await unread.floorsService.close('floor-1', true);
      const [, undeleted] = await stuck.floorsService.close('floor-1', true);

      // Assert
      expect({ unlisted, undeleted, closed: stuck.floors.all() }).toEqual({
        unlisted: STORAGE,
        undeleted: STORAGE,
        closed: [],
      });
    });

    it.each([
      ['floors', 'get'],
      ['staff', 'list'],
      ['floors', 'remove'],
    ] as const)(
      'reports a storage failure from %s.%s when closing',
      async (repository, operation) => {
        const office = testOffice({ staff: [aStaffMember()] });
        office[repository].failOn(operation, STORAGE);

        const [, failure] = await office.floorsService.close('floor-1');

        expect(failure).toEqual(STORAGE);
      },
    );
  });
});
