import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { Clock } from '../../domain/ports/System';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const records = z.array(z.record(z.string(), z.unknown()));
const WAIT = { timeout: 4_500, interval: 10 };
const SECOND_MS = 1000;
/** A time well clear of now, so the clock a test sets never meets a notice the office posted on its own. */
const T0 = Date.parse('2027-03-01T10:00:00.000Z');

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

/**
 * D10 slice 1, the rules of who leaves when work ends, on the real server with the fake ACP agent: driven only through
 * the commands and the snapshot the console uses.
 */
describe('Who leaves when work ends (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await office.dispose();
  });

  /** A git floor on the fake agent with an Engineering department; `listen` serves it, for the agent's office tools. */
  async function aFloor({ listen = false }: { listen?: boolean } = {}) {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    await git(office.project, 'add', '.');
    await git(office.project, 'commit', '-q', '-m', 'First');
    await office.start({ listen });
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    return { floorId: floor.id, departmentId: departments[0].id };
  }

  /** Someone the user hires by hand: they stay until fired. */
  async function hire(floorId: string, departmentId: string, name: string, agentTypeId: string) {
    return valueIn(
      await office.run('staff.hire', { floorId, departmentId, agentTypeId, name }),
      created,
    ).id;
  }

  /** A task given to the person, which runs one turn and waits idle. */
  async function aTaskFor(floorId: string, staffId: string, prompt = 'Look at the README') {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(() => expect(office.task(task.id)?.status).toBe('idle'), WAIT);
    return task.id;
  }

  /**
   * The office hires `name` for a task given to their type, which runs one turn and waits idle: someone the office hired
   * leaves once nothing holds them.
   */
  async function hiredForATask(
    floorId: string,
    name: string,
    agentTypeId: string,
    { prompt = 'Look at the README', playbookId }: { prompt?: string; playbookId?: string } = {},
  ) {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'agentType', agentTypeId },
        hireName: name,
        finishOnItsOwn: false,
        ...(playbookId ? { playbookId } : {}),
      }),
      started,
    );
    await vi.waitFor(() => expect(office.task(task.id)?.staffId).toBeDefined(), WAIT);
    return { staffId: office.task(task.id)!.staffId!, taskId: task.id };
  }

  async function idle(taskId: string): Promise<void> {
    await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), WAIT);
  }

  async function names(): Promise<string[]> {
    const { staff } = await office.snapshot();
    return staff.map((member) => member.name).sort();
  }

  /** The names of every leaving notice, newest first, as the bell lists them. */
  async function leftNotices(): Promise<readonly (readonly string[])[]> {
    await office.flushEvents();
    const { notices } = await office.snapshot();
    return notices.flatMap((notice) => (notice.kind === 'left' ? [notice.names] : []));
  }

  async function close(taskId: string): Promise<void> {
    valueIn(await office.run('tasks.close', { taskId }), z.unknown());
  }

  /**
   * A lead (Grace), whom the office hired for her task, gave part of it to a helper it hired for the part; the helper's
   * sub-task is done and Grace's turn has ended.
   */
  async function aLeadWithAHelper() {
    const { floorId, departmentId } = await aFloor({ listen: true });
    const delegate = JSON.stringify({
      agentType: 'automation-qa',
      brief: 'Cover the cart',
      to: 'new',
    });
    const { staffId: grace, taskId: leadTask } = await hiredForATask(
      floorId,
      'Grace',
      'product-owner',
      { prompt: `fake: call colleagues_delegate ${delegate}` },
    );
    await vi.waitFor(() => {
      const subTask = office.tasks().find((task) => task.parentTaskId === leadTask);
      expect(subTask?.status).toBe('closed');
      // The helper's report waits in the queue while the lead's turn is still ending: idle alone does not mean done.
      expect(office.task(leadTask)).toMatchObject({ status: 'idle', queuedMessages: [] });
    }, WAIT);
    const helperId = office.tasks().find((task) => task.parentTaskId === leadTask)?.staffId;
    const { staff } = await office.snapshot();
    const helper = staff.find((member) => member.id === helperId)!.name;
    return { floorId, departmentId, grace, helper, leadTask };
  }

  describe('who leaves and who stays', () => {
    it('lets go the person the office hired once their only task closes', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const { taskId: anasTask } = await hiredForATask(floorId, 'Ana', 'software-engineer');
      await idle(anasTask);

      // Act
      await close(anasTask);

      // Assert
      expect({ staff: await names(), left: await leftNotices() }).toEqual({
        staff: [],
        left: [['Ana']],
      });
    });

    it('keeps the person the office hired when another task of theirs is open after their first closes', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const { staffId: bea, taskId: beasFirst } = await hiredForATask(floorId, 'Bea', 'tech-lead');
      await idle(beasFirst);
      await aTaskFor(floorId, bea);

      // Act
      await close(beasFirst);

      // Assert
      expect({ staff: await names(), left: await leftNotices() }).toEqual({
        staff: ['Bea'],
        left: [],
      });
    });

    it('keeps the person the office hired when their task is stopped', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const { taskId: joanasTask } = await hiredForATask(floorId, 'Joana', 'functional-qa');
      await idle(joanasTask);

      // Act
      valueIn(await office.run('tasks.stop', { taskId: joanasTask }), z.unknown());

      // Assert
      expect({
        staff: await names(),
        left: await leftNotices(),
        joanasTask: office.task(joanasTask)?.status,
      }).toEqual({ staff: ['Joana'], left: [], joanasTask: 'stopped' });
    });

    it('keeps a person the user hired by hand after their task closes', async () => {
      // Arrange
      const { floorId, departmentId } = await aFloor();
      const ines = await hire(floorId, departmentId, 'Inês', 'automation-qa');
      const inesTask = await aTaskFor(floorId, ines);

      // Act
      await close(inesTask);

      // Assert
      expect({ staff: await names(), left: await leftNotices() }).toEqual({
        staff: ['Inês'],
        left: [],
      });
    });

    it('keeps the person whose task closed while work of their type is queued, and gives it to them', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const [{ staffId: bea, taskId: beasFirst }, { staffId: rui, taskId: ruisTask }] =
        await Promise.all([
          hiredForATask(floorId, 'Bea', 'tech-lead'),
          hiredForATask(floorId, 'Rui', 'code-reviewer'),
        ]);
      await Promise.all([beasFirst, ruisTask].map(idle));
      const beasSecond = await aTaskFor(floorId, bea);
      // Room for one at work, taken by Bea's long turn: a task for a code reviewer queues behind it.
      await office.run('settings.update', { maxWorking: 1 });
      await office.run('tasks.send', { taskId: beasSecond, text: 'fake: slow' });
      await vi.waitFor(() => expect(office.task(beasSecond)?.status).toBe('working'), WAIT);
      const queued = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'Review the parser',
          target: { kind: 'agentType', agentTypeId: 'code-reviewer' },
          finishOnItsOwn: false,
        }),
        started,
      ).task.id;
      const whileQueued = office.task(queued)?.status;

      // Act
      await close(ruisTask);
      const afterClosing = await names();
      valueIn(await office.run('tasks.stop', { taskId: beasSecond }), z.unknown());
      await vi.waitFor(() => expect(office.task(queued)?.status).toBe('idle'), WAIT);

      // Assert
      expect({
        whileQueued,
        afterClosing,
        queuedTakenBy: office.task(queued)?.staffId,
      }).toEqual({ whileQueued: 'queued', afterClosing: ['Bea', 'Rui'], queuedTakenBy: rui });
    });

    it('keeps a helper while their lead’s task is open, and lets lead and helper go in one notice when it closes', async () => {
      // Arrange
      const { leadTask, helper } = await aLeadWithAHelper();
      const whileOpen = await names();

      // Act
      await close(leadTask);

      // Assert
      expect({ whileOpen, after: await names(), left: await leftNotices() }).toEqual({
        whileOpen: [helper, 'Grace'].sort(),
        after: [],
        left: [['Grace', helper]],
      });
    });

    it('lets a helper go when their lead dismisses them, while the lead stays on their open task', async () => {
      // Arrange
      const { leadTask, helper } = await aLeadWithAHelper();

      // Act
      await office.run('tasks.send', {
        taskId: leadTask,
        text: `fake: call colleagues_dismiss ${JSON.stringify({ name: helper })}`,
      });
      // The dismissal runs in the lead's turn, and a sweep tells of everyone it let go once they have all gone: wait for both.
      await vi.waitFor(
        async () =>
          expect({ staff: await names(), left: await leftNotices() }).toEqual({
            staff: ['Grace'],
            left: [[helper]],
          }),
        WAIT,
      );

      // Assert
      expect(office.task(leadTask)?.status).not.toBe('closed');
    });

    it('lets the idle helper go when their lead is fired', async () => {
      // Arrange
      const { grace, helper, leadTask } = await aLeadWithAHelper();

      // Act
      valueIn(await office.run('staff.fire', { staffId: grace }), z.unknown());

      // Assert
      expect({
        staff: await names(),
        leadTask: office.task(leadTask)?.status,
        left: await leftNotices(),
      }).toEqual({ staff: [], leadTask: 'closed', left: [[helper]] });
    });

    it('lets the person of a finished playbook step go when the task is handed to the next type, and the task goes on', async () => {
      // Arrange: a playbook of two steps, a software engineer's and then a code reviewer's.
      const { floorId } = await aFloor();
      valueIn(
        await office.run('playbooks.add', {
          text: [
            '---',
            'name: build-then-review',
            'title: Build then review',
            'description: An engineer builds it, then a reviewer reads it.',
            'floors: any',
            'send-back: 0',
            '---',
            '',
            '## Build',
            'Who: software-engineer',
            '',
            'Build it.',
            '',
            '## Review',
            'Who: code-reviewer',
            '',
            'Review it.',
            '',
          ].join('\n'),
        }),
        z.unknown(),
      );

      // Act
      const { staffId: ana, taskId } = await hiredForATask(floorId, 'Ana', 'software-engineer', {
        prompt: 'Build the parser',
        playbookId: 'build-then-review',
      });
      const task = { id: taskId };
      // The hand-over starts the reviewer's turn, then sweeps: wait for the turn to end and the sweep to tell.
      await vi.waitFor(async () => {
        expect(office.task(task.id)?.agentTypeId).toBe('code-reviewer');
        expect(office.task(task.id)?.status).toBe('idle');
        expect(await leftNotices()).toEqual([['Ana']]);
      }, WAIT);

      // Assert
      const { staff } = await office.snapshot();
      const holder = staff.find((member) => member.id === office.task(task.id)?.staffId);
      expect({
        anaStays: staff.some((member) => member.id === ana),
        holder: holder?.agentTypeId,
        status: office.task(task.id)?.status,
        left: await leftNotices(),
      }).toEqual({ anaStays: false, holder: 'code-reviewer', status: 'idle', left: [['Ana']] });
      await office.run('tasks.stop', { taskId: task.id });
    });
  });

  describe('notices', () => {
    it('folds people leaving within a minute of the first notice into it, and starts a new one after that minute even when the last fold was recent', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const people = ['Ana', 'Rui', 'Eva'];
      const tasks: string[] = [];
      for (const [index, name] of people.entries()) {
        const { taskId } = await hiredForATask(
          floorId,
          name,
          ['software-engineer', 'code-reviewer', 'tech-lead'][index]!,
        );
        await idle(taskId);
        tasks.push(taskId);
      }
      const now = vi.spyOn(office.get(Clock), 'now');

      // Act: at 0 s, 30 s and 65 s from the first.
      now.mockReturnValue(new Date(T0).toISOString());
      await close(tasks[0]!);
      now.mockReturnValue(new Date(T0 + 30 * SECOND_MS).toISOString());
      await close(tasks[1]!);
      const folded = await leftNotices();
      now.mockReturnValue(new Date(T0 + 65 * SECOND_MS).toISOString());
      await close(tasks[2]!);

      // Assert
      expect({ folded, after: await leftNotices() }).toEqual({
        folded: [['Ana', 'Rui']],
        after: [['Eva'], ['Ana', 'Rui']],
      });
    });

    it('takes names into a notice up to fifty, then starts a new one', async () => {
      // Arrange: 49 people an earlier office hired for tasks, with none left, and Ana and Rui at work.
      const { floorId } = await aFloor();
      const { staffId: ana, taskId: anasTask } = await hiredForATask(
        floorId,
        'Ana',
        'software-engineer',
      );
      const { taskId: ruisTask } = await hiredForATask(floorId, 'Rui', 'code-reviewer');
      for (const task of [anasTask, ruisTask]) await idle(task);
      await office.stop();
      const staffFile = join(office.dataDir, 'floors', floorId, 'staff.json');
      const stored = records.parse(JSON.parse(await readFile(staffFile, 'utf8')));
      const template = stored.find((member) => member.id === ana);
      const seeded = Array.from({ length: 49 }, (_, index) => ({
        ...template,
        id: `staff-seeded-${index + 1}`,
        name: `Seeded ${index + 1}`,
        autoHired: true,
      }));
      await writeFile(staffFile, JSON.stringify([...stored, ...seeded], null, 2));
      await office.start();
      const atStart = (await leftNotices()).map((notice) => notice.length);

      // Act
      await close(anasTask);
      const atFifty = (await leftNotices()).map((notice) => notice.length);
      await close(ruisTask);

      // Assert
      const after = await leftNotices();
      expect({
        atStart,
        atFifty,
        after: after.map((notice) => notice.length),
        newest: after[0],
      }).toEqual({
        atStart: [49],
        atFifty: [50],
        after: [1, 50],
        newest: ['Rui'],
      });
    });
  });

  describe('departments', () => {
    it('keeps a department on the floor after its last person leaves, and the next hire of the type joins it again', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const { staffId: ana, taskId: anasTask } = await hiredForATask(
        floorId,
        'Ana',
        'software-engineer',
      );
      await idle(anasTask);
      const departmentId = (await office.snapshot()).staff.find((m) => m.id === ana)!.departmentId;

      // Act
      await close(anasTask);
      const emptied = await office.snapshot();
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'Build the parser',
          target: { kind: 'agentType', agentTypeId: 'software-engineer' },
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(() => expect(office.task(task.id)?.status).toBe('idle'), WAIT);

      // Assert
      const after = await office.snapshot();
      const departmentsOf = (snapshot: typeof after) =>
        snapshot.floors.find((floor) => floor.id === floorId)?.departments.map((d) => d.id);
      expect({
        emptied: { staff: emptied.staff.length, departments: departmentsOf(emptied) },
        rehired: after.staff.map((member) => ({
          type: member.agentTypeId,
          departmentId: member.departmentId,
        })),
        departments: departmentsOf(after),
      }).toEqual({
        emptied: { staff: 0, departments: [departmentId] },
        rehired: [{ type: 'software-engineer', departmentId }],
        departments: [departmentId],
      });
      await office.run('tasks.stop', { taskId: task.id });
    });
  });

  describe('old clients', () => {
    it('accepts an earlier console’s lounge firing and release setting, and changes nothing', async () => {
      // Arrange: Ana works on a task; an earlier console still sends what its lounge and release setting sent.
      const { floorId, departmentId } = await aFloor();
      const ana = await hire(floorId, departmentId, 'Ana', 'software-engineer');
      const anasTask = await aTaskFor(floorId, ana);
      const floorFile = join(office.dataDir, 'floors', floorId, 'floor.json');
      await office.flushEvents();
      const before = await office.snapshot();

      // Act
      const lounge = await office.run('staff.fireLounge', { floorId, staffIds: [ana] });
      const release = await office.run('floors.setStaffing', {
        floorId,
        release: true,
        releaseAfterHours: 1,
      });

      // Assert
      await office.flushEvents();
      const after = await office.snapshot();
      const floorOf = (snapshot: typeof after) =>
        snapshot.floors.find((floor) => floor.id === floorId);
      expect({
        lounge,
        release: release.ok,
        staff: after.staff.map((member) => member.id),
        task: office.task(anasTask)?.status,
        notices: after.notices.length,
        autoHire: floorOf(after)?.staffing?.autoHire,
        stored: z
          .object({ staffing: z.record(z.string(), z.unknown()).optional() })
          .parse(JSON.parse(await readFile(floorFile, 'utf8'))).staffing,
      }).toEqual({
        lounge: { ok: true, value: { fired: [], kept: [ana] } },
        release: true,
        staff: [ana],
        task: 'idle',
        notices: before.notices.length,
        autoHire: floorOf(before)?.staffing?.autoHire,
        // The setting is ignored: the floor stores no release and keeps following the office's auto-hire.
        stored: {},
      });
    });
  });
});
