import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { StaffService } from '../../domain/services/staff-service/StaffService';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const WAIT = { timeout: 4_500, interval: 10 };
// The moments are armed deterministically by gates (spies that fire when the sweep reaches the person), not by timing,
// so two runs of each moment are enough; only `together` staggers by the run's index to vary the race.
const LOOPS = 2;

/**
 * Where a task for the type meets the sweep that lets its free person go:
 * - `looked`: the sweep has judged the person free, and has not started letting them go;
 * - `leaving`: the person is on their way out (the office reads them once more before removing them);
 * - `together`: the close and the new task race over HTTP with nothing held, staggered by a few milliseconds.
 */
const MOMENTS = ['looked', 'leaving', 'together'] as const;
type Moment = (typeof MOMENTS)[number];

/** Who takes the task: the person still on the floor when the sweep asks again; else another (hired) person. */
const EXPECTED_HOLDER: Record<Moment, unknown> = {
  looked: 'the person being swept',
  leaving: 'another',
  together: expect.stringMatching(/^(the person being swept|another)$/),
};

/**
 * D10 slice 1, review finding 1: a task for a type that reaches a person of that type while a sweep lets them go is never
 * lost. Its person stays, or another takes it; nothing it holds is closed.
 */
describe('A task that comes while its type is swept (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await office.dispose();
  });

  async function aFloor() {
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    return { floorId: floor.id, departmentId: departments[0].id };
  }

  /** Gives the floor a task for any software engineer, and waits until someone holds it or it queues. */
  async function aTaskForTheType(floorId: string): Promise<string> {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt: 'Build the parser',
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(() => expect(office.task(task.id)?.staffId).toBeDefined(), WAIT);
    return task.id;
  }

  /** Arms the moment: the next time the sweep reaches `staffId` there, a task for the type is given first. */
  function meetAt(
    moment: Moment,
    floorId: string,
    staffId: string,
  ): { taskId: () => string | undefined } {
    let taskId: string | undefined;
    const staffService = office.get(StaffService);
    if (moment === 'looked') {
      const leave = staffService.leave.bind(staffService);
      vi.spyOn(staffService, 'leave').mockImplementation(async (member, stillFree) => {
        if (member.id === staffId && !taskId) taskId = await aTaskForTheType(floorId);
        return leave(member, stillFree);
      });
    }
    if (moment === 'leaving') {
      const staff = office.get(StaffRepository);
      const get = staff.get.bind(staff);
      vi.spyOn(staff, 'get').mockImplementation(async (id) => {
        if (id === staffId && !taskId && staffService.isLeaving(id))
          taskId = await aTaskForTheType(floorId);
        return get(id);
      });
    }
    return { taskId: () => taskId };
  }

  describe('happy path', () => {
    // One test per moment, so each stays far inside the 5 s a test has even on a loaded machine.
    it.each(MOMENTS)(
      `keeps the task and a person for it, and closes nothing else, when it meets the sweep at "%s" (${LOOPS} runs)`,
      async (moment) => {
        // Arrange
        const { floorId } = await aFloor();
        const outcomes: unknown[] = [];
        const ended = new Set<string>();

        for (let run = 0; run < LOOPS; run++) {
          // The office hires Ana for her own task, on the empty floor: someone it hired leaves once nothing holds them.
          const { task: own } = valueIn(
            await office.run('tasks.create', {
              floorId,
              prompt: 'Look at the README',
              target: { kind: 'agentType', agentTypeId: 'software-engineer' },
              hireName: `Ana ${run}`,
              finishOnItsOwn: false,
            }),
            started,
          );
          await vi.waitFor(() => expect(office.task(own.id)?.status).toBe('idle'), WAIT);
          const ana = office.task(own.id)!.staffId!;
          const met = meetAt(moment, floorId, ana);

          // Act
          let newTask: string | undefined;
          if (moment === 'together') {
            const [, given] = await Promise.all([
              office.run('tasks.close', { taskId: own.id }),
              new Promise((resolve) => setTimeout(resolve, run)).then(() =>
                aTaskForTheType(floorId),
              ),
            ]);
            newTask = given;
          } else {
            await office.run('tasks.close', { taskId: own.id });
            newTask = met.taskId();
          }
          vi.restoreAllMocks();
          await vi.waitFor(() => expect(office.task(newTask ?? '')?.status).toBe('idle'), WAIT);

          // Gathered here, asserted for every run together at the end.
          const { staff } = await office.snapshot();
          const holder = office.task(newTask ?? '')?.staffId;
          const closedOthers = office
            .tasks()
            .filter((task) => task.status === 'closed' && task.id !== own.id && !ended.has(task.id))
            .map((task) => task.id);
          outcomes.push({
            met: newTask !== undefined,
            newTask: office.task(newTask ?? '')?.status,
            heldBy: holder === ana ? 'the person being swept' : 'another',
            holderOnFloor: staff.some(
              (member) => member.id === holder && member.agentTypeId === 'software-engineer',
            ),
            closedOthers,
          });

          // Clean up: the run's work ends and its people leave, so the next run starts from an empty floor.
          await office.run('tasks.close', { taskId: newTask ?? '' });
          await vi.waitFor(async () => expect((await office.snapshot()).staff).toEqual([]), WAIT);
          ended.add(own.id).add(newTask ?? '');
        }

        // Assert
        expect(outcomes).toEqual(
          Array.from({ length: LOOPS }, () => ({
            met: true,
            newTask: 'idle',
            heldBy: EXPECTED_HOLDER[moment],
            holderOnFloor: true,
            closedOthers: [],
          })),
        );
      },
    );
  });
});
