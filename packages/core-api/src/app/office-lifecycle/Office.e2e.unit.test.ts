import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentTypeView } from '@cubo/contract/contract/OfficeSnapshot';
import { z } from 'zod';
import { EARLIER_BUILT_IN_TYPES_AS_SHIPPED } from '../../../test/fixtures/earlierBuiltInTypes';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { TestModels } from '../../../test/TestModels';
import type { AgentType } from '../../domain/models/AgentType';
import { BUILT_IN_AGENT_TYPES } from '../../domain/models/BuiltInAgentTypes';
import { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { TurnReader } from '../../domain/services/turn-reader/TurnReader';

const models = new TestModels();

const created = z.object({ id: z.string() });
const started = z.object({
  task: z.object({ id: z.string(), title: z.string(), staffId: z.string().optional() }),
});
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

describe('Office (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
    vi.restoreAllMocks();
  });

  it('seeds the built-in harnesses and agent types on first start', async () => {
    // Act
    await office.start();
    const snapshot = await office.snapshot();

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

  it('leaves skill texts out of the snapshot and gives one on demand, or why it is unknown', async () => {
    // Arrange
    await office.start();
    const snapshot = await office.snapshot();
    const [first] = snapshot.skills;

    // Act
    const known = await office.run('skills.text', { skillId: first?.id });
    const unknown = await office.run('skills.text', { skillId: 'no-such-skill' });

    // Assert
    expect({
      hasSkills: snapshot.skills.length > 0,
      withText: snapshot.skills.filter((skill) => 'text' in skill).length,
      known: known.ok && z.object({ text: z.string().min(1) }).safeParse(known.value).success,
      unknown,
    }).toEqual({
      hasSkills: true,
      withText: 0,
      known: true,
      unknown: { ok: false, failure: { name: 'SkillNotFoundFailure', skillId: 'no-such-skill' } },
    });
  });

  it('keeps nothing at the top of the data folder but floors and global', async () => {
    // Arrange
    await office.start();
    valueIn(await office.run('floors.open', { path: office.project }), created);

    // Act
    const top = await readdir(office.dataDir);

    // Assert
    expect(top.filter((name) => !['floors', 'global'].includes(name))).toEqual([]);
  });

  it('closing leaves no path of the floor in the data folder even with a save in flight', async () => {
    // Arrange
    await office.start();
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    valueIn(
      await office.run('notebook.add', { floorId: floor.id, kind: 'decision', text: 'Cents.' }),
      z.unknown(),
    );
    const there = async () => (await readdir(join(office.dataDir, 'floors'))).includes(floor.id);
    const before = await there();

    // Act: saves that touch the floor are on their way while it closes.
    const saving = Promise.all([
      office.run('notebook.add', { floorId: floor.id, kind: 'fact', text: 'Late.' }),
      office.run('floors.rename', { floorId: floor.id, name: 'Late' }),
    ]);
    await office.run('floors.close', { floorId: floor.id });
    const afterClose = await there();
    await saving;
    // Stopping the office waits for every write still on its way.
    await office.stop();

    // Assert
    expect({ before, afterClose, settled: await there() }).toEqual({
      before: true,
      afterClose: false,
      settled: false,
    });
  });

  it('a floor folder copied out and back brings the floor back', async () => {
    // Arrange
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Echo',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () => expect(office.tasks().find((t) => t.id === task.id)?.status).toBe('idle'),
      { timeout: 4_500 },
    );
    const transcriptBefore = await office.transcript(task.id);
    await office.stop();
    const backup = await mkdtemp(join(tmpdir(), 'cubo-backup-'));
    try {
      const floorFolder = join(office.dataDir, 'floors', floor.id);
      await cp(floorFolder, join(backup, floor.id), { recursive: true });

      // Act: close the floor (nothing of it stays), then put the copied folder back.
      await office.start();
      await office.run('floors.close', { floorId: floor.id });
      const left = (await readdir(office.dataDir, { recursive: true })).filter((path) =>
        path.includes(floor.id),
      );
      await office.stop();
      await cp(join(backup, floor.id), floorFolder, { recursive: true });
      await office.start();
      const snapshot = await office.snapshot();

      // Assert
      expect({
        left,
        floors: snapshot.floors.map((f) => f.id),
        tasks: office.tasks().map((t) => t.id),
        transcript: await office.transcript(task.id),
      }).toEqual({
        left: [],
        floors: [floor.id],
        tasks: [task.id],
        transcript: transcriptBefore,
      });
      expect(transcriptBefore.length).toBeGreaterThan(0);
    } finally {
      await rm(backup, { recursive: true, force: true });
    }
  });

  it('runs a task against an ACP agent and streams its reply', async () => {
    // Arrange
    await office.start();
    const events = office.events();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Echo',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );

    // Act
    const { task } = valueIn(
      await office.run('tasks.create', {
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
        expect(office.tasks().find((t) => t.id === task.id)).toEqual(
          expect.objectContaining({
            status: 'idle',
            title: 'Background named task',
            turns: 1,
          }),
        ),
      { timeout: 4_500 },
    );
    await office.flushEvents();
    const transcript = await office.transcript(task.id);

    // Assert: the lead did the turn alone, and the office leaves it at that.
    expect(
      transcript?.map((entry) => ('text' in entry ? `${entry.kind}: ${entry.text}` : entry.kind)),
    ).toEqual([
      'user: hello there',
      expect.stringMatching(/^agent: turn 1 \| mode .* \| prompt .*hello there/s),
    ]);
    expect(events.some((event) => event.type === 'transcript' && event.taskId === task.id)).toBe(
      true,
    );
  });

  it('stops only once the turns being read and what follows their reading have ended', async () => {
    // Arrange: the reading of the turn waits until the test lets it end.
    let endReading = (): void => {};
    const reading = new Promise<void>((resolve) => {
      endReading = resolve;
    });
    await office.start();
    const read = vi.spyOn(office.get(TurnReader), 'read').mockReturnValue(reading);
    const finished = vi.spyOn(office.get(ReviewDesk), 'finishOnItsOwn');
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Echo',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );
    await office.run('tasks.create', {
      floorId: floor.id,
      prompt: 'hello there',
      target: { kind: 'person', staffId: person.id },
    });
    await vi.waitFor(() => expect(read).toHaveBeenCalled(), { timeout: 4_500 });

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
  });

  it('lets the office pick the agent type and name the task through its own harness', async () => {
    // Arrange
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const echo = valueIn(
      await office.run('agentTypes.create', {
        title: 'Aardvark',
        description: 'Answers',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);

    // Act
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'auto' },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () => expect(office.tasks().find((t) => t.id === task.id)?.status).toBe('idle'),
      {
        timeout: 4_500,
      },
    );
    const snapshot = await office.snapshot();

    // Assert
    expect({
      title: task.title,
      agentTypeId: office.tasks()[0]?.agentTypeId,
      hired: snapshot?.staff.map((s) => [s.agentTypeId, s.autoHired]),
      departments: snapshot?.floors[0]?.departments.map((d) => d.name),
    }).toEqual({
      title: 'Office named task',
      agentTypeId: echo.id,
      hired: [[echo.id, true]],
      departments: ['Aardvark'],
    });
  });

  describe('the floor director', () => {
    /** The office as `main` serves it: the commands, and the tools agents reach over HTTP MCP. */
    function serve(): Promise<void> {
      return office.start({ listen: true });
    }

    /** The agent's first reply on the task that says `marker`, once it said it. */
    async function agentReply(taskId: string, marker: string): Promise<string> {
      let reply = '';
      await vi.waitFor(
        async () => {
          const transcript = await office.transcript(taskId);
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
        { timeout: 4_500, interval: 10 },
      );
      return reply;
    }

    it('is hired by the user, lists the leads, and passes the user’s instruction on to a lead, who hears it', async () => {
      // Arrange
      await serve();
      const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
      await office.run('settings.update', { officeHarnessId: harness.id });
      const echo = valueIn(
        await office.run('agentTypes.create', {
          title: 'Echo',
          harnessId: harness.id,
          defaultRunMode: 'yolo',
        }),
        created,
      );
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const withDepartment = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const grace = valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: withDepartment.departments[0].id,
          agentTypeId: echo.id,
          name: 'Grace',
        }),
        created,
      );
      const { task: leadTask } = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: grace.id },
          finishOnItsOwn: false,
        }),
        started,
      );
      await agentReply(leadTask.id, 'turn 1 ');

      // Act: the user hires a director, and a second one is refused.
      const hired = await office.run('floors.hireLead', { floorId: floor.id });
      const again = await office.run('floors.hireLead', { floorId: floor.id });
      const snapshot = await office.snapshot();
      const directorId = snapshot?.floors[0]?.lead?.staffId ?? '';
      // The user writes to the director, at their desk, who looks at the floor and passes an instruction to the lead.
      const { task: desk } = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: directorId },
          finishOnItsOwn: false,
        }),
        started,
      );
      await agentReply(desk.id, 'turn 1 ');
      await office.run('tasks.send', {
        taskId: desk.id,
        text: 'fake: call floor_tasks',
        attachments: [],
      });
      const listed = await agentReply(desk.id, 'Tasks on the floor');
      await office.run('tasks.send', {
        taskId: desk.id,
        text: `fake: call floor_message {"taskId":"${leadTask.id}","message":"Use the staging data"}`,
        attachments: [],
      });
      const sent = await agentReply(desk.id, 'Sent to');
      await agentReply(leadTask.id, 'Use the staging data');
      const leadTranscript = await office.transcript(leadTask.id);
      // The lead is no director: the tools refuse them.
      await office.run('tasks.send', {
        taskId: leadTask.id,
        text: 'fake: call floor_tasks',
        attachments: [],
      });
      const refused = await agentReply(leadTask.id, 'floor director may');
      const after = await office.snapshot();

      // Assert
      const directorPerson = after?.staff.find((person) => person.id === directorId);
      const directorsOffice = after?.floors[0]?.departments.find(
        (department) => department.director,
      );
      expect({
        hired: hired.ok,
        again: again.ok ? undefined : again.failure.name,
        seatedIn:
          directorPerson?.departmentId === directorsOffice?.id && directorsOffice !== undefined,
        directorType: directorPerson?.agentTypeId,
        desk: after?.tasks.filter((task) => task.desk).map((task) => task.id),
        listed,
        sent,
        heard: leadTranscript?.some(
          (entry) =>
            entry.kind === 'user' &&
            'text' in entry &&
            entry.text.includes(
              `[${directorPerson?.name}, the floor director] Use the staging data`,
            ),
        ),
        refused,
      }).toEqual({
        hired: true,
        again: 'FloorHasLeadFailure',
        seatedIn: true,
        directorType: 'floor-director',
        desk: [desk.id],
        listed: expect.stringContaining(`- ${leadTask.id}: Background named task [`),
        sent: `Sent to "Background named task".`,
        heard: true,
        refused: expect.stringContaining('Only the floor director may use this tool.'),
      });
    });
  });

  it('makes an agent type from its instructions alone, named by the office and run on its harness', async () => {
    // Arrange
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });

    // Act
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        instructions: 'You build and fix the payment flows of the shop.',
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Grace',
      }),
      created,
    );
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () => expect(office.tasks().find((t) => t.id === task.id)?.status).toBe('idle'),
      {
        timeout: 4_500,
      },
    );
    const snapshot = await office.snapshot();
    const transcript = await office.transcript(task.id);
    const type = snapshot?.agentTypes.find((each) => each.id === agentType.id);

    // Assert
    expect({
      title: type?.title,
      description: type?.description,
      harnessId: type?.harnessId,
      anyHarness: type?.anyHarness,
      ran: transcript?.some(
        (entry) => entry.kind === 'agent' && 'text' in entry && entry.text.includes('hello there'),
      ),
    }).toEqual({
      title: 'Payments developer',
      description: 'Builds and fixes the payment flows.',
      harnessId: harness.id,
      anyHarness: true,
      ran: true,
    });
  });

  it('moves an any-harness type to the office harness the user picks next', async () => {
    // Arrange
    await office.start();
    const first = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const second = valueIn(await office.run('harnesses.create', fakeHarness('Fake two')), created);
    await office.run('settings.update', { officeHarnessId: first.id });
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Helper',
        instructions: 'Help.',
        defaultRunMode: 'yolo',
      }),
      created,
    );

    // Act
    await office.run('settings.update', { officeHarnessId: second.id });
    const snapshot = await office.snapshot();

    // Assert
    expect(snapshot?.agentTypes.find((each) => each.id === agentType.id)).toEqual(
      expect.objectContaining({ title: 'Helper', harnessId: second.id, anyHarness: true }),
    );
  });

  it('takes the title from the instructions when the office model cannot answer', async () => {
    // Arrange
    await office.start();
    const broken = valueIn(
      await office.run('harnesses.create', fakeHarness('Broken', { FAKE_ACP_CRASH_ON_START: '1' })),
      created,
    );
    await office.run('settings.update', { officeHarnessId: broken.id });

    // Act
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        instructions: 'Review every change for security. Be strict.',
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const snapshot = await office.snapshot();

    // Assert
    expect(snapshot?.agentTypes.find((each) => each.id === agentType.id)).toEqual(
      expect.objectContaining({ title: 'Review every change for security', anyHarness: true }),
    );
  });

  it('refuses an agent type with neither a title nor instructions', async () => {
    // Arrange
    await office.start();

    // Act
    const result = await office.run('agentTypes.create', {
      instructions: '   ',
      defaultRunMode: 'yolo',
    });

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
    const earlier = (id: string) =>
      EARLIER_BUILT_IN_TYPES_AS_SHIPPED.find((type) => type.id === id)!;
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
      await mkdir(join(office.dataDir, 'global'), { recursive: true });
      await writeFile(join(office.dataDir, 'global', 'agent-types.json'), JSON.stringify(types));
      await writeFile(
        join(office.dataDir, 'global', 'agent-type-seeds.json'),
        JSON.stringify(seeds),
      );
      await writeFile(
        join(office.dataDir, 'global', 'settings.json'),
        JSON.stringify({ officeHarnessId: 'codex' }),
      );
    }

    async function restart(): Promise<void> {
      await office.stop();
      await office.start();
    }

    const harnessOf = (types: readonly AgentTypeView[] | undefined, id: string) => {
      const type = types?.find((each) => each.id === id);
      return { harnessId: type?.harnessId, anyHarness: type?.anyHarness };
    };

    async function harnessId(name: string, env?: Record<string, string>): Promise<string> {
      return valueIn(await office.run('harnesses.create', fakeHarness(name, env)), created).id;
    }

    it('moves the built-ins still on Claude Code to the office’s harness when it starts, and nothing else', async () => {
      // Arrange
      await writeEarlierOffice(stored);

      // Act
      await office.start();
      const snapshot = await office.snapshot();

      // Assert
      expect({
        engineer: harnessOf(snapshot?.agentTypes, 'software-engineer'),
        reviewer: harnessOf(snapshot?.agentTypes, 'code-reviewer'),
        reviewerInstructions: snapshot?.agentTypes.find((each) => each.id === 'code-reviewer')
          ?.instructions,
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
      const types: AgentType[] = JSON.parse(
        await readFile(join(office.dataDir, 'global', 'agent-types.json'), 'utf8'),
      );

      // Assert
      expect(Object.fromEntries(types.map((type) => [type.id, type.harnessId ?? null]))).toEqual({
        'software-engineer': null,
        'code-reviewer': null,
        'automation-qa': 'gemini-cli',
        mine: 'claude-code',
        'floor-director': null,
      });
    });

    it('changes nothing when the office starts again', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const onceFile = await readFile(join(office.dataDir, 'global', 'agent-types.json'), 'utf8');
      const once = await office.snapshot();

      // Act
      await restart();
      const twiceFile = await readFile(join(office.dataDir, 'global', 'agent-types.json'), 'utf8');
      const twice = await office.snapshot();

      // Assert
      expect({ file: twiceFile, types: twice?.agentTypes }).toEqual({
        file: onceFile,
        types: once?.agentTypes,
      });
    });

    it('runs a moved built-in’s work on the harness the office picks afterwards', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const fake = await harnessId('Fake');
      await office.run('settings.update', { officeHarnessId: fake });
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const withDepartment = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const person = valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: withDepartment.departments[0].id,
          agentTypeId: 'software-engineer',
          name: 'Ken',
        }),
        created,
      );

      // Act
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: person.id },
          runMode: 'yolo',
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(
        () => expect(office.tasks().find((t) => t.id === task.id)?.status).toBe('idle'),
        {
          timeout: 4_500,
        },
      );
      const transcript = await office.transcript(task.id);
      const snapshot = await office.snapshot();

      // Assert
      expect({
        engineer: harnessOf(snapshot?.agentTypes, 'software-engineer'),
        taskHarness: office.tasks().find((t) => t.id === task.id)?.harnessId,
        ran: transcript?.some(
          (entry) =>
            entry.kind === 'agent' && 'text' in entry && entry.text.includes('hello there'),
        ),
      }).toEqual({ engineer: { harnessId: fake, anyHarness: true }, taskHarness: fake, ran: true });
    });

    it('keeps a moved built-in on any harness when its AGENT.md is saved unchanged', async () => {
      // Arrange
      await writeEarlierOffice(stored);
      await office.start();
      const before = await office.snapshot();
      const engineer = before!.agentTypes.find((each) => each.id === 'software-engineer')!;
      const { anyHarness: _any, harnessId: _office, ...fields } = engineer;
      const text = models.manifestText.manifestOf({
        ...fields,
        tools: models.officeTools.officeToolsOf(engineer),
      });

      // Act
      const result = await office.run('agentTypes.saveManifest', {
        text,
        agentTypeId: engineer.id,
      });
      await restart();
      const after = await office.snapshot();

      // Assert
      expect({
        ok: result.ok,
        text,
        engineer: harnessOf(after?.agentTypes, 'software-engineer'),
      }).toEqual({
        ok: true,
        text: expect.not.stringMatching(/^harness:/m),
        engineer: { harnessId: 'codex', anyHarness: true },
      });
    });

    it('keeps a type of the user’s on any harness when its AGENT.md is saved unchanged', async () => {
      // Arrange
      await office.start();
      await office.run('settings.update', { officeHarnessId: 'gemini-cli' });
      const made = valueIn(
        await office.run('agentTypes.create', {
          title: 'Helper',
          instructions: 'Help.',
          defaultRunMode: 'yolo',
        }),
        created,
      );
      const before = await office.snapshot();
      const helper = before!.agentTypes.find((each) => each.id === made.id)!;
      const { anyHarness: _any, harnessId: _office, ...fields } = helper;

      // Act
      await office.run('agentTypes.saveManifest', {
        text: models.manifestText.manifestOf({
          ...fields,
          tools: models.officeTools.officeToolsOf(helper),
        }),
        agentTypeId: helper.id,
      });
      await office.run('settings.update', { officeHarnessId: 'codex' });
      const after = await office.snapshot();

      // Assert
      expect(after?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({
          title: 'Helper',
          instructions: 'Help.',
          harnessId: 'codex',
          anyHarness: true,
        }),
      );
    });

    /** The AGENT.md a new type starts from: no title, no harness, the persona to write. */
    const template = models.manifestText.manifestOf({
      title: '',
      description: '',
      instructions: 'You build and fix the payment flows of the shop.',
      defaultRunMode: 'yolo',
    });

    it('names a type saved from the new-type template by the office’s model, on any harness', async () => {
      // Arrange
      await office.start();
      const fake = await harnessId('Fake');
      await office.run('settings.update', { officeHarnessId: fake });

      // Act
      const made = valueIn(
        await office.run('agentTypes.saveManifest', { text: template }),
        created,
      );
      const snapshot = await office.snapshot();

      // Assert
      expect(snapshot?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({
          title: 'Payments developer',
          description: 'Builds and fixes the payment flows.',
          harnessId: fake,
          anyHarness: true,
        }),
      );
    });

    it('names a type saved from the new-type template by its instructions when the office’s model fails', async () => {
      // Arrange
      await office.start();
      const broken = await harnessId('Broken', { FAKE_ACP_CRASH_ON_START: '1' });
      await office.run('settings.update', { officeHarnessId: broken });

      // Act
      const made = valueIn(
        await office.run('agentTypes.saveManifest', { text: template }),
        created,
      );
      const snapshot = await office.snapshot();

      // Assert
      expect(snapshot?.agentTypes.find((each) => each.id === made.id)).toEqual(
        expect.objectContaining({
          title: 'You build and fix the payment flows of…',
          harnessId: broken,
          anyHarness: true,
        }),
      );
    });

    it('moves a predecessor still as shipped on Claude Code to an any-harness successor', async () => {
      // Arrange
      await writeEarlierOffice([
        earlier('developer'),
        { ...earlier('tester'), harnessId: 'gemini-cli' },
      ]);

      // Act
      await office.start();
      const snapshot = await office.snapshot();

      // Assert
      expect({
        ids: snapshot?.agentTypes
          .map((each) => each.id)
          .filter((id) => id === 'developer' || id === 'tester'),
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
      await writeEarlierOffice([
        earlier('developer'),
        { ...earlier('tester'), harnessId: 'gemini-cli' },
      ]);
      await office.start();
      const once = await readFile(join(office.dataDir, 'global', 'agent-types.json'), 'utf8');

      // Act
      await restart();
      const twice = await readFile(join(office.dataDir, 'global', 'agent-types.json'), 'utf8');

      // Assert
      expect(twice).toBe(once);
    });
  });

  it('runs a task whose agent asked permission while its model was set, once answered', async () => {
    // Arrange
    await office.start();
    const harness = valueIn(
      await office.run('harnesses.create', fakeHarness('Fake', { FAKE_ACP_ASK_ON_MODEL: '1' })),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      z.object({ departments: z.tuple([z.object({ id: z.string() })]) }),
    );
    const staffId = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: departments[0].id,
        agentTypeId: 'software-engineer',
        name: 'Ada',
        modelId: 'smart',
      }),
      created,
    ).id;
    const taskId = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt: 'hello there',
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      z.object({ task: z.object({ id: z.string() }) }),
    ).task.id;
    const taskNow = async () => (await office.snapshot()).tasks.find((task) => task.id === taskId);
    const cardId = await vi.waitFor(
      async () => {
        const card = (await taskNow())?.pendingPermission;
        expect(card).toBeDefined();
        return card!.id;
      },
      { timeout: 4_500, interval: 10 },
    );

    // Act
    await office.run('tasks.answer', { taskId, cardId, optionId: 'allow' });

    // Assert
    await vi.waitFor(async () => expect((await taskNow())?.status).toBe('idle'), {
      timeout: 4_500,
      interval: 10,
    });
    const replies = (await office.transcript(taskId)).filter((entry) => entry.kind === 'agent');
    expect(replies).toHaveLength(1);
  });
});
