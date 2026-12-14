import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { CommandResult } from '#shared/contract/Commands';
import type { ServerEvent } from '#shared/contract/ServerEvent';

import { createHttpServer } from '../../adapters/http/HttpServer';
import { MCP_PATH } from '../../adapters/mcp/McpEndpoint';
import { NodeFolderBrowser } from '../../adapters/system/NodeFolderBrowser';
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
});
