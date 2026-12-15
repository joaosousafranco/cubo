import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { CommandResult } from '#shared/contract/Commands';
import type { AgentTypeView } from '#shared/contract/OfficeSnapshot';
import type { ServerEvent } from '#shared/contract/ServerEvent';
import { manifestOf } from '#shared/kernel/AgentManifest';
import { officeToolsOf } from '#shared/kernel/OfficeTools';

import { createHttpServer } from '../../adapters/http/HttpServer';
import { MCP_PATH } from '../../adapters/mcp/McpEndpoint';
import { NodeFolderBrowser } from '../../adapters/system/NodeFolderBrowser';
import type { AgentType } from '../../domain/models/agent-type/AgentType';
import { BUILT_IN_AGENT_TYPES } from '../../domain/models/agent-type/BuiltInAgentTypes';
import { ReviewDesk } from '../../domain/services/review/ReviewDesk';
import { TurnReader } from '../../domain/services/tasks/TurnReader';
import { EARLIER_BUILT_IN_TYPES_AS_SHIPPED } from '../../test/fixtures/earlierBuiltInTypes';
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
    vi.restoreAllMocks();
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

  it('stops only once the turns being read and what follows their reading have ended', async () => {
    // Arrange: the reading of the turn waits until the test lets it end.
    let endReading = (): void => {};
    const reading = new Promise<void>((resolve) => {
      endReading = resolve;
    });
    const read = vi.spyOn(TurnReader.prototype, 'read').mockReturnValue(reading);
    const finished = vi.spyOn(ReviewDesk.prototype, 'finishOnItsOwn');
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
    await router.execute('tasks.create', {
      floorId: floor.id,
      prompt: 'hello there',
      target: { kind: 'person', staffId: person.id },
    });
    await vi.waitFor(() => expect(read).toHaveBeenCalled(), { timeout: 15_000 });

    // Act
    let stopped = false;
    const stopping = office.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const stoppedWhileReading = stopped;
    endReading();
    await stopping;

    // Assert
    expect({ stoppedWhileReading, finishedBeforeStop: finished.mock.calls.length > 0 }).toEqual({
      stoppedWhileReading: false,
      finishedBeforeStop: true,
    });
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

  describe('the floor director', () => {
    let app: FastifyInstance;

    afterEach(async () => {
      await app.close();
    });

    /** The office as `main` serves it: the commands, and the tools agents reach over HTTP MCP. */
    async function serve(): Promise<void> {
      await office.start();
      app = await createHttpServer({
        router: office.router,
        queries: office.queries,
        usage: office.usage,
        tasks: office.conversations,
        hub: office.hub,
        folders: new NodeFolderBrowser(),
        files: office.files,
        terminals: office.terminals,
        token: 'test-token',
        allowAnyHost: true,
        mcp: {
          taskFor: (token) => office.grants.taskFor(token),
          tools: (taskId) => office.toolbox.toolsFor(taskId),
          prompts: office.prompts,
        },
      });
      await app.listen({ port: 0, host: '127.0.0.1' });
      const address = app.server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      office.grants.listen(`http://127.0.0.1:${port}${MCP_PATH}`);
    }

    /** The agent's first reply on the task that says `marker`, once it said it. */
    async function agentReply(taskId: string, marker: string): Promise<string> {
      let reply = '';
      await vi.waitFor(
        async () => {
          const [transcript] = await office.tasks.transcript(taskId);
          const found = (transcript ?? []).find(
            (entry) => entry.kind === 'agent' && 'text' in entry && entry.text.includes(marker),
          );
          reply = found && 'text' in found ? found.text : '';
          const last = (transcript ?? []).filter((entry) => entry.kind === 'agent').at(-1);
          expect(
            reply,
            `no reply saying "${marker}"; last: ${last && 'text' in last ? last.text.slice(0, 300) : ''}`,
          ).not.toBe('');
        },
        { timeout: 40_000, interval: 100 },
      );
      return reply;
    }

    it('is hired by the user, lists the leads, and passes the user’s instruction on to a lead, who hears it', async () => {
      // Arrange
      await serve();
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
        await router.execute('agentTypes.create', { title: 'Echo', harnessId: harness.id, defaultRunMode: 'yolo' }),
        created,
      );
      const directorType = valueIn(
        await router.execute('agentTypes.create', { title: 'Director', harnessId: harness.id, defaultRunMode: 'yolo' }),
        created,
      );
      const floor = valueIn(await router.execute('floors.open', { path: project }), created);
      const withDepartment = valueIn(
        await router.execute('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const grace = valueIn(
        await router.execute('staff.hire', {
          floorId: floor.id,
          departmentId: withDepartment.departments[0].id,
          agentTypeId: echo.id,
          name: 'Grace',
        }),
        created,
      );
      const { task: leadTask } = valueIn(
        await router.execute('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: grace.id },
          finishOnItsOwn: false,
        }),
        started,
      );
      await agentReply(leadTask.id, 'turn 1 ');

      // Act: the user hires a director, and a second one is refused.
      const hired = await router.execute('floors.hireLead', { floorId: floor.id, agentTypeId: directorType.id });
      const again = await router.execute('floors.hireLead', { floorId: floor.id, agentTypeId: directorType.id });
      const [snapshot] = await office.queries.snapshot();
      const directorId = snapshot?.floors[0]?.lead?.staffId ?? '';
      // The user writes to the director, who looks at the floor and passes an instruction to the lead.
      const { task: desk } = valueIn(
        await router.execute('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: directorId },
          finishOnItsOwn: false,
        }),
        started,
      );
      await agentReply(desk.id, 'turn 1 ');
      await router.execute('tasks.send', { taskId: desk.id, text: 'call leads_list', attachments: [] });
      const listed = await agentReply(desk.id, 'Leads on the floor');
      await router.execute('tasks.send', {
        taskId: desk.id,
        text: `call leads_message {"taskId":"${leadTask.id}","message":"Use the staging data"}`,
        attachments: [],
      });
      const sent = await agentReply(desk.id, 'Sent to the lead');
      await agentReply(leadTask.id, 'Use the staging data');
      const [leadTranscript] = await office.tasks.transcript(leadTask.id);
      // The lead is no director: the tools refuse them.
      await router.execute('tasks.send', { taskId: leadTask.id, text: 'call leads_list', attachments: [] });
      const refused = await agentReply(leadTask.id, 'floor director may');
      const [after] = await office.queries.snapshot();

      // Assert
      const directorPerson = after?.staff.find((person) => person.id === directorId);
      const directorsOffice = after?.floors[0]?.departments.find((department) => department.director);
      expect({
        hired: hired.ok,
        again: again.ok ? undefined : again.failure.name,
        seatedIn: directorPerson?.departmentId === directorsOffice?.id && directorsOffice !== undefined,
        directorType: directorPerson?.agentTypeId,
        listed,
        sent,
        heard: leadTranscript?.some(
          (entry) =>
            entry.kind === 'user' &&
            'text' in entry &&
            entry.text.includes(`[${directorPerson?.name}, the floor director] Use the staging data`),
        ),
        refused,
      }).toEqual({
        hired: true,
        again: 'FloorHasLeadFailure',
        seatedIn: true,
        directorType: directorType.id,
        listed: expect.stringContaining(`- ${leadTask.id} "Background named task": Grace (${echo.id}), `),
        sent: `Sent to the lead of "Background named task".`,
        heard: true,
        refused: expect.stringContaining('Only the floor director may use this tool.'),
      });
    }, 120_000);
  });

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

  describe('built-ins on any harness, in an office that stored them on one', () => {
    const builtIn = (id: string) => BUILT_IN_AGENT_TYPES.find((type) => type.id === id)!;
    const earlier = (id: string) => EARLIER_BUILT_IN_TYPES_AS_SHIPPED.find((type) => type.id === id)!;
    const seeds = BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id }));
    const stored: AgentType[] = [
      { ...builtIn('software-engineer'), harnessId: 'claude-code' },
      { ...builtIn('code-reviewer'), harnessId: 'claude-code', instructions: 'Review it my way.' },
      { ...builtIn('automation-qa'), harnessId: 'gemini-cli' },
      {
        id: 'mine',
        title: 'Mine',
        description: 'My own.',
        instructions: 'Do it.',
        harnessId: 'claude-code',
        defaultRunMode: 'yolo',
        builtIn: false,
      },
    ];

    /** The data folder of an office that ran before the built-ins ran on any harness. */
    async function writeEarlierOffice(types: readonly AgentType[]): Promise<void> {
      await writeFile(join(dataDir, 'agent-types.json'), JSON.stringify(types));
      await writeFile(join(dataDir, 'agent-type-seeds.json'), JSON.stringify(seeds));
      await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ officeHarnessId: 'codex' }));
    }

    async function restart(): Promise<void> {
      await office.stop();
      office = createOffice({ dataDir });
      await office.start();
    }

    const harnessOf = (types: readonly AgentTypeView[] | undefined, id: string) => {
      const type = types?.find((each) => each.id === id);
      return { harnessId: type?.harnessId, anyHarness: type?.anyHarness };
    };

    async function fakeHarness(name: string, env?: Record<string, string>): Promise<string> {
      const harness = valueIn(
        await office.router.execute('harnesses.create', {
          name,
          command: process.execPath,
          args: ['--import', TSX, FIXTURE],
          ...(env ? { env } : {}),
        }),
        created,
      );
      return harness.id;
    }

    it('moves the built-ins still on Claude Code to the office’s harness when it starts, and nothing else', async () => {
      // Arrange
      await writeEarlierOffice(stored);

      // Act
      await office.start();
      const [snapshot] = await office.queries.snapshot();

      // Assert
      expect({
        engineer: harnessOf(snapshot?.agentTypes, 'software-engineer'),
        reviewer: harnessOf(snapshot?.agentTypes, 'code-reviewer'),
        reviewerInstructions: snapshot?.agentTypes.find((each) => each.id === 'code-reviewer')?.instructions,
        tester: harnessOf(snapshot?.agentTypes, 'automation-qa'),
        mine: harnessOf(snapshot?.agentTypes, 'mine'),
      }).toEqual({
        engineer: { harnessId: 'codex', anyHarness: true },
        reviewer: { harnessId: 'codex', anyHarness: true },
        reviewerInstructions: 'Review it my way.',
        tester: { harnessId: 'gemini-cli', anyHarness: undefined },
        mine: { harnessId: 'claude-code', anyHarness: undefined },
      });
    });

    it('writes the move down, so the stored built-ins on Claude Code name no harness', async () => {
      // Arrange
      await writeEarlierOffice(stored);

      // Act
      await office.start();
      const types: AgentType[] = JSON.parse(await readFile(join(dataDir, 'agent-types.json'), 'utf8'));

      // Assert
      expect(Object.fromEntries(types.map((type) => [type.id, type.harnessId ?? null]))).toEqual({
        'software-engineer': null,
        'code-reviewer': null,
        'automation-qa': 'gemini-cli',
        mine: 'claude-code',
      });
    });

    it('changes nothing when the office starts again', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const onceFile = await readFile(join(dataDir, 'agent-types.json'), 'utf8');
      const [once] = await office.queries.snapshot();

      // Act
      await restart();
      const twiceFile = await readFile(join(dataDir, 'agent-types.json'), 'utf8');
      const [twice] = await office.queries.snapshot();

      // Assert
      expect({ file: twiceFile, types: twice?.agentTypes }).toEqual({ file: onceFile, types: once?.agentTypes });
    });

    it('runs a moved built-in’s work on the harness the office picks afterwards', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const { router } = office;
      const fake = await fakeHarness('Fake');
      await router.execute('settings.update', { officeHarnessId: fake });
      const floor = valueIn(await router.execute('floors.open', { path: project }), created);
      const withDepartment = valueIn(
        await router.execute('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const person = valueIn(
        await router.execute('staff.hire', {
          floorId: floor.id,
          departmentId: withDepartment.departments[0].id,
          agentTypeId: 'software-engineer',
          name: 'Ken',
        }),
        created,
      );

      // Act
      const { task } = valueIn(
        await router.execute('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: person.id },
          runMode: 'yolo',
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(() => expect(office.tasks.list().find((t) => t.id === task.id)?.status).toBe('idle'), {
        timeout: 15_000,
      });
      const [transcript] = await office.tasks.transcript(task.id);
      const [snapshot] = await office.queries.snapshot();

      // Assert
      expect({
        engineer: harnessOf(snapshot?.agentTypes, 'software-engineer'),
        taskHarness: office.tasks.list().find((t) => t.id === task.id)?.harnessId,
        ran: transcript?.some(
          (entry) => entry.kind === 'agent' && 'text' in entry && entry.text.includes('hello there'),
        ),
      }).toEqual({ engineer: { harnessId: fake, anyHarness: true }, taskHarness: fake, ran: true });
    }, 30_000);

    it('keeps a moved built-in on any harness when its AGENT.md is saved unchanged', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const [before] = await office.queries.snapshot();
      const engineer = before!.agentTypes.find((each) => each.id === 'software-engineer')!;
      const { anyHarness: _any, harnessId: _office, ...fields } = engineer;
      const text = manifestOf({ ...fields, tools: officeToolsOf(engineer) });

      // Act
      const result = await office.router.execute('agentTypes.saveManifest', { text, agentTypeId: engineer.id });
      await restart();
      const [after] = await office.queries.snapshot();

      // Assert
      expect({ ok: result.ok, text, engineer: harnessOf(after?.agentTypes, 'software-engineer') }).toEqual({
        ok: true,
        text: expect.not.stringMatching(/^harness:/m),
        engineer: { harnessId: 'codex', anyHarness: true },
      });
    });

    it('keeps a type of the user’s on any harness when its AGENT.md is saved unchanged', async () => {
      // Arrange
      await office.start();
      const { router } = office;
      await router.execute('settings.update', { officeHarnessId: 'gemini-cli' });
      const made = valueIn(
        await router.execute('agentTypes.create', { title: 'Helper', instructions: 'Help.', defaultRunMode: 'yolo' }),
        created,
      );
      const [before] = await office.queries.snapshot();
      const helper = before!.agentTypes.find((each) => each.id === made.id)!;
      const { anyHarness: _any, harnessId: _office, ...fields } = helper;

      // Act
      await router.execute('agentTypes.saveManifest', {
        text: manifestOf({ ...fields, tools: officeToolsOf(helper) }),
        agentTypeId: helper.id,
      });
      await router.execute('settings.update', { officeHarnessId: 'codex' });
      const [after] = await office.queries.snapshot();

      // Assert
      expect(after?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({ title: 'Helper', instructions: 'Help.', harnessId: 'codex', anyHarness: true }),
      );
    });

    /** The AGENT.md a new type starts from: no title, no harness, the persona to write. */
    const template = manifestOf({
      title: '',
      description: '',
      instructions: 'You build and fix the payment flows of the shop.',
      defaultRunMode: 'yolo',
    });

    it('names a type saved from the new-type template by the office’s model, on any harness', async () => {
      // Arrange
      await office.start();
      const { router } = office;
      const fake = await fakeHarness('Fake');
      await router.execute('settings.update', { officeHarnessId: fake });

      // Act
      const made = valueIn(await router.execute('agentTypes.saveManifest', { text: template }), created);
      const [snapshot] = await office.queries.snapshot();

      // Assert
      expect(snapshot?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({
          title: 'Payments developer',
          description: 'Builds and fixes the payment flows.',
          harnessId: fake,
          anyHarness: true,
        }),
      );
    }, 30_000);

    it('names a type saved from the new-type template by its instructions when the office’s model fails', async () => {
      // Arrange
      await office.start();
      const { router } = office;
      const broken = await fakeHarness('Broken', { FAKE_ACP_CRASH_ON_START: '1' });
      await router.execute('settings.update', { officeHarnessId: broken });

      // Act
      const made = valueIn(await router.execute('agentTypes.saveManifest', { text: template }), created);
      const [snapshot] = await office.queries.snapshot();

      // Assert
      expect(snapshot?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({
          title: 'You build and fix the payment flows of…',
          harnessId: broken,
          anyHarness: true,
        }),
      );
    }, 30_000);

    it('moves a predecessor still as shipped on Claude Code to an any-harness successor', async () => {
      // Arrange
      await writeEarlierOffice([earlier('developer'), { ...earlier('tester'), harnessId: 'gemini-cli' }]);

      // Act
      await office.start();
      const [snapshot] = await office.queries.snapshot();

      // Assert
      expect({
        ids: snapshot?.agentTypes.map((each) => each.id).filter((id) => id === 'developer' || id === 'tester'),
        engineer: harnessOf(snapshot?.agentTypes, 'software-engineer'),
        tester: harnessOf(snapshot?.agentTypes, 'automation-qa'),
      }).toEqual({
        ids: [],
        engineer: { harnessId: 'codex', anyHarness: true },
        tester: { harnessId: 'gemini-cli', anyHarness: undefined },
      });
    });

    it('leaves the successors as they are when the office starts again', async () => {
      // Arrange
      await writeEarlierOffice([earlier('developer'), { ...earlier('tester'), harnessId: 'gemini-cli' }]);
      await office.start();
      const once = await readFile(join(dataDir, 'agent-types.json'), 'utf8');

      // Act
      await restart();
      const twice = await readFile(join(dataDir, 'agent-types.json'), 'utf8');

      // Assert
      expect(twice).toBe(once);
    });
  });
});
