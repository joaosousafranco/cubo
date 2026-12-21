import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';

const STORAGE = new StorageFailure('disk full');

/** People the office hired for their tasks: they leave once nothing holds them. */
const RITA = aStaffMember({ autoHired: true });
const ANA = aStaffMember({ id: 'staff-2', name: 'Ana', autoHired: true });
const RUI = aStaffMember({ id: 'staff-3', name: 'Rui', autoHired: true });
const EVA = aStaffMember({ id: 'staff-4', name: 'Eva', autoHired: true });
/** Someone the user hired by hand: they stay until fired. */
const INES = aStaffMember({ id: 'staff-5', name: 'Inês' });

async function officeWith(staff: StaffMember[], tasks: Task[], floor = aFloor()) {
  const office = testOffice({
    floors: [floor, aFloor({ id: 'floor-2', name: 'billing' })],
    agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
    staff,
    tasks,
  });
  await office.journal.load();
  return office;
}

type Office = Awaited<ReturnType<typeof officeWith>>;

/** Who is still on the floors, and the leaving notices, each with the names it holds. */
function floorsNow(office: Office) {
  return {
    staff: office.staff.all().map((member) => member.name),
    left: office.notices.list().flatMap((notice) => (notice.kind === 'left' ? [notice.names] : [])),
  };
}

describe('PeopleLeaving', () => {
  describe('happy path', () => {
    it('lets a person go at once when their only task closes, and names them in one notice', async () => {
      // Arrange
      const office = await officeWith([RITA], [aTask({ status: 'idle', turns: 1 })]);

      // Act
      const [, failure] = await office.tasksService.close('task-1');

      // Assert
      expect({ failure, ...floorsNow(office) }).toEqual({
        failure: undefined,
        staff: [],
        left: [['Rita']],
      });
    });

    it('keeps a person while another task of theirs is open', async () => {
      // Arrange
      const office = await officeWith(
        [RITA],
        [aTask({ status: 'idle', turns: 1 }), aTask({ id: 'task-2', status: 'idle', turns: 1 })],
      );

      // Act
      await office.tasksService.close('task-1');

      // Assert
      expect(floorsNow(office)).toEqual({ staff: ['Rita'], left: [] });
    });

    it('keeps the person of a stopped task, when it stops and after', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, ANA],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', status: 'stopped' }),
        ],
      );

      // Act
      await office.tasksService.stop('task-1');
      const [ids] = await office.peopleLeaving.sweep();

      // Assert
      expect({ ids, task: office.journal.get('task-1')?.status, ...floorsNow(office) }).toEqual({
        ids: [],
        task: 'stopped',
        staff: ['Rita', 'Ana'],
        left: [],
      });
    });

    it('keeps a helper whose part is done while the lead’s task is open, and lets them go when it closes', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, ANA],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', parentTaskId: 'task-1', status: 'closed' }),
        ],
      );

      // Act
      const [whileOpen] = await office.peopleLeaving.sweep();
      await office.tasksService.close('task-1');

      // Assert
      expect({ whileOpen, ...floorsNow(office) }).toEqual({
        whileOpen: [],
        staff: [],
        left: [['Rita', 'Ana']],
      });
    });

    it('lets the helpers go when their lead is fired, once the lead has gone', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, ANA, RUI],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', parentTaskId: 'task-1', status: 'closed' }),
          aTask({ id: 'task-3', staffId: 'staff-3', status: 'idle', turns: 1 }),
        ],
      );

      // Act
      const [, failure] = await office.staffService.fire('staff-1');

      // Assert
      expect({ failure, ...floorsNow(office) }).toEqual({
        failure: undefined,
        staff: ['Rui'],
        left: [['Ana']],
      });
    });

    it('lets a helper go once the lead dismisses them, while the lead stays on their open task', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, ANA],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', parentTaskId: 'task-1', status: 'idle' }),
        ],
      );

      // Act
      const [said] = await office.teamwork.dismiss('task-1', 'Ana');

      // Assert
      expect({ said: said?.startsWith('Dismissed Ana'), ...floorsNow(office) }).toEqual({
        said: true,
        staff: ['Rita'],
        left: [['Ana']],
      });
    });

    it('names the lead and their three helpers in one notice when the lead’s task closes', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, ANA, RUI, EVA],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', parentTaskId: 'task-1', status: 'idle' }),
          aTask({ id: 'task-3', staffId: 'staff-3', parentTaskId: 'task-1', status: 'closed' }),
          aTask({ id: 'task-4', staffId: 'staff-4', parentTaskId: 'task-1', status: 'queued' }),
        ],
      );

      // Act
      await office.tasksService.close('task-1');

      // Assert
      expect(floorsNow(office)).toEqual({ staff: [], left: [['Rita', 'Ana', 'Rui', 'Eva']] });
    });

    it('keeps someone hired by hand until fired, after their own task or their part as a helper closes', async () => {
      // Arrange
      const office = await officeWith(
        [RITA, INES, { ...ANA, autoHired: false }],
        [
          aTask({ status: 'idle', turns: 1 }),
          aTask({ id: 'task-2', staffId: 'staff-2', parentTaskId: 'task-1', status: 'idle' }),
          aTask({ id: 'task-5', staffId: 'staff-5', status: 'idle', turns: 1 }),
        ],
      );

      // Act
      await office.tasksService.close('task-5');
      await office.tasksService.close('task-1');
      const [ids] = await office.peopleLeaving.sweep();
      const [, fired] = await office.staffService.fire('staff-5');

      // Assert
      expect({ ids, fired, ...floorsNow(office) }).toEqual({
        ids: [],
        fired: undefined,
        staff: ['Ana'],
        left: [['Rita']],
      });
    });

    it('keeps someone hired by hand who never had a task, and lets an auto-hire without one go', async () => {
      // Arrange
      const office = await officeWith([INES, ANA], []);

      // Act
      const [ids] = await office.peopleLeaving.sweep();

      // Assert
      expect({ ids, ...floorsNow(office) }).toEqual({
        ids: ['staff-2'],
        staff: ['Inês'],
        left: [['Ana']],
      });
    });

    it('keeps the floor’s lead at the head desk without work', async () => {
      // Arrange
      const office = await officeWith(
        [RITA],
        [aTask({ status: 'closed' })],
        aFloor({ lead: { staffId: 'staff-1', since: TEST_NOW } }),
      );

      // Act
      const [left] = await office.peopleLeaving.sweep();

      // Assert
      expect(left).toEqual([]);
    });

    it('keeps a person while queued work on their floor waits for their type, and lets them go once it is gone', async () => {
      // Arrange
      const office = await officeWith(
        [RITA],
        [
          aTask({ id: 'done', status: 'closed' }),
          aTask({ id: 'fits', staffId: undefined, status: 'queued' }),
          aTask({ id: 'other-type', staffId: undefined, status: 'queued', agentTypeId: 'tester' }),
          aTask({ id: 'other-floor', staffId: undefined, status: 'queued', floorId: 'floor-2' }),
          aTask({ id: 'someone-elses', staffId: 'someone-else', status: 'queued' }),
        ],
      );

      // Act
      const [kept] = await office.peopleLeaving.sweep();
      office.journal.save({ ...office.journal.get('fits')!, status: 'closed' });
      const [left] = await office.peopleLeaving.sweep();

      // Assert
      expect({ kept, left }).toEqual({ kept: [], left: ['staff-1'] });
    });

    it('sweeps only the floor it is given, and leaves alone a person whose floor is gone', async () => {
      // Arrange
      const office = await officeWith(
        [
          { ...RITA, autoHired: true },
          { ...ANA, floorId: 'floor-2', autoHired: true },
          { ...RUI, floorId: 'gone', autoHired: true },
        ],
        [],
      );

      // Act
      const [onFloor2] = await office.peopleLeaving.sweep('floor-2');
      const [everywhere] = await office.peopleLeaving.sweep();

      // Assert
      expect({ onFloor2, everywhere, ...floorsNow(office) }).toEqual({
        onFloor2: ['staff-2'],
        everywhere: ['staff-1'],
        staff: ['Rui'],
        left: [['Ana', 'Rita']],
      });
    });

    it('lets a person go once when a firing and a sweep meet, told as fired', async () => {
      // Arrange
      const office = await officeWith([{ ...RITA, autoHired: true }], []);

      // Act
      const firing = office.staffService.fire('staff-1');
      const [left] = await office.peopleLeaving.sweep();
      const [, fireFailure] = await firing;
      await flush();

      // Assert
      expect({
        left,
        fireFailure,
        notices: office.notices.list().map((notice) => notice.kind),
        staff: office.staff.all(),
      }).toEqual({ left: [], fireFailure: undefined, notices: ['released'], staff: [] });
    });

    it('runs sweeps that meet one after the other, so each person leaves once', async () => {
      // Arrange
      const office = await officeWith([{ ...RITA, autoHired: true }], []);

      // Act
      const [first, second] = await Promise.all([
        office.peopleLeaving.sweep(),
        office.peopleLeaving.sweep(),
      ]);

      // Assert
      expect({ first: first[0], second: second[0], ...floorsNow(office) }).toEqual({
        first: ['staff-1'],
        second: [],
        staff: [],
        left: [['Rita']],
      });
    });
  });

  describe('must not change', () => {
    it('still hires for a task of a type once its only person has left', async () => {
      // Arrange
      const office = await officeWith([RITA], [aTask({ status: 'idle', turns: 1 })]);
      await office.tasksService.close('task-1');

      // Act
      const [start] = await office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Fix the next bug',
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
      });

      // Assert
      expect({ outcome: start?.outcome, left: floorsNow(office).left }).toEqual({
        outcome: 'hired',
        left: [['Rita']],
      });
    });

    it('keeps the limit of people working at once when someone leaves: a new task still queues at it', async () => {
      // Arrange
      const office = testOffice({
        settings: { maxWorking: 1 },
        staff: [RITA, ANA],
        tasks: [aTask({ id: 'task-ana', staffId: 'staff-2', status: 'idle', turns: 1 })],
      });
      await office.tasksService.recover();
      await office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Fix the bug',
        target: { kind: 'person', staffId: 'staff-1' },
      });
      await flush();

      // Act
      await office.tasksService.close('task-ana');
      const [start] = await office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Fix the next bug',
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
      });

      // Assert
      expect({ outcome: start?.outcome, ...floorsNow(office) }).toEqual({
        outcome: 'queued',
        staff: ['Rita'],
        left: [['Ana']],
      });
    });
  });

  describe('work that comes while someone leaves', () => {
    it.each([
      ['a task of their own', aTask({ id: 'task-2', status: 'working' })],
      [
        'queued work for their type',
        aTask({
          id: 'task-2',
          staffId: undefined,
          status: 'queued',
          agentTypeId: 'software-engineer',
        }),
      ],
    ])(
      'keeps the person when %s comes after the sweep looked, and closes nothing',
      async (_, task) => {
        // Arrange
        const office = await officeWith([RITA], [aTask({ status: 'closed', turns: 1 })]);
        const get = office.staff.get.bind(office.staff);
        vi.spyOn(office.staff, 'get').mockImplementationOnce(async (id) => {
          office.journal.save(task);
          return get(id);
        });

        // Act
        const [ids] = await office.peopleLeaving.sweep();

        // Assert
        expect({
          ids,
          ...floorsNow(office),
          task: office.journal.get('task-2')?.status,
        }).toEqual({ ids: [], staff: ['Rita'], left: [], task: task.status });
      },
    );

    it.each([
      ['someone free it picked', [{ ...RITA, autoHired: true }], 'staff-1'],
      ['someone it hired', [], 'hire-1'],
    ])(
      'keeps %s for a new task while the task is still on its way to the journal, and the task is theirs',
      async (_, staff, staffId) => {
        // Arrange
        const office = await officeWith(staff, []);
        const keep = office.attachments.keep.bind(office.attachments);
        let letKeepGo = () => {};
        const held = new Promise<void>((resolve) => {
          letKeepGo = resolve;
        });
        let keeping = () => {};
        const reached = new Promise<void>((resolve) => {
          keeping = resolve;
        });
        vi.spyOn(office.attachments, 'keep').mockImplementationOnce(async (place, attachments) => {
          keeping();
          await held;
          return keep(place, attachments);
        });

        // Act
        const starting = office.tasksService.create({
          floorId: 'floor-1',
          prompt: 'Fix the bug',
          target: { kind: 'agentType', agentTypeId: 'software-engineer' },
        });
        await reached;
        const [ids] = await office.peopleLeaving.sweep();
        letKeepGo();
        const [start] = await starting;

        // Assert
        expect({
          ids,
          onFloor: office.staff.all().map((member) => member.id),
          taskOf: office.journal.get(start!.task.id)?.staffId,
        }).toEqual({ ids: [], onFloor: [staffId], taskOf: staffId });
      },
    );

    it('lets the person go once the task that picked them could not be saved', async () => {
      // Arrange
      const office = await officeWith([{ ...RITA, autoHired: true }], []);
      office.attachments.failOn('keep');
      await office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Fix the bug',
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
      });

      // Act
      const [ids] = await office.peopleLeaving.sweep();

      // Assert
      expect(ids).toEqual(['staff-1']);
    });

    it('keeps a person made director after the sweep looked, at the head desk', async () => {
      // Arrange
      const office = await officeWith([{ ...RITA, autoHired: true }], []);
      const get = office.staff.get.bind(office.staff);
      vi.spyOn(office.staff, 'get').mockImplementationOnce(async (id) => {
        await office.floors.save({
          ...office.floors.find('floor-1')!,
          lead: { staffId: 'staff-1', since: TEST_NOW },
        });
        return get(id);
      });

      // Act
      const [ids] = await office.peopleLeaving.sweep();

      // Assert
      expect({
        ids,
        staff: office.staff.all().map((member) => member.id),
        lead: office.floors.find('floor-1')?.lead?.staffId,
      }).toEqual({ ids: [], staff: ['staff-1'], lead: 'staff-1' });
    });
  });

  describe('error handling', () => {
    it('runs the next sweep after one that broke, and tells the caller of the broken one', async () => {
      // Arrange
      const office = await officeWith([RITA], [aTask({ status: 'closed', turns: 1 })]);
      vi.spyOn(office.staffService, 'leave').mockRejectedValueOnce(new Error('broken'));

      // Act
      const broken = await office.peopleLeaving.sweep().catch((error: Error) => error.message);
      const [ids] = await office.peopleLeaving.sweep();

      // Assert
      expect({ broken, ids, ...floorsNow(office) }).toEqual({
        broken: 'broken',
        ids: ['staff-1'],
        staff: [],
        left: [['Rita']],
      });
    });

    it.each([
      ['floors', 'list'],
      ['floors', 'get'],
      ['staff', 'list'],
      ['staff', 'get'],
      ['staff', 'remove'],
    ] as const)(
      'stops and reports a storage failure from %s.%s, letting nobody go',
      async (repository, operation) => {
        // Arrange
        const office = await officeWith(
          [
            { ...RITA, autoHired: true },
            { ...ANA, autoHired: true },
          ],
          [],
        );
        office[repository].failOn(operation, STORAGE);

        // Act
        const [, failure] = await office.peopleLeaving.sweep();

        // Assert
        expect({ failure, left: floorsNow(office).left }).toEqual({ failure: STORAGE, left: [] });
      },
    );
  });
});
