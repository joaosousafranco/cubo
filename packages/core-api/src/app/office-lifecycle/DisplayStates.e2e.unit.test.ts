import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import { type DisplayState, TaskStates } from '@cubo/contract/kernel/TaskStates';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

const WAIT = { timeout: 20_000, interval: 100 };

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

/**
 * D7, one state vocabulary: every path the server takes a task down ends in the state the console shows, read the way
 * the console reads it (`displayStateOf` over the snapshot it fetches), with the server on the fake ACP agent.
 */
describe('Display states (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;
  const states = new TaskStates();

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A git floor on the fake agent: Ada works in yolo, Bea asks before she runs anything. */
  async function gitFloor() {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    await git(office.project, 'add', '.');
    await git(office.project, 'commit', '-q', '-m', 'First');
    await office.start({ listen: true });
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const type = async (title: string, defaultRunMode: string) =>
      valueIn(
        await office.run('agentTypes.create', { title, harnessId: harness.id, defaultRunMode }),
        created,
      ).id;
    const echo = await type('Echo', 'yolo');
    const careful = await type('Careful', 'manual');
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const hire = async (agentTypeId: string, name: string) =>
      valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: departments[0].id,
          agentTypeId,
          name,
        }),
        created,
      ).id;
    return {
      floorId: floor.id,
      departmentId: departments[0].id,
      harnessId: harness.id,
      ada: await hire(echo, 'Ada'),
      bea: await hire(careful, 'Bea'),
    };
  }

  async function start(floorId: string, staffId: string, prompt: string): Promise<string> {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      started,
    );
    return task.id;
  }

  /** What the console shows for a task now, read from the snapshot it fetches. */
  async function shown(taskId: string): Promise<DisplayState | undefined> {
    const snapshot = await office.snapshot();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    return task && states.displayStateOf(task, snapshot);
  }

  async function until(taskId: string, expected: DisplayState): Promise<void> {
    await vi.waitFor(async () => expect(await shown(taskId)).toEqual(expected), WAIT);
  }

  /** Every state the console showed a task, from the task updates the office sent, without repeats. */
  function timeline(events: readonly ServerEvent[], taskId: string): string[] {
    const known = new Map<string, TaskView>();
    const seen: string[] = [];
    for (const event of events) {
      if (event.type === 'snapshot')
        for (const task of event.snapshot.tasks) known.set(task.id, task);
      else if (event.type === 'tasks') for (const task of event.tasks) known.set(task.id, task);
      else continue;
      const task = known.get(taskId);
      if (!task) continue;
      const display = states.displayStateOf(task, { tasks: [...known.values()] });
      const label = [states.labelOf(display), 'on' in display ? display.on : undefined]
        .filter(Boolean)
        .join(':');
      if (seen.at(-1) !== label) seen.push(label);
    }
    return seen;
  }

  /** The floor's whiteboard counts as the console counts them: tasks shown working, failed and needing you. */
  function counts(snapshot: OfficeSnapshot) {
    const open = snapshot.tasks.filter((task) => task.status !== 'closed');
    const of = (state: string) =>
      open.filter((task) => states.displayStateOf(task, snapshot).state === state).length;
    return { working: of('working'), failed: of('failed'), needsYou: of('needsYou') };
  }

  describe('happy path', () => {
    it('shows a task only as queued, working or finishing on its way to ready for review, as the console hears it', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const events = office.events();

      // Act
      const taskId = await start(floorId, ada, 'hello there');
      await until(taskId, { state: 'readyForReview' });
      await office.flushEvents();

      // Assert
      const seen = timeline(events, taskId);
      expect(seen.at(-1)).toBe('readyForReview');
      expect(seen.filter((label) => !/^(queued|working|readyForReview)/.test(label))).toEqual([]);
    }, 40_000);

    it('shows a task starting as queued, then working while it streams', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();

      // Act
      const taskId = await start(floorId, ada, 'fake: slow');
      const first = await shown(taskId);
      await until(taskId, { state: 'working' });

      // Assert
      expect({ status: office.task(taskId)?.status, first }).toEqual({
        status: 'working',
        first: { state: 'queued', starting: true },
      });
      await office.run('tasks.stop', { taskId });
    }, 40_000);

    it('shows a task waiting for room as queued while another streams as working', async () => {
      // Arrange: room for one person at a time.
      const { floorId, ada, bea } = await gitFloor();
      await office.run('settings.update', { maxWorking: 1 });
      const busy = await start(floorId, ada, 'fake: slow');
      await until(busy, { state: 'working' });

      // Act
      const next = await start(floorId, bea, 'hello there');

      // Assert
      expect({
        status: office.task(next)?.status,
        busy: await shown(busy),
        next: await shown(next),
      }).toEqual({ status: 'queued', busy: { state: 'working' }, next: { state: 'queued' } });
      await office.run('tasks.stop', { taskId: busy });
    }, 40_000);

    it('shows a task that asks a permission as needs you, with what to approve', async () => {
      // Arrange
      const { floorId, bea } = await gitFloor();

      // Act
      const taskId = await start(floorId, bea, 'fake: permission');

      // Assert
      await vi.waitFor(async () => {
        const display = await shown(taskId);
        expect(display).toMatchObject({ state: 'needsYou', need: 'approve' });
        expect(display && 'title' in display && display.title.length).toBeGreaterThan(0);
      }, WAIT);
    }, 40_000);

    it('shows a task that asks a form question as needs you · a question', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();

      // Act
      const taskId = await start(floorId, ada, 'fake: elicit one');

      // Assert
      await until(taskId, { state: 'needsYou', need: 'question' });
    }, 40_000);

    it('shows a failed turn as failed, never counted as working on the whiteboard', async () => {
      // Arrange
      const { floorId, ada, bea } = await gitFloor();
      const streaming = await start(floorId, bea, 'fake: slow');
      await until(streaming, { state: 'working' });

      // Act
      const taskId = await start(floorId, ada, 'fake: fail');
      await until(taskId, { state: 'failed' });

      // Assert
      expect(counts(await office.snapshot())).toEqual({ working: 1, failed: 1, needsYou: 0 });
      await office.run('tasks.stop', { taskId: streaming });
    }, 40_000);

    it('shows a stopped task as stopped', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'fake: slow');
      await until(taskId, { state: 'working' });

      // Act
      await office.run('tasks.stop', { taskId });

      // Assert
      await until(taskId, { state: 'stopped' });
    }, 40_000);

    it('shows a lead whose part went to a colleague as working with colleagues, the colleague named on the part', async () => {
      // Arrange: the colleague's harness streams its reply slowly, so the part is still working when the console looks.
      const { floorId, departmentId } = await gitFloor();
      const slow = valueIn(
        await office.run(
          'harnesses.create',
          fakeHarness('Slow', { FAKE_ACP_STREAM: '100,0,0', FAKE_ACP_STREAM_MS: '100' }),
        ),
        created,
      );
      const slowType = valueIn(
        await office.run('agentTypes.create', {
          title: 'Tester',
          harnessId: slow.id,
          defaultRunMode: 'yolo',
        }),
        created,
      );
      const hire = async (agentTypeId: string, name: string) =>
        valueIn(
          await office.run('staff.hire', { floorId, departmentId, agentTypeId, name }),
          created,
        ).id;
      const lead = await hire('product-owner', 'Grace');
      const colleague = await hire(slowType.id, 'Hedy');
      const brief = JSON.stringify({ agentType: slowType.id, brief: 'Cover the cart', to: 'Hedy' });

      // Act
      const leadTask = await start(floorId, lead, `fake: call colleagues_delegate ${brief}`);
      await until(leadTask, { state: 'working', on: 'colleagues' });
      await vi.waitFor(
        () =>
          expect(office.tasks().find((task) => task.parentTaskId === leadTask)?.status).toBe(
            'working',
          ),
        WAIT,
      );

      // Assert
      const snapshot = await office.snapshot();
      const part = snapshot.tasks.find((task) => task.parentTaskId === leadTask);
      expect(await shown(leadTask)).toEqual({ state: 'working', on: 'colleagues' });
      expect({
        part: part && states.displayStateOf(part, snapshot),
        with: snapshot.staff.find((person) => person.id === part?.staffId)?.name,
      }).toEqual({ part: { state: 'working' }, with: 'Hedy' });
      expect(part?.staffId).toBe(colleague);
      // The console's own reading of this snapshot is in console's RecordedDisplayStates.test.ts.
      await office.run('tasks.stop', { taskId: leadTask });
    }, 40_000);

    it('ranks a person’s task that needs you above their packet, and counts a failed task apart from the working ones', async () => {
      // Arrange: Ada has a packet in Review and an interrupted turn; Bea's turn failed; Cy streams. The console's own
      // reading of this snapshot is in console's RecordedDisplayStates.test.ts (test/recordedSnapshots.ts).
      const { floorId, departmentId, ada, bea } = await gitFloor();
      const cy = valueIn(
        await office.run('staff.hire', {
          floorId,
          departmentId,
          agentTypeId: (await office.snapshot()).staff.find((p) => p.id === ada)?.agentTypeId ?? '',
          name: 'Cy',
        }),
        created,
      ).id;
      const packetTask = await start(floorId, ada, 'hello there');
      await until(packetTask, { state: 'readyForReview' });
      const interrupted = await start(floorId, ada, 'fake: slow');
      await until(interrupted, { state: 'working' });
      await office.run('tasks.interrupt', { taskId: interrupted });
      const failed = await start(floorId, bea, 'fake: fail');
      const streaming = await start(floorId, cy, 'fake: slow');

      // Act
      await until(interrupted, { state: 'needsYou', need: 'message' });
      await until(failed, { state: 'failed' });
      await until(streaming, { state: 'working' });
      const snapshot = await office.snapshot();

      // Assert
      expect({
        packet: await shown(packetTask),
        counts: counts(snapshot),
      }).toEqual({
        packet: { state: 'readyForReview' },
        counts: { working: 1, failed: 1, needsYou: 1 },
      });
      await office.run('tasks.stop', { taskId: streaming });
    }, 40_000);
  });

  describe('a turn the user interrupted, or rewound', () => {
    it('shows an interrupt with no message as needs you · a message, which rings the bell, and working again after the next message', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'fake: slow');
      await until(taskId, { state: 'working' });

      // Act 1
      await office.run('tasks.interrupt', { taskId });

      // Assert 1
      await until(taskId, { state: 'needsYou', need: 'message' });
      const interrupted = await office.snapshot();
      expect(counts(interrupted).needsYou).toBe(1);

      // Act 2
      const events = office.events();
      await office.run('tasks.send', { taskId, text: 'fake: slow' });
      await until(taskId, { state: 'working' });
      await office.flushEvents();

      // Assert 2
      expect(timeline(events, taskId)).toContain('working');
      expect(office.task(taskId)?.turnInterrupted).toBeUndefined();
      await office.run('tasks.stop', { taskId });
    }, 40_000);

    it('shows a rewound task as needs you · a message', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'first turn');
      await until(taskId, { state: 'readyForReview' });
      await office.run('tasks.send', { taskId, text: 'second turn' });
      await vi.waitFor(() => expect(office.task(taskId)?.checkpoints?.length).toBe(2), WAIT);
      await until(taskId, { state: 'readyForReview' });
      const entryId = office.task(taskId)?.checkpoints?.at(-1)?.entryId ?? 'none';

      // Act
      const rewound = await office.run('tasks.rewind', { taskId, entryId });

      // Assert
      expect(rewound.ok).toBe(true);
      await until(taskId, { state: 'needsYou', need: 'message' });
    }, 40_000);
  });

  describe('a restart between a turn ending and its packet', () => {
    it('makes the packet on recover, and shows the task ready for review', async () => {
      // Arrange: a turn ended; stop the office and take the packet off its record, as a shutdown before the packet leaves it.
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'hello there');
      await until(taskId, { state: 'readyForReview' });
      await office.stop();
      const files = (await office.filesHolding(taskId)).filter((file) => file.endsWith('.json'));
      let unpacked = 0;
      for (const file of files) {
        const path = join(office.dataDir, file);
        const stored: unknown = JSON.parse(await readFile(path, 'utf8'));
        const changed = withoutPacket(stored, taskId);
        if (changed.removed === 0) continue;
        unpacked += changed.removed;
        await writeFile(path, JSON.stringify(changed.value));
      }
      expect(unpacked).toBeGreaterThan(0);

      // Act
      await office.start({ listen: true });

      // Assert
      await until(taskId, { state: 'readyForReview' });
      expect(office.task(taskId)?.review).toBeDefined();
    }, 60_000);
  });

  describe('closed work names its ending', () => {
    async function packet(floorId: string, staffId: string, prompt: string) {
      const taskId = await start(floorId, staffId, prompt);
      await until(taskId, { state: 'readyForReview' });
      return taskId;
    }

    it('shows a packet merged from Review as delivered', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await packet(floorId, ada, 'fake: write-file notes.txt and commit');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect(shipped.ok).toBe(true);
      await until(taskId, { state: 'closed', ending: 'delivered' });
    }, 40_000);

    it('shows a packet kept as a branch as kept', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await packet(floorId, ada, 'fake: write-file notes.txt and commit');

      // Act
      const kept = await office.run('tasks.keep', { taskId });

      // Assert
      expect(kept.ok).toBe(true);
      await until(taskId, { state: 'closed', ending: 'kept' });
    }, 40_000);

    it('shows a dropped packet as dropped', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await packet(floorId, ada, 'fake: write-file notes.txt and commit');

      // Act
      const dropped = await office.run('tasks.drop', { taskId });

      // Assert
      expect(dropped.ok).toBe(true);
      await until(taskId, { state: 'closed', ending: 'dropped' });
    }, 40_000);

    it('shows a failed task closed by hand as closed, with no ending', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'fake: fail');
      await until(taskId, { state: 'failed' });

      // Act
      const closed = await office.run('tasks.close', { taskId });

      // Assert
      expect(closed.ok).toBe(true);
      await until(taskId, { state: 'closed' });
    }, 40_000);

    it('shows the task a fired person left as closed, with no ending', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'fake: slow');
      await until(taskId, { state: 'working' });

      // Act
      const fired = await office.run('staff.fire', { staffId: ada });

      // Assert
      expect(fired.ok).toBe(true);
      await until(taskId, { state: 'closed' });
    }, 40_000);

    it('shows a helper’s failed part, closed by its lead, as closed and never delivered', async () => {
      // Arrange: the helper's harness fails every session it opens, so the part fails.
      const { floorId, departmentId } = await gitFloor();
      const broken = valueIn(
        await office.run('harnesses.create', fakeHarness('Broken', { FAKE_ACP_NEW_FAILS: '1' })),
        created,
      );
      const brokenType = valueIn(
        await office.run('agentTypes.create', {
          title: 'Helper',
          harnessId: broken.id,
          defaultRunMode: 'yolo',
        }),
        created,
      );
      const hire = async (agentTypeId: string, name: string) =>
        valueIn(
          await office.run('staff.hire', { floorId, departmentId, agentTypeId, name }),
          created,
        ).id;
      const lead = await hire('product-owner', 'Grace');
      await hire(brokenType.id, 'Hedy');
      const brief = JSON.stringify({
        agentType: brokenType.id,
        brief: 'Cover the cart',
        to: 'Hedy',
      });
      const leadTask = await start(floorId, lead, `fake: call colleagues_delegate ${brief}`);
      let partId = '';
      await vi.waitFor(async () => {
        const snapshot = await office.snapshot();
        const part = snapshot.tasks.find((task) => task.parentTaskId === leadTask);
        const said = (await office.transcript(leadTask)).flatMap((entry) =>
          entry.kind === 'agent' && 'text' in entry ? [entry.text] : [],
        );
        expect(part && states.displayStateOf(part, snapshot), said.join(' | ')).toEqual({
          state: 'failed',
        });
        partId = part?.id ?? '';
      }, WAIT);
      // The failed part is still open, so the lead shows working with colleagues until it closes.
      await vi.waitFor(() => expect(office.task(leadTask)?.status).toBe('idle'), WAIT);
      await until(leadTask, { state: 'working', on: 'colleagues' });

      // Act: the lead lets the helper go.
      await office.run('tasks.send', {
        taskId: leadTask,
        text: 'fake: call colleagues_dismiss {"name":"Hedy"}',
      });

      // Assert
      await until(partId, { state: 'closed' });
      expect(office.task(partId)?.outcome).toBeUndefined();
    }, 60_000);
  });

  describe('a pull request the office follows', () => {
    it('shows working until the branch merges, then delivered', async () => {
      // Arrange
      const { floorId, ada } = await gitFloor();
      const taskId = await start(floorId, ada, 'fake: write-file notes.txt and commit');
      await until(taskId, { state: 'readyForReview' });

      // Act 1: the user asks for a pull request; the agent's turn on it ends.
      const shipped = await office.run('tasks.ship', { taskId, way: 'pullRequest' });
      await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), WAIT);
      await until(taskId, { state: 'working', on: 'merge' });
      await office.run('reviews.follow', {});
      const beforeMerge = await shown(taskId);

      // Act 2: the branch reaches main.
      const branch = office.task(taskId)?.worktree?.branch ?? 'none';
      await git(office.project, 'merge', '--no-ff', '--no-edit', branch);
      await office.run('reviews.follow', {});

      // Assert
      expect(shipped.ok).toBe(true);
      expect(beforeMerge).toEqual({ state: 'working', on: 'merge' });
      await until(taskId, { state: 'closed', ending: 'delivered' });
    }, 40_000);
  });
});

/** A stored value with the review packet taken off the task with this id, wherever the task sits in it. */
function withoutPacket(value: unknown, taskId: string): { value: unknown; removed: number } {
  if (Array.isArray(value)) {
    let removed = 0;
    const items = value.map((item) => {
      const changed = withoutPacket(item, taskId);
      removed += changed.removed;
      return changed.value;
    });
    return { value: items, removed };
  }
  if (typeof value !== 'object' || value === null) return { value, removed: 0 };
  const entries = Object.entries(value);
  if (entries.some(([key, field]) => key === 'id' && field === taskId) && 'review' in value) {
    return {
      value: Object.fromEntries(entries.filter(([key]) => key !== 'review')),
      removed: 1,
    };
  }
  let removed = 0;
  const fields = entries.map(([key, field]) => {
    const changed = withoutPacket(field, taskId);
    removed += changed.removed;
    return [key, changed.value];
  });
  return { value: Object.fromEntries(fields), removed };
}
