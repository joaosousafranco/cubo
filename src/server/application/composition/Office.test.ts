import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import type { CommandResult } from '#shared/contract/Commands';
import type { ServerEvent } from '#shared/contract/ServerEvent';

import { createOffice, type Office } from './Office';

const FIXTURE = join(import.meta.dirname, '../../test/fixtures/fake-acp-agent.ts');
const TSX = import.meta.resolve('tsx');

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string(), title: z.string(), staffId: z.string().optional() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

function valueIn<T>(result: CommandResult, schema: z.ZodType<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return schema.parse(result.value);
}

describe('Office (end to end with a real ACP agent process)', () => {
  let dataDir: string;
  let project: string;
  let office: Office;

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'cubo-data-'));
    project = join(dataDir, 'project');
    await mkdir(project);
    office = createOffice({ dataDir });
  });

  afterEach(async () => {
    await office.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  it('seeds the built-in harnesses and agent types on first start', async () => {
    // Act
    await office.start();
    const [snapshot] = await office.queries.snapshot();

    // Assert
    expect({
      harnesses: snapshot?.harnesses.map((h) => h.id),
      hasAgentTypes: (snapshot?.agentTypes.length ?? 0) > 0,
      floors: snapshot?.floors,
    }).toEqual({
      harnesses: ['claude-code', 'gemini-cli', 'codex', 'opencode', 'goose'],
      hasAgentTypes: true,
      floors: [],
    });
  });

  it('runs a task against an ACP agent and streams its reply', async () => {
    // Arrange
    await office.start();
    const events: ServerEvent[] = [];
    office.hub.subscribe((event) => events.push(event));
    const { router } = office;
    const harness = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
      }),
      created,
    );
    const agentType = valueIn(
      await router.execute('agentTypes.create', { title: 'Echo', harnessId: harness.id, defaultRunMode: 'yolo' }),
      created,
    );
    await router.execute('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await router.execute('floors.open', { path: project }), created);
    const withDepartment = valueIn(
      await router.execute('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await router.execute('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );

    // Act
    const { task } = valueIn(
      await router.execute('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'person', staffId: person.id },
        // The packet waits for the user, so the task stays idle to be looked at.
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () =>
        expect(office.tasks.list().find((t) => t.id === task.id)).toEqual(
          expect.objectContaining({ status: 'idle', title: 'Background named task', turns: 2, sharingAsked: true }),
        ),
      { timeout: 15_000 },
    );
    await office.hub.flush();
    const [transcript] = await office.tasks.transcript(task.id);

    // Assert: the lead did the turn alone, so the office asked once to share the task out.
    expect(transcript?.map((entry) => ('text' in entry ? `${entry.kind}: ${entry.text}` : entry.kind))).toEqual([
      'user: hello there',
      expect.stringMatching(/^agent: turn 1 \| mode .* \| prompt .*hello there/s),
      expect.stringMatching(/^user: You did this turn alone and gave nothing out/),
      expect.stringMatching(/^agent: turn 2 /),
    ]);
    expect(events.some((event) => event.type === 'transcript' && event.taskId === task.id)).toBe(true);
  }, 20_000);

  it('lets the office pick the agent type and name the task through its own harness', async () => {
    // Arrange
    await office.start();
    const { router } = office;
    const harness = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
      }),
      created,
    );
    await router.execute('settings.update', { officeHarnessId: harness.id });
    const echo = valueIn(
      await router.execute('agentTypes.create', {
        title: 'Aardvark',
        description: 'Answers',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const floor = valueIn(await router.execute('floors.open', { path: project }), created);

    // Act
    const { task } = valueIn(
      await router.execute('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'auto' },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(() => expect(office.tasks.list().find((t) => t.id === task.id)?.status).toBe('idle'), {
      timeout: 15_000,
    });
    const [snapshot] = await office.queries.snapshot();

    // Assert
    expect({
      title: task.title,
      agentTypeId: office.tasks.list()[0]?.agentTypeId,
      hired: snapshot?.staff.map((s) => [s.agentTypeId, s.autoHired]),
      departments: snapshot?.floors[0]?.departments.map((d) => d.name),
    }).toEqual({
      title: 'Office named task',
      agentTypeId: echo.id,
      hired: [[echo.id, true]],
      departments: ['Aardvark'],
    });
  }, 30_000);

  it('makes an agent type from its instructions alone, named by the office and run on its harness', async () => {
    // Arrange
    await office.start();
    const { router } = office;
    const harness = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
      }),
      created,
    );
    await router.execute('settings.update', { officeHarnessId: harness.id });

    // Act
    const agentType = valueIn(
      await router.execute('agentTypes.create', {
        instructions: 'You build and fix the payment flows of the shop.',
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const floor = valueIn(await router.execute('floors.open', { path: project }), created);
    const withDepartment = valueIn(
      await router.execute('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await router.execute('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Grace',
      }),
      created,
    );
    const { task } = valueIn(
      await router.execute('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(() => expect(office.tasks.list().find((t) => t.id === task.id)?.status).toBe('idle'), {
      timeout: 15_000,
    });
    const [snapshot] = await office.queries.snapshot();
    const [transcript] = await office.tasks.transcript(task.id);
    const type = snapshot?.agentTypes.find((each) => each.id === agentType.id);

    // Assert
    expect({
      title: type?.title,
      description: type?.description,
      harnessId: type?.harnessId,
      anyHarness: type?.anyHarness,
      ran: transcript?.some((entry) => entry.kind === 'agent' && 'text' in entry && entry.text.includes('hello there')),
    }).toEqual({
      title: 'Payments developer',
      description: 'Builds and fixes the payment flows.',
      harnessId: harness.id,
      anyHarness: true,
      ran: true,
    });
  }, 30_000);

  it('moves an any-harness type to the office harness the user picks next', async () => {
    // Arrange
    await office.start();
    const { router } = office;
    const first = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
      }),
      created,
    );
    const second = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake two',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
      }),
      created,
    );
    await router.execute('settings.update', { officeHarnessId: first.id });
    const agentType = valueIn(
      await router.execute('agentTypes.create', { title: 'Helper', instructions: 'Help.', defaultRunMode: 'yolo' }),
      created,
    );

    // Act
    await router.execute('settings.update', { officeHarnessId: second.id });
    const [snapshot] = await office.queries.snapshot();

    // Assert
    expect(snapshot?.agentTypes.find((each) => each.id === agentType.id)).toEqual(
      expect.objectContaining({ title: 'Helper', harnessId: second.id, anyHarness: true }),
    );
  }, 30_000);

  it('takes the title from the instructions when the office model cannot answer', async () => {
    // Arrange
    await office.start();
    const { router } = office;
    const broken = valueIn(
      await router.execute('harnesses.create', {
        name: 'Broken',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
        env: { FAKE_ACP_CRASH_ON_START: '1' },
      }),
      created,
    );
    await router.execute('settings.update', { officeHarnessId: broken.id });

    // Act
    const agentType = valueIn(
      await router.execute('agentTypes.create', {
        instructions: 'Review every change for security. Be strict.',
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const [snapshot] = await office.queries.snapshot();

    // Assert
    expect(snapshot?.agentTypes.find((each) => each.id === agentType.id)).toEqual(
      expect.objectContaining({ title: 'Review every change for security', anyHarness: true }),
    );
  }, 30_000);

  it('refuses an agent type with neither a title nor instructions', async () => {
    // Arrange
    await office.start();

    // Act
    const result = await office.router.execute('agentTypes.create', { instructions: '   ', defaultRunMode: 'yolo' });

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: expect.objectContaining({
        name: 'InvalidAgentTypeFailure',
        reason: 'An agent type needs a title or instructions.',
      }),
    });
  });
});
