import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Notice } from '@cubo/contract/contract/Notices';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const records = z.array(z.record(z.string(), z.unknown()));
const WAIT = { timeout: 20_000, interval: 50 };
const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

/**
 * A notice of a kind this build does not know, as a later build might have written to notices.json: this build skips it
 * on load and keeps the rest. No earlier build runs here.
 */
const FROM_A_LATER_BUILD = {
  kind: 'fromALaterBuild',
  id: 'notice-later',
  at: '2026-12-01T10:00:00.000Z',
  read: false,
};

describe('People leave when nothing holds them (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A floor on the fake agent, with an Engineering department. */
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

  /** Someone the user hires by hand: they stay until fired. */
  async function hire(floorId: string, departmentId: string, name: string, agentTypeId: string) {
    return valueIn(
      await office.run('staff.hire', { floorId, departmentId, agentTypeId, name }),
      created,
    ).id;
  }

  /** A task given to the person, which runs one turn and waits idle. */
  async function aTaskFor(floorId: string, staffId: string) {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt: 'Look at the README',
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(() => expect(office.task(task.id)?.status).toBe('idle'), WAIT);
    return task.id;
  }

  async function names(): Promise<string[]> {
    const { staff } = await office.snapshot();
    return staff.map((member) => member.name).sort();
  }

  async function leftNotices(): Promise<readonly (readonly string[])[]> {
    const { notices } = await office.snapshot();
    return notices.flatMap((notice) => (notice.kind === 'left' ? [notice.names] : []));
  }

  /** Rewrites a JSON file of the office's data folder, as an earlier build left it. */
  async function rewrite(path: string, change: (content: unknown) => unknown): Promise<void> {
    const file = join(office.dataDir, path);
    await writeFile(
      file,
      JSON.stringify(change(JSON.parse(await readFile(file, 'utf8'))), null, 2),
    );
  }

  async function read(path: string): Promise<unknown> {
    return JSON.parse(await readFile(join(office.dataDir, path), 'utf8'));
  }

  describe('happy path', () => {
    it('lets a person the office hired go as soon as their task closes, with no time left to wait', async () => {
      // Arrange
      const { floorId } = await aFloor();
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'Look at the README',
          target: { kind: 'agentType', agentTypeId: 'software-engineer' },
          hireName: 'Ana',
          finishOnItsOwn: false,
        }),
        started,
      );
      const taskId = task.id;
      await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), WAIT);
      const ana = office.task(taskId)?.staffId;

      // Act
      const closed = await office.run('tasks.close', { taskId });
      await office.flushEvents();

      // Assert
      const { staff } = await office.snapshot();
      expect({
        closed: closed.ok,
        ana: staff.some((member) => member.id === ana),
        countdown: staff.some((member) => 'releaseAt' in member),
        left: await leftNotices(),
      }).toEqual({ closed: true, ana: false, countdown: false, left: [['Ana']] });
    }, 60_000);

    it('still fires a person at work at once, and still takes an earlier console’s lounge firing without firing anyone', async () => {
      // Arrange
      const { floorId, departmentId } = await aFloor();
      const ana = await hire(floorId, departmentId, 'Ana', 'software-engineer');
      const rui = await hire(floorId, departmentId, 'Rui', 'code-reviewer');
      const taskId = await aTaskFor(floorId, ana);

      // Act
      const lounge = await office.run('staff.fireLounge', { floorId, staffIds: [rui] });
      const staffing = await office.run('floors.setStaffing', { floorId, release: false });
      const fired = await office.run('staff.fire', { staffId: ana });

      // Assert
      expect({
        lounge,
        staffing: staffing.ok,
        fired: fired.ok,
        task: office.task(taskId)?.status,
        staff: await names(),
      }).toEqual({
        lounge: { ok: true, value: { fired: [], kept: [rui] } },
        staffing: true,
        fired: true,
        task: 'closed',
        staff: expect.arrayContaining(['Rui']),
      });
      expect(await names()).not.toContain('Ana');
    }, 60_000);

    it('on the first start, lets go at once the people an earlier office hired for tasks and kept waiting in the lounge, in one notice, and keeps those hired by hand', async () => {
      // Arrange: an office of an earlier build, its lounge counting down.
      const { floorId, departmentId } = await aFloor();
      const ana = await hire(floorId, departmentId, 'Ana', 'software-engineer');
      const rui = await hire(floorId, departmentId, 'Rui', 'code-reviewer');
      await hire(floorId, departmentId, 'Inês', 'functional-qa');
      const joana = await hire(floorId, departmentId, 'Joana', 'tech-lead');
      const tasks = {
        [await aTaskFor(floorId, ana)]: 'closed',
        [await aTaskFor(floorId, rui)]: 'closed',
        [await aTaskFor(floorId, joana)]: 'stopped',
      };
      const before = await names();
      await office.stop();
      const closedAt = new Date(Date.now() - THREE_HOURS_MS).toISOString();
      await rewrite(join('floors', floorId, 'tasks.json'), (content) =>
        records.parse(content).map((task) => {
          const status = tasks[String(task.id)];
          if (status === 'closed') return { ...task, status, closedAt, updatedAt: closedAt };
          return status ? { ...task, status } : task;
        }),
      );
      await rewrite(join('floors', floorId, 'staff.json'), (content) =>
        records
          .parse(content)
          .map((member) => (member.id === ana ? { ...member, autoHired: true } : member)),
      );
      await rewrite(join('floors', floorId, 'floor.json'), (content) => ({
        ...z.record(z.string(), z.unknown()).parse(content),
        staffing: { release: true, releaseAfterHours: 48 },
      }));
      await rewrite(join('global', 'notices.json'), (content) => [
        FROM_A_LATER_BUILD,
        ...records.parse(content),
      ]);

      // Act
      await office.start();
      const afterFirst = { staff: await names(), left: await leftNotices() };
      await office.stop();
      await office.start();
      const afterSecond = { staff: await names(), left: await leftNotices() };

      // Assert
      const { notices } = await office.snapshot();
      const stored = z
        .object({ staffing: z.unknown() })
        .parse(await read(join('floors', floorId, 'floor.json')));
      expect(before).toEqual(['Ana', 'Inês', 'Joana', 'Rui']);
      expect({ afterFirst, afterSecond }).toEqual({
        // Rui was hired by hand: he stays, though his task closed.
        afterFirst: { staff: ['Inês', 'Joana', 'Rui'], left: [['Ana']] },
        afterSecond: { staff: ['Inês', 'Joana', 'Rui'], left: [['Ana']] },
      });
      // This build, reading data a later build wrote, skips the notice kind it does not know and keeps the rest; it also
      // leaves the floor's retired release setting in floor.json as it was, so an earlier build would still find it. No
      // earlier build is run: it is the data a downgrade would read that is checked.
      expect({
        skipped: notices.some((notice: Notice) => notice.id === FROM_A_LATER_BUILD.id),
        hired: notices.filter((notice) => notice.kind === 'hired').length,
        staffing: stored.staffing,
      }).toEqual({ skipped: false, hired: 4, staffing: { release: true, releaseAfterHours: 48 } });
    }, 90_000);
  });
});
