import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { RecordingScrub } from '../../../test/RecordingScrub';
import { GitCommand } from '../../adapters/git-command/GitCommand';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

const WAIT = { timeout: 4_500, interval: 10 };

/** A command as the console's Needs-you rail sends it (DecideList), and what the office answered. */
type Step = {
  readonly command: { readonly name: string; readonly input: object };
  readonly after: Recorded;
};

type Recorded = Pick<OfficeSnapshot, 'tasks' | 'staff' | 'floors' | 'rules'>;

/** What these runs recorded, for the console's RecordedNeedsYouRail test (written with CUBO_RECORD_RAIL=<file>). */
const recordings: Record<string, { before: Recorded; steps: Step[] }> = {};

/** The events of a busy terminal, for the console's render budget. */
let terminalStream: { before: Recorded; events: ServerEvent[] } | undefined;

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

function recorded(snapshot: OfficeSnapshot): Recorded {
  return {
    tasks: snapshot.tasks,
    staff: snapshot.staff,
    floors: snapshot.floors,
    rules: snapshot.rules,
  };
}

/**
 * D3, the floor's Needs-you rail, end to end on the fake ACP agent: every case that needs the user reaches the floor as the
 * rail reads it, each card's command (sent exactly as the rail's DecideList sends it) clears it at the office, the
 * Ready-for-review packets follow when nothing waits, and an open sub-task is a hand-over between two desks. The console's
 * own reading of the snapshots recorded here is in console's RecordedNeedsYouRail.test.tsx.
 */
describe('The Needs-you rail (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;
  const states = new TaskStates();

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  afterAll(async () => {
    const file = process.env.CUBO_RECORD_RAIL;
    if (file) await writeFile(file, new RecordingScrub().json({ ...recordings, terminalStream }));
  });

  /** A git floor on the fake agent with four careful people (they ask before they run anything) and one in yolo. */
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
    // Past the floor's first interview, as the user leaves it to set the team up by hand: the floor shows its office.
    await office.run('floors.skipInterview', { floorId: floor.id });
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
      ada: await hire(echo, 'Ada'),
      bea: await hire(careful, 'Bea'),
      cy: await hire(careful, 'Cy'),
      dee: await hire(careful, 'Dee'),
      eve: await hire(careful, 'Eve'),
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

  async function taskIn(taskId: string): Promise<{ task: TaskView; snapshot: OfficeSnapshot }> {
    const snapshot = await office.snapshot();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task) throw new Error(`No task ${taskId}`);
    return { task, snapshot };
  }

  async function until(taskId: string, check: (task: TaskView, snapshot: OfficeSnapshot) => void) {
    await vi.waitFor(async () => {
      const { task, snapshot } = await taskIn(taskId);
      check(task, snapshot);
    }, WAIT);
  }

  const shown = (task: TaskView, snapshot: OfficeSnapshot) => states.displayStateOf(task, snapshot);

  /**
   * What waits on the user on a floor, read from the snapshot the way the console reads it: open tasks that need you (the
   * rail's heading, the floor list and the wall's counter), and failed ones (a rail card and the bell, not a need-you count).
   */
  function waiting(snapshot: OfficeSnapshot, floorId: string) {
    const open = snapshot.tasks.filter(
      (task) => task.floorId === floorId && task.status !== 'closed',
    );
    const of = (state: string) =>
      open.filter((task) => states.displayStateOf(task, snapshot).state === state);
    return { needsYou: of('needsYou').length, failed: of('failed').length };
  }

  /** Sends a command as the rail sends it, and checks the office took it. */
  async function act(name: string, input: object): Promise<void> {
    const result = await office.run(name, input);
    expect(result, `${name} ${JSON.stringify(result)}`).toMatchObject({ ok: true });
  }

  describe('happy path', () => {
    it('brings a permission, a question, an interrupted turn and a failure to the floor, each a need of the floor in the order asked', async () => {
      // Arrange
      const { floorId, ada, bea, cy, dee } = await gitFloor();

      // Act: one after another, so each waits longer than the next.
      const permission = await start(floorId, bea, 'fake: permission');
      await until(permission, (task, snapshot) =>
        expect(shown(task, snapshot)).toMatchObject({ state: 'needsYou', need: 'approve' }),
      );
      const question = await start(floorId, ada, 'fake: elicit one');
      await until(question, (task, snapshot) =>
        expect(shown(task, snapshot)).toMatchObject({ state: 'needsYou', need: 'question' }),
      );
      const interrupted = await start(floorId, cy, 'fake: slow');
      await until(interrupted, (task) => expect(task.status).toBe('working'));
      await act('tasks.interrupt', { taskId: interrupted });
      await until(interrupted, (task, snapshot) =>
        expect(shown(task, snapshot)).toMatchObject({ state: 'needsYou', need: 'message' }),
      );
      const failed = await start(floorId, dee, 'fake: fail');
      await until(failed, (task, snapshot) =>
        expect(shown(task, snapshot)).toEqual({ state: 'failed' }),
      );
      const snapshot = await office.snapshot();

      // Assert
      const since = (id: string) => {
        const task = snapshot.tasks.find((each) => each.id === id);
        return task?.pendingPermission?.requestedAt ?? task?.updatedAt ?? '';
      };
      expect({
        waiting: waiting(snapshot, floorId),
        oldestFirst: [since(permission), since(question), since(interrupted), since(failed)].every(
          (at, index, all) => index === 0 || all[index - 1]! <= at,
        ),
        permissionIsNotAQuestion: snapshot.tasks.find((t) => t.id === permission)?.pendingPermission
          ?.question,
      }).toEqual({
        waiting: { needsYou: 3, failed: 1 },
        oldestFirst: true,
        permissionIsNotAQuestion: undefined,
      });
      recordings.fourKinds = { before: recorded(snapshot), steps: [] };

      // Act + Assert: each card's action, as the rail sends it, clears its card at the office.
      const { task: asking } = await taskIn(permission);
      const allowOnce = asking.pendingPermission?.options.find((o) => o.kind === 'allow_once');
      await act('tasks.answer', {
        taskId: permission,
        cardId: asking.pendingPermission?.id,
        optionId: allowOnce?.id,
      });
      await until(permission, (task) => expect(task.pendingPermission).toBeUndefined());
      let now = await office.snapshot();
      expect(waiting(now, floorId)).toEqual({ needsYou: 2, failed: 1 });
      recordings.fourKinds.steps.push({
        command: {
          name: 'tasks.answer',
          input: {
            taskId: permission,
            cardId: asking.pendingPermission?.id,
            optionId: allowOnce?.id,
          },
        },
        after: recorded(now),
      });

      const { task: questioning } = await taskIn(question);
      const choice = questioning.pendingPermission?.options[0]?.id;
      await act('tasks.answer', {
        taskId: question,
        cardId: questioning.pendingPermission?.id,
        optionId: choice,
      });
      await until(question, (task, snapshot) =>
        expect(shown(task, snapshot).state).not.toBe('needsYou'),
      );
      now = await office.snapshot();
      expect(waiting(now, floorId)).toEqual({ needsYou: 1, failed: 1 });
      recordings.fourKinds.steps.push({
        command: {
          name: 'tasks.answer',
          input: { taskId: question, cardId: questioning.pendingPermission?.id, optionId: choice },
        },
        after: recorded(now),
      });

      await act('tasks.send', { taskId: interrupted, text: 'Carry on, please.' });
      await until(interrupted, (task, snapshot) =>
        expect(shown(task, snapshot).state).not.toBe('needsYou'),
      );
      now = await office.snapshot();
      expect(waiting(now, floorId)).toEqual({ needsYou: 0, failed: 1 });
      recordings.fourKinds.steps.push({
        command: { name: 'tasks.send', input: { taskId: interrupted, text: 'Carry on, please.' } },
        after: recorded(now),
      });

      await act('tasks.restart', { taskId: failed });
      await until(failed, (task, snapshot) =>
        expect(shown(task, snapshot).state).not.toBe('failed'),
      );
      now = await office.snapshot();
      expect(waiting(now, floorId)).toEqual({ needsYou: 0, failed: 0 });
      recordings.fourKinds.steps.push({
        command: { name: 'tasks.restart', input: { taskId: failed } },
        after: recorded(now),
      });
    });

    it.each([
      { answer: 'deny', kind: 'reject_once', asks: 'fake: permission', told: 'Skipped.' },
      // “Always” needs the request's full text, which this command's request carries.
      { answer: 'always', kind: 'allow_once', asks: 'fake: ask-run build', told: 'Allowed.' },
    ])('clears a permission answered $answer', async ({ answer, kind, asks, told }) => {
      // Arrange
      const { floorId, bea, cy } = await gitFloor();
      const taskId = await start(floorId, bea, asks);
      await until(taskId, (task) => expect(task.pendingPermission).toBeDefined());
      const before = await office.snapshot();
      const { task: asking } = await taskIn(taskId);
      const request = asking.pendingPermission;
      const optionId = request?.options.find((option) => option.kind === kind)?.id;
      const steps: Step[] = [];

      // Act: Always on this floor first adds the floor's allow rule, as the rail does, then allows.
      if (answer === 'always') {
        const rule = {
          taskId,
          cardId: request?.id,
          title: `Allow: ${request?.title}`.slice(0, 80),
        };
        await act('rules.allowCard', rule);
        steps.push({
          command: { name: 'rules.allowCard', input: rule },
          after: recorded(await office.snapshot()),
        });
      }
      await act('tasks.answer', { taskId, cardId: request?.id, optionId });
      await until(taskId, (task) => expect(task.pendingPermission).toBeUndefined());
      const after = await office.snapshot();
      steps.push({
        command: { name: 'tasks.answer', input: { taskId, cardId: request?.id, optionId } },
        after: recorded(after),
      });
      recordings[answer] = { before: recorded(before), steps };

      // Assert: what the agent says after the answer streams in until its turn ends, so it is read once the turn ended.
      await until(taskId, (task) => expect(task.status).toBe('idle'));
      const said = (await office.transcript(taskId)).flatMap((entry) =>
        entry.kind === 'agent' && 'text' in entry ? [entry.text] : [],
      );
      expect({
        before: waiting(before, floorId),
        after: waiting(after, floorId),
        said: said.at(-1),
      }).toEqual({
        before: { needsYou: 1, failed: 0 },
        after: { needsYou: 0, failed: 0 },
        said: told,
      });
      if (answer === 'always') {
        // The floor's rule holds: the next person to ask the same is allowed without asking the user.
        const next = await start(floorId, cy, asks);
        await until(next, (task) => expect(task.status).toBe('idle'));
        expect({
          rule: after.rules.filter((rule) => rule.kind === 'exact' && rule.floorId === floorId)
            .length,
          asked: office.task(next)?.pendingPermission,
          needsYou: waiting(await office.snapshot(), floorId).needsYou,
        }).toEqual({ rule: 1, asked: undefined, needsYou: 0 });
      }
    });

    it('shows two people asking the same permission as two that need you, and clears both when each is allowed', async () => {
      // Arrange
      const { floorId, bea, cy } = await gitFloor();
      const first = await start(floorId, bea, 'fake: permission');
      const second = await start(floorId, cy, 'fake: permission');
      await until(first, (task) => expect(task.pendingPermission).toBeDefined());
      await until(second, (task) => expect(task.pendingPermission).toBeDefined());
      const before = await office.snapshot();
      const ask = (id: string) => before.tasks.find((task) => task.id === id)?.pendingPermission;
      const steps: Step[] = [];

      // Act: Allow all answers every asking task, one after the other.
      for (const taskId of [first, second]) {
        const optionId = ask(taskId)?.options.find((option) => option.kind === 'allow_once')?.id;
        await act('tasks.answer', { taskId, cardId: ask(taskId)?.id, optionId });
        await until(taskId, (task) => expect(task.pendingPermission).toBeUndefined());
        steps.push({
          command: { name: 'tasks.answer', input: { taskId, cardId: ask(taskId)?.id, optionId } },
          after: recorded(await office.snapshot()),
        });
      }
      recordings.grouped = { before: recorded(before), steps };

      // Assert
      expect({
        same:
          [ask(first)?.title, ask(first)?.detail].join() ===
          [ask(second)?.title, ask(second)?.detail].join(),
        before: waiting(before, floorId),
        after: waiting(await office.snapshot(), floorId),
      }).toEqual({
        same: true,
        before: { needsYou: 2, failed: 0 },
        after: { needsYou: 0, failed: 0 },
      });
    });

    it('lists the packets ready for review when nothing waits, and merges the safe one whose checks passed', async () => {
      // Arrange: the floor's check passes; Ada commits her change, Eve leaves hers uncommitted.
      const { floorId, ada } = await gitFloor();
      await act('rules.add', {
        kind: 'check',
        title: 'Build',
        text: 'node -e "process.exit(0)"',
        floorId,
      });
      const safe = await start(floorId, ada, 'fake: write-file notes.txt and commit');
      await until(safe, (task) =>
        expect(task.review?.checks.map((check) => check.passed)).toEqual([true]),
      );
      const loose = await start(floorId, ada, 'fake: write-file draft.txt');
      await until(loose, (task) => expect(task.review?.checks.length).toBe(1));
      const before = await office.snapshot();
      const packet = (id: string) => before.tasks.find((task) => task.id === id)?.review;

      // Act
      await act('tasks.ship', { taskId: safe, way: 'merge' });
      await until(safe, (task) => expect(task.outcome).toBe('delivered'));
      const after = await office.snapshot();
      recordings.ready = {
        before: recorded(before),
        steps: [
          {
            command: { name: 'tasks.ship', input: { taskId: safe, way: 'merge' } },
            after: recorded(after),
          },
        ],
      };

      // Assert
      expect({
        waiting: waiting(before, floorId),
        safe: {
          checks: packet(safe)?.checks.map((c) => c.passed),
          uncommitted: packet(safe)?.uncommitted,
        },
        loose: { uncommitted: (packet(loose)?.uncommitted?.count ?? 0) > 0 },
        merged: (await git(office.project, 'log', '--format=%s', 'main')).split('\n').length > 1,
        shown: shown(after.tasks.find((task) => task.id === safe)!, after),
      }).toEqual({
        waiting: { needsYou: 0, failed: 0 },
        safe: { checks: [true], uncommitted: undefined },
        loose: { uncommitted: true },
        merged: true,
        shown: { state: 'closed', ending: 'delivered' },
      });
    });

    it('keeps a hand-over between a lead and their colleague while the part is open, and ends it when the part reports', async () => {
      // Arrange: the colleague's harness streams its reply for a while, so the part is open when the console looks.
      const { floorId, departmentId } = await gitFloor();
      const slow = valueIn(
        await office.run(
          'harnesses.create',
          fakeHarness('Slow', { FAKE_ACP_STREAM: '20,0,0', FAKE_ACP_STREAM_MS: '20' }),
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
      await vi.waitFor(
        () =>
          expect(office.tasks().find((task) => task.parentTaskId === leadTask)?.status).toBe(
            'working',
          ),
        WAIT,
      );
      const open = await office.snapshot();
      await vi.waitFor(
        () =>
          expect(office.tasks().find((task) => task.parentTaskId === leadTask)?.status).toBe(
            'closed',
          ),
        WAIT,
      );
      const reported = await office.snapshot();
      recordings.handOver = {
        before: recorded(open),
        steps: [{ command: { name: 'report', input: {} }, after: recorded(reported) }],
      };

      // Assert: a part is a hand-over while it is open, from its lead's desk to its own.
      const handOvers = (snapshot: OfficeSnapshot) =>
        snapshot.tasks
          .filter((task) => task.parentTaskId === leadTask && task.status !== 'closed')
          .map((part) => [
            snapshot.tasks.find((t) => t.id === part.parentTaskId)?.staffId,
            part.staffId,
          ]);
      expect({ open: handOvers(open), reported: handOvers(reported) }).toEqual({
        open: [[lead, colleague]],
        reported: [],
      });
      await office.run('tasks.stop', { taskId: leadTask });
    });

    it('brings a playbook step for you to the floor as a need, and clears it when you move the work on', async () => {
      // Arrange: a playbook whose first step is Ada's type and whose second is the user's.
      const { floorId, ada } = await gitFloor();
      const echoType = (await office.snapshot()).staff.find(
        (person) => person.id === ada,
      )!.agentTypeId;
      await act('playbooks.add', {
        text: [
          '---',
          'name: sign-off',
          'title: Sign-off',
          'description: Ada drafts it, then you sign it off.',
          'floors: any',
          'send-back: 0',
          '---',
          '',
          '## Draft',
          `Who: ${echoType}`,
          '',
          'Draft the notes.',
          '',
          '## Sign off',
          'Who: you',
          '',
          'Read the notes and move the work on.',
          '',
        ].join('\n'),
      });
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'Draft the release notes',
          target: { kind: 'person', staffId: ada },
          playbookId: 'sign-off',
          finishOnItsOwn: false,
        }),
        started,
      );
      const taskId = task.id;

      // Act
      await until(taskId, (task, snapshot) =>
        expect(shown(task, snapshot)).toMatchObject({ state: 'needsYou', need: 'step' }),
      );
      const before = await office.snapshot();
      await act('tasks.playbookMoveOn', { taskId });
      await until(taskId, (task, snapshot) =>
        expect(shown(task, snapshot).state).not.toBe('needsYou'),
      );
      const after = await office.snapshot();
      recordings.step = {
        before: recorded(before),
        steps: [
          { command: { name: 'tasks.playbookMoveOn', input: { taskId } }, after: recorded(after) },
        ],
      };

      // Assert
      const playbookOf = (snapshot: OfficeSnapshot) =>
        snapshot.tasks.find((each) => each.id === taskId)?.playbook;
      expect({
        before: {
          waiting: waiting(before, floorId),
          state: playbookOf(before)?.state,
          step: playbookOf(before)?.step,
        },
        after: {
          waiting: waiting(after, floorId),
          state: playbookOf(after)?.state,
          shown: shown(after.tasks.find((each) => each.id === taskId)!, after).state,
        },
      }).toEqual({
        before: { waiting: { needsYou: 1, failed: 0 }, state: 'yourStep', step: 1 },
        after: { waiting: { needsYou: 0, failed: 0 }, state: 'done', shown: 'readyForReview' },
      });
    });

    it('sends a busy terminal’s output and its tab’s snapshots, and no notice, while someone waits on the user', async () => {
      // Arrange
      const { floorId, bea } = await gitFloor();
      const taskId = await start(floorId, bea, 'fake: permission');
      await until(taskId, (task) => expect(task.pendingPermission).toBeDefined());
      const tab = valueIn(await office.run('terminals.open', { floorId }), created);
      const before = await office.snapshot();
      await office.flushEvents();
      const events = office.events();

      // Act
      for (let line = 0; line < 20; line++)
        await act('terminals.write', { tabId: tab.id, data: `echo line-${line}\r` });
      const printed = () =>
        events.flatMap((event) => (event.type === 'terminal' ? [event.data] : [])).join('');
      // The typed line echoes back, then its output: both once the last command ran.
      await vi.waitFor(
        () => expect(printed().split('line-19').length).toBeGreaterThanOrEqual(3),
        WAIT,
      );
      await office.flushEvents();
      await act('terminals.close', { tabId: tab.id });
      await office.flushEvents();

      // Assert
      terminalStream = { before: recorded(before), events: [...events] };
      expect(new Set(events.map((event) => event.type))).not.toContain('notice');
    });
  });
});
