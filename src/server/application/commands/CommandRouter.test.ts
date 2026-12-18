import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { PRESET_LEVELS } from '#shared/kernel/Autonomy';
import { DEFAULT_COMPACTION } from '#shared/kernel/Compaction';

import { aDeck, aDesign, aFloor, aHarness, aStaffMember, aTask } from '../../test/builders';
import { answerOracle, flush, testOffice } from '../../test/TestOffice';
import { aWav } from '../../test/wav';
import { CommandRouter } from './CommandRouter';

function routerFor(office: ReturnType<typeof testOffice>) {
  return new CommandRouter({
    floors: office.floorsService,
    designs: office.designs,
    deckExports: office.deckExports,
    staff: office.staffService,
    agentTypes: office.agentTypesService,
    harnesses: office.harnessesService,
    settings: office.settingsService,
    tasks: office.tasksService,
    files: office.filesService,
    terminals: office.terminals,
    browsers: office.browsers,
    testBrowserWatches: office.testBrowserWatches,
    chats: office.chats,
    rules: office.rules,
    repeats: office.repeats,
    automations: office.automations,
    notebook: office.notebook,
    skills: office.skills,
    floorLibrary: office.floorLibrary,
    skillAdvisor: office.skillAdvisor,
    folderSkills: office.folderSkills,
    skillSources: office.skillSources,
    temporaryStaff: office.temporaryStaff,
    runner: office.runner,
    notices: office.notices,
    review: office.review,
    rewind: office.rewind,
    lead: office.lead,
    interview: office.interview,
    playbooks: office.playbookLibrary,
    playbookRuns: office.playbooks,
    connectors: office.connectors,
    apps: office.apps,
    visitors: office.visitors,
    speech: office.speech,
    workshops: office.workshops,
  });
}

const notFound = (name: string, field: string) => ({ ok: false, failure: { name, [field]: 'nope' } });

describe('CommandRouter', () => {
  it('runs a command and answers with its value', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('floors.open', { path: '/work/billing' });

    // Assert
    expect(result).toEqual({
      ok: true,
      value: {
        id: 'f-1',
        name: 'billing',
        path: '/work/billing',
        departments: [],
        createdAt: '2026-12-11T10:00:00.000Z',
        interview: { state: 'pending' },
      },
    });
  });

  it('answers null when a command has no value', async () => {
    // Arrange
    const office = testOffice({ tasks: [aTask({ status: 'idle' })] });
    await office.tasksService.recover();
    const router = routerFor(office);

    // Act
    const result = await router.execute('tasks.close', { taskId: 'task-1' });

    // Assert
    expect(result).toEqual({ ok: true, value: null });
  });

  it('ships, keeps and drops review packets, and looks at the pull requests it follows', async () => {
    // Arrange
    const review = { since: '2026-12-11T10:00:00.000Z', summary: 'Done.', checks: [] };
    const office = testOffice({
      tasks: [
        aTask({ id: 'shipped', status: 'idle', review }),
        aTask({ id: 'kept', status: 'idle', review }),
        aTask({ id: 'dropped', status: 'idle', review }),
      ],
    });
    await office.tasksService.recover();
    const router = routerFor(office);

    // Act
    const results = [
      await router.execute('tasks.ship', { taskId: 'shipped', way: 'accept', picks: { 'README.md': 'task' } }),
      await router.execute('tasks.keep', { taskId: 'kept' }),
      await router.execute('tasks.drop', { taskId: 'dropped' }),
      await router.execute('reviews.follow', {}),
      await router.execute('tasks.ship', { taskId: 'shipped', way: 'sideways' }),
    ];

    // Assert
    expect({
      results: results.map((result) => result.ok),
      outcomes: office.journal.all().map((task) => task.outcome),
    }).toEqual({ results: [true, true, true, true, false], outcomes: ['delivered', 'kept', 'dropped'] });
  });

  it('keeps one attempt of a race, and previews and rewinds a task to a turn', async () => {
    // Arrange
    const review = { since: '2026-12-11T10:00:00.000Z', summary: 'Done.', checks: [] };
    const race = { id: 'race-1', of: 2 };
    const office = testOffice({
      tasks: [
        aTask({ id: 'one', status: 'idle', review, race: { ...race, attempt: 1 } }),
        aTask({ id: 'two', status: 'idle', staffId: 'staff-9', review, race: { ...race, attempt: 2 } }),
        aTask({
          id: 'back',
          status: 'idle',
          staffId: 'staff-9',
          checkpoints: [{ entryId: 'turn-1', at: review.since }],
        }),
      ],
    });
    await office.tasksService.recover();
    await office.checkpoints.take('back', '/work/orders-api', 'turn-1');
    office.checkpoints.differing = ['src/vat.ts'];
    const router = routerFor(office);

    // Act
    const results = [
      await router.execute('tasks.keepAttempt', { taskId: 'one' }),
      await router.execute('tasks.rewindPreview', { taskId: 'back', entryId: 'turn-1' }),
      await router.execute('tasks.rewind', { taskId: 'back', entryId: 'turn-1' }),
    ];

    // Assert
    expect({ results, two: office.journal.get('two')?.outcome }).toEqual({
      results: [
        { ok: true, value: null },
        { ok: true, value: { files: ['src/vat.ts'] } },
        { ok: true, value: null },
      ],
      two: 'dropped',
    });
  });

  it('inspects, installs, runs, asks, shows the page of, regrants, reinstalls and removes an app', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    office.appFolders.write(
      '/apps/notes',
      'APP.md',
      '---\nname: notes\ndescription: Notes.\npage: p.html\nlead: software-engineer\n---\n## Refresh\nRun: npm run notes',
    );
    office.appFolders.write('/apps/notes', 'p.html', '<p>hi</p>');
    office.appCommands.prints('v1');
    const router = routerFor(office);
    const grants = { page: true, lead: true, tools: false, automations: false, commands: ['refresh'] };

    // Act
    const inspected = await router.execute('apps.inspect', { folder: '/apps/notes' });
    const missing = await router.execute('apps.inspect', { folder: '/apps/none' });
    const installed = await router.execute('apps.install', { floorId: 'floor-1', folder: '/apps/notes', grants });
    const refused = await router.execute('apps.install', { floorId: 'floor-1', folder: '/apps/notes', grants });
    const appId = office.apps.list()[0]!.id;
    const results = [
      await router.execute('apps.run', { appId, command: 'refresh' }),
      await router.execute('apps.page', { appId }),
      await router.execute('apps.state', { appId, floorId: 'floor-1' }),
      await router.execute('apps.ask', { appId, request: 'Write them' }),
      await router.execute('apps.grant', { appId, grants: { ...grants, page: false } }),
      await router.execute('apps.reinstall', { appId }),
      await router.execute('apps.remove', { appId }),
    ];

    // Assert
    expect({ inspected, missing: missing.ok, installed, refused: refused.ok, results }).toEqual({
      inspected: {
        ok: true,
        value: {
          name: 'notes',
          title: 'notes',
          description: 'Notes.',
          page: 'p.html',
          lead: 'software-engineer',
          instructions: '',
          commands: [{ name: 'refresh', title: 'Refresh', run: 'npm run notes', state: false }],
        },
      },
      missing: false,
      installed: { ok: true, value: { id: appId } },
      refused: false,
      results: [
        { ok: true, value: { command: 'refresh', at: expect.any(String), by: 'you', ok: true, output: 'v1' } },
        { ok: true, value: '<p>hi</p>' },
        { ok: true, value: null },
        { ok: true, value: { taskId: expect.any(String) } },
        { ok: true, value: null },
        { ok: true, value: null },
        { ok: true, value: null },
      ],
    });
  });

  it('starts making an app, makes one global, and copies it to another floor', async () => {
    // Arrange
    const office = testOffice({ floors: [aFloor(), aFloor({ id: 'floor-2', name: 'web', path: '/work/web' })] });
    await office.tasksService.recover();
    office.appFolders.write('/apps/notes', 'APP.md', '---\nname: notes\ndescription: Notes.\n---\n## Refresh\nRun: x');
    office.appCommands.prints('web');
    const router = routerFor(office);
    const [app] = await office.apps.install('floor-1', '/apps/notes', {
      page: false,
      lead: false,
      tools: false,
      automations: false,
      commands: ['refresh'],
    });
    const appId = app?.id ?? '';

    // Act
    const creating = router.execute('apps.create', { floorId: 'floor-1', request: 'A board' });
    await answerOracle(office, 'type: software-engineer\nname: Board\nsplit: no');
    const created = await creating;
    const copied = await router.execute('apps.copy', { appId, floorId: 'floor-2' });
    const refused = await router.execute('apps.copy', { appId, floorId: 'floor-2' });
    await office.apps.remove(office.apps.list().find((each) => each.floorId === 'floor-2')?.id ?? '');
    const global = await router.execute('apps.setGlobal', { appId, global: true });
    const ran = await router.execute('apps.run', { appId, command: 'refresh', floorId: 'floor-2' });
    const hung = await router.execute('apps.setOnWall', { appId, floorId: 'floor-2', onWall: true });

    // Assert
    expect({ created, copied, refused: refused.ok, global, ran, hung }).toEqual({
      created: { ok: true, value: { taskId: expect.any(String) } },
      copied: { ok: true, value: { id: expect.any(String) } },
      refused: false,
      global: { ok: true, value: null },
      ran: { ok: true, value: expect.objectContaining({ output: 'web' }) },
      hung: { ok: true, value: null },
    });
  });

  it('gives a design’s pages, takes the user’s vote and feedback, and lets a design go', async () => {
    // Arrange
    const office = testOffice({ tasks: [aTask({ status: 'working' })], designs: [aDesign()] });
    await office.journal.load();
    await office.designs.load();
    const router = routerFor(office);

    // Act
    const results = [
      await router.execute('designs.pages', { designId: 'design-1' }),
      await router.execute('designs.vote', { designId: 'design-1', optionId: 'b', note: 'Fewer steps.' }),
      await router.execute('designs.feedback', {
        designId: 'design-1',
        text: 'Bigger.',
        optionId: 'b',
        screenId: 's2',
      }),
      await router.execute('designs.remove', { designId: 'design-1' }),
      await router.execute('designs.pages', { designId: 'design-1' }),
    ];

    // Assert
    expect({ results, queued: office.journal.get('task-1')?.queuedMessages.length }).toEqual({
      results: [
        {
          ok: true,
          value: [
            { key: 'a/s1', html: '<p>Cart</p>' },
            { key: 'b/s1', html: '<p>Cart B</p>' },
            { key: 'b/s2', html: '<p>Pay B</p>' },
          ],
        },
        { ok: true, value: null },
        { ok: true, value: null },
        { ok: true, value: null },
        { ok: false, failure: expect.objectContaining({ name: 'DesignNotFoundFailure' }) },
      ],
      queued: 2,
    });
  });

  it('exports a deck to a file, in English unless told', async () => {
    // Arrange
    const office = testOffice({ designs: [aDesign(), aDeck()] });
    await office.designs.load();
    const router = routerFor(office);

    // Act
    const [english, portuguese] = await Promise.all([
      router.execute('designs.export', { designId: 'deck-1', format: 'pptx' }),
      router.execute('designs.export', { designId: 'deck-1', format: 'html', language: 'pt' }),
    ]);

    // Assert
    const data = (result: typeof english) =>
      result.ok && typeof result.value === 'object' && result.value !== null && 'data' in result.value
        ? Buffer.from(String(result.value.data), 'base64').toString()
        : '';
    expect({ pptx: data(english), pt: data(portuguese).includes('lang="pt-PT"') }).toEqual({
      pptx: 'Plan: Checkout, Rollout, Risks & "gaps"',
      pt: true,
    });
  });

  it('switches whether a task finishes on its own', async () => {
    // Arrange
    const office = testOffice({ tasks: [aTask({ status: 'idle' })] });
    await office.journal.load();
    const router = routerFor(office);

    // Act
    const result = await router.execute('tasks.setFinishOnItsOwn', { taskId: 'task-1', on: true });

    // Assert
    expect({ result, on: office.journal.get('task-1')?.finishOnItsOwn }).toEqual({
      result: { ok: true, value: null },
      on: true,
    });
  });

  it('refuses a command it does not know', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('office.explode', {});

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: { name: 'UnknownCommandFailure', message: 'There is no command called office.explode.' },
    });
  });

  it('refuses input that does not match the command', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('tasks.send', { taskId: '', text: 4 });

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: {
        name: 'InvalidCommandFailure',
        message:
          'taskId: Too small: expected string to have >=1 characters; text: Invalid input: expected string, received number',
      },
    });
  });

  it('names the whole input when the body is not an object', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('tasks.stop', null);

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: { name: 'InvalidCommandFailure', message: 'input: Invalid input: expected object, received null' },
    });
  });

  it('wakes the runner after the settings change', async () => {
    // Arrange
    const office = testOffice();
    const pump = vi.spyOn(office.runner, 'pump');
    const router = routerFor(office);

    // Act
    const result = await router.execute('settings.update', { maxWorking: 5 });

    // Assert
    expect(result).toEqual({
      ok: true,
      value: {
        maxWorking: 5,
        autoHire: true,
        defaultRunMode: 'manual',
        officeHarnessId: 'claude-code',
        teamwork: 'share',
        finishOnItsOwn: true,
        compaction: DEFAULT_COMPACTION,
      },
    });
    expect(pump).toHaveBeenCalledTimes(1);
  });

  it('leaves the runner alone when the settings are refused', async () => {
    // Arrange
    const office = testOffice();
    const pump = vi.spyOn(office.runner, 'pump');
    const router = routerFor(office);

    // Act
    const result = await router.execute('settings.update', { maxWorking: -1 });

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: { name: 'InvalidSettingsFailure', reason: 'People working at once is between 1 and 20.' },
    });
    expect(pump).not.toHaveBeenCalled();
  });

  it.each([
    ['floors.rename', { floorId: 'nope', name: 'X' }, notFound('FloorNotFoundFailure', 'floorId')],
    ['floors.move', { floorId: 'nope', to: 0 }, notFound('FloorNotFoundFailure', 'floorId')],
    ['floors.close', { floorId: 'nope' }, notFound('FloorNotFoundFailure', 'floorId')],
    [
      'departments.update',
      { floorId: 'floor-1', departmentId: 'nope', name: 'X' },
      notFound('DepartmentNotFoundFailure', 'departmentId'),
    ],
    [
      'departments.remove',
      { floorId: 'floor-1', departmentId: 'nope' },
      notFound('DepartmentNotFoundFailure', 'departmentId'),
    ],
    [
      'staff.hire',
      { floorId: 'floor-1', departmentId: 'dep-1', agentTypeId: 'nope' },
      notFound('AgentTypeNotFoundFailure', 'agentTypeId'),
    ],
    ['staff.update', { staffId: 'nope', name: 'X' }, notFound('StaffNotFoundFailure', 'staffId')],
    ['staff.fire', { staffId: 'nope' }, notFound('StaffNotFoundFailure', 'staffId')],
    [
      'agentTypes.create',
      { title: '', harnessId: 'harness-1', defaultRunMode: 'plan' },
      {
        ok: false,
        failure: { name: 'InvalidAgentTypeFailure', reason: 'An agent type needs a title or instructions.' },
      },
    ],
    [
      'agentTypes.update',
      { agentTypeId: 'nope', title: 'X', harnessId: 'harness-1', defaultRunMode: 'plan' },
      notFound('AgentTypeNotFoundFailure', 'agentTypeId'),
    ],
    ['agentTypes.remove', { agentTypeId: 'nope' }, notFound('AgentTypeNotFoundFailure', 'agentTypeId')],
    [
      'harnesses.create',
      { name: '', command: 'x' },
      { ok: false, failure: { name: 'InvalidHarnessFailure', reason: 'A harness needs a name.' } },
    ],
    [
      'harnesses.update',
      { harnessId: 'nope', name: 'X', command: 'x' },
      notFound('HarnessNotFoundFailure', 'harnessId'),
    ],
    [
      'harnesses.setEnvironment',
      { harnessId: 'nope', env: { ANTHROPIC_BASE_URL: 'http://localhost:1337' } },
      notFound('HarnessNotFoundFailure', 'harnessId'),
    ],
    [
      'harnesses.setTierMap',
      { harnessId: 'nope', tierMap: { pro: 'opus' } },
      notFound('HarnessNotFoundFailure', 'harnessId'),
    ],
    [
      'harnesses.setCompaction',
      { harnessId: 'nope', compaction: { mode: 'off' } },
      notFound('HarnessNotFoundFailure', 'harnessId'),
    ],
    ['harnesses.remove', { harnessId: 'nope' }, notFound('HarnessNotFoundFailure', 'harnessId')],
    ['harnesses.probe', { harnessId: 'nope' }, notFound('HarnessNotFoundFailure', 'harnessId')],
    ['harnesses.authenticate', { harnessId: 'nope', methodId: 'm' }, notFound('HarnessNotFoundFailure', 'harnessId')],
    ['harnesses.signOut', { harnessId: 'nope' }, notFound('HarnessNotFoundFailure', 'harnessId')],
    [
      'tasks.create',
      { floorId: 'nope', prompt: 'hi', target: { kind: 'person', staffId: 'staff-1' } },
      notFound('FloorNotFoundFailure', 'floorId'),
    ],
    [
      'tasks.check',
      { floorId: 'nope', target: { kind: 'agentType', agentTypeId: 'software-engineer' } },
      notFound('FloorNotFoundFailure', 'floorId'),
    ],
    ['tasks.cancelStart', { startId: 'nope' }, { ok: true, value: false }],
    ['tasks.send', { taskId: 'nope', text: 'hi' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.answer', { taskId: 'nope', optionId: 'o' }, notFound('NoPendingPermissionFailure', 'taskId')],
    ['tasks.stop', { taskId: 'nope' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.interrupt', { taskId: 'nope' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.steer', { taskId: 'nope', text: 'hi' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.restart', { taskId: 'nope' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.prioritise', { taskId: 'nope' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.setRunMode', { taskId: 'nope', runMode: 'plan' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.setModel', { taskId: 'nope', modelId: 'm' }, notFound('TaskNotFoundFailure', 'taskId')],
    ['tasks.setEffort', { taskId: 'nope', effortId: 'high' }, notFound('TaskNotFoundFailure', 'taskId')],
  ])('routes %s to its service', async (name, body, expected) => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute(name, body);

    // Assert
    expect(result).toEqual(expected);
  });

  it('creates an agent type from its instructions alone, named by the office and on any harness', async () => {
    // Arrange
    const office = testOffice();
    const router = routerFor(office);

    // Act
    const creating = router.execute('agentTypes.create', {
      instructions: 'Keep the changelog.',
      defaultRunMode: 'plan',
    });
    await answerOracle(office, 'Title: Changelog keeper\nDescription: Keeps the changelog.');
    const created = await creating;
    const [types] = await office.agentTypes.list();
    const last = types?.at(-1);

    // Assert
    expect({ ok: created.ok, title: last?.title, anyHarness: last !== undefined && !('harnessId' in last) }).toEqual({
      ok: true,
      title: 'Changelog keeper',
      anyHarness: true,
    });
  });

  it('answers tasks.create with the task, how it found its person and the other leads', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    const router = routerFor(office);

    // Act
    const result = await router.execute('tasks.create', {
      floorId: 'floor-1',
      prompt: 'Fix it',
      target: { kind: 'person', staffId: 'staff-1' },
    });

    // Assert
    expect(result).toEqual({
      ok: true,
      value: {
        task: expect.objectContaining({ id: 'task-1', staffId: 'staff-1' }),
        outcome: 'assigned',
        staffName: 'Rita',
        also: [],
        notStarted: [],
      },
    });
  });

  it('answers tasks.check with what staffing would do', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('tasks.check', {
      floorId: 'floor-1',
      target: { kind: 'person', staffId: 'staff-1' },
    });

    // Assert
    expect(result).toEqual({
      ok: true,
      value: {
        agentTypeId: 'software-engineer',
        decision: { kind: 'assign', staffId: 'staff-1', staffName: 'Rita' },
        ofType: 1,
        ofTypeWorking: 0,
        peopleWorking: 0,
        limit: 4,
      },
    });
  });

  it('routes departments.add to the floors service', async () => {
    // Arrange
    const router = routerFor(testOffice());

    // Act
    const result = await router.execute('departments.add', { floorId: 'floor-1', name: 'Design' });

    // Assert
    expect(result).toEqual({
      ok: true,
      value: {
        id: 'floor-1',
        name: 'orders-api',
        path: '/work/orders-api',
        departments: [
          { id: 'dep-1', name: 'Engineering', color: 'violet', defaultAgentTypeId: 'software-engineer' },
          { id: 'f-1', name: 'Design', color: 'emerald' },
        ],
        createdAt: '2026-12-11T10:00:00.000Z',
      },
    });
  });

  it('marks notices read, all of them, and clears the read ones', async () => {
    // Arrange
    const office = testOffice();
    office.notices.publish({
      type: 'notice',
      notice: { kind: 'released', name: 'Rita', agentTypeId: 'software-engineer' },
    });
    office.notices.publish({
      type: 'notice',
      notice: { kind: 'released', name: 'Ana', agentTypeId: 'software-engineer' },
    });
    const router = routerFor(office);

    // Act
    const marked = await router.execute('notices.markRead', { ids: ['n-1'] });
    const cleared = await router.execute('notices.clearRead', {});
    const all = await router.execute('notices.markAllRead', {});

    // Assert
    expect({ marked, cleared, all, notices: office.notices.list() }).toEqual({
      marked: { ok: true, value: null },
      cleared: { ok: true, value: null },
      all: { ok: true, value: null },
      notices: [expect.objectContaining({ id: 'n-2', name: 'Ana', read: true })],
    });
  });

  it("sets a floor's staffing, fires the lounge and moves a department's people", async () => {
    // Arrange
    const office = testOffice({
      floors: [
        aFloor({
          departments: [
            { id: 'dep-1', name: 'Engineering', color: 'violet' },
            { id: 'dep-2', name: 'Quality', color: 'teal' },
          ],
        }),
      ],
      staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Ana', departmentId: 'dep-2' })],
    });
    const router = routerFor(office);

    // Act
    const staffing = await router.execute('floors.setStaffing', { floorId: 'floor-1', release: false });
    const moved = await router.execute('departments.remove', {
      floorId: 'floor-1',
      departmentId: 'dep-2',
      moveTo: 'dep-1',
    });
    const lounge = await router.execute('staff.fireLounge', { floorId: 'floor-1', staffIds: ['staff-2'] });

    // Assert
    expect({ staffing, moved: moved.ok, lounge, left: office.staff.all().map((m) => m.id) }).toEqual({
      staffing: { ok: true, value: expect.objectContaining({ staffing: { release: false } }) },
      moved: true,
      lounge: { ok: true, value: { fired: ['staff-2'], kept: [] } },
      left: ['staff-1'],
    });
  });

  it('opens a file in this computer’s program for it, or says why not', async () => {
    // Arrange
    const office = testOffice();
    const router = routerFor(office);

    // Act
    const missing = await router.execute('files.open', { floorId: 'floor-1', workspaceId: 'floor', path: 'x' });

    // Assert
    expect(missing).toEqual({ ok: false, failure: { name: 'FileNotFoundFailure', path: '' } });
  });

  it('creates, writes, renames and removes files in a workspace', async () => {
    // Arrange
    const folder = await mkdtemp(join(tmpdir(), 'xp-router-files-'));
    const router = routerFor(testOffice({ floors: [aFloor({ path: folder })] }));
    const at = (path: string) => ({ floorId: 'floor-1', workspaceId: 'floor', path });

    // Act
    const results = [
      await router.execute('files.create', { ...at('notes.md'), kind: 'file' }),
      await router.execute('files.create', { ...at('old'), kind: 'folder' }),
      await router.execute('files.write', { ...at('notes.md'), text: '# Notes' }),
      await router.execute('files.rename', { ...at('notes.md'), to: 'plan.md' }),
      await router.execute('files.remove', at('old')),
    ];
    const left = await readdir(folder);
    await rm(folder, { recursive: true, force: true });

    // Assert
    expect({ ok: results.map((result) => result.ok), left }).toEqual({
      ok: [true, true, true, true, true],
      left: ['plan.md'],
    });
  });

  describe('terminals', () => {
    it('opens a shell for the user, types into it, resizes it and closes it', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const opened = await router.execute('terminals.open', { floorId: 'floor-1', cols: 90, rows: 20 });
      const written = await router.execute('terminals.write', { tabId: 'tab-1', data: 'ls\r' });
      const resized = await router.execute('terminals.resize', { tabId: 'tab-1', cols: 120, rows: 40 });
      const closed = await router.execute('terminals.close', { tabId: 'tab-1' });

      // Assert
      expect({
        opened,
        results: [written, resized, closed],
        pty: [office.ptys.last.options, office.ptys.last.written, office.ptys.last.sizes, office.ptys.last.killed],
      }).toEqual({
        opened: { ok: true, value: expect.objectContaining({ id: 'tab-1', openedBy: { kind: 'you' } }) },
        results: [
          { ok: true, value: null },
          { ok: true, value: null },
          { ok: true, value: null },
        ],
        pty: [{ cwd: '/work/orders-api', cols: 90, rows: 20 }, ['ls\r'], [[120, 40]], true],
      });
    });

    it('opens a shell at the usual height when none is given', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      await router.execute('terminals.open', { floorId: 'floor-1', cols: 90 });

      // Assert
      expect(office.ptys.last.options).toEqual({ cwd: '/work/orders-api', cols: 90, rows: 30 });
    });

    it('closes a floor’s shells with the floor, and keeps them when it stays open', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await router.execute('terminals.open', { floorId: 'floor-1' });
      await router.execute('floors.close', { floorId: 'nope' });
      const kept = office.terminals.list().length;

      // Act
      const closed = await router.execute('floors.close', { floorId: 'floor-1' });

      // Assert
      expect([kept, closed.ok, office.terminals.list(), office.ptys.last.killed]).toEqual([1, true, [], true]);
    });

    it('says when a tab is gone', async () => {
      // Arrange
      const router = routerFor(testOffice());

      // Act
      const result = await router.execute('terminals.write', { tabId: 'nope', data: 'x' });

      // Assert
      expect(result).toEqual(notFound('TerminalNotFoundFailure', 'tabId'));
    });
  });

  describe('browser', () => {
    it('watches a task’s test browser and stops', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const watched = await router.execute('tasks.watchBrowser', { taskId: 'task-1', width: 640, height: 480 });
      const watching = office.testBrowsers.watching.has('task-1');
      const unwatched = await router.execute('tasks.unwatchBrowser', { taskId: 'task-1' });

      // Assert
      expect([watched.ok, watching, unwatched.ok, office.testBrowsers.watching.has('task-1')]).toEqual([
        true,
        true,
        true,
        false,
      ]);
    });

    it('opens a tab for the user and drives it', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const opened = await router.execute('browser.open', { floorId: 'floor-1', url: 'localhost:3000' });
      const results = [
        await router.execute('browser.navigate', { tabId: 'web-1', url: 'example.com' }),
        await router.execute('browser.back', { tabId: 'web-1' }),
        await router.execute('browser.forward', { tabId: 'web-1' }),
        await router.execute('browser.reload', { tabId: 'web-1' }),
        await router.execute('browser.input', { tabId: 'web-1', input: { kind: 'text', text: 'Ada' } }),
        await router.execute('browser.watch', { tabId: 'web-1', width: 800, height: 600 }),
        await router.execute('browser.unwatch', { tabId: 'web-1' }),
        await router.execute('browser.close', { tabId: 'web-1' }),
      ];

      // Assert
      expect({
        opened,
        results: results.map((result) => result.ok),
        calls: office.browserEngines.page().calls,
      }).toEqual({
        opened: { ok: true, value: expect.objectContaining({ id: 'web-1', url: 'http://localhost:3000' }) },
        results: [true, true, true, true, true, true, true, true],
        calls: ['navigate https://example.com', 'back', 'forward', 'reload', 'input text', 'watch 800x600', 'unwatch'],
      });
    });

    it('closes a floor’s browser with the floor', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await router.execute('browser.open', { floorId: 'floor-1' });

      // Act
      await router.execute('floors.close', { floorId: 'floor-1' });

      // Assert
      expect([office.browsers.list(), office.browserEngines.forgotten]).toEqual([[], ['/data/browsers/floor-1']]);
    });

    it('refuses input that is not a page event', async () => {
      // Arrange
      const router = routerFor(testOffice());

      // Act
      const result = await router.execute('browser.input', { tabId: 'web-1', input: { kind: 'touch' } });

      // Assert
      expect(result).toEqual(
        expect.objectContaining({ ok: false, failure: expect.objectContaining({ name: 'InvalidCommandFailure' }) }),
      );
    });
  });
  describe('floor chats', () => {
    it('starts a chat, sends to it, stops it and deletes it', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const started = await router.execute('chats.start', { floorId: 'floor-1', text: 'Ideas for the API?' });
      const stopped = await router.execute('chats.stop', { chatId: 'chat-1' });
      await flush();
      const sent = await router.execute('chats.send', { chatId: 'chat-1', text: 'And caching?' });
      const deleted = await router.execute('chats.delete', { chatId: 'chat-1' });

      // Assert
      expect({
        results: [started, stopped, sent, deleted],
        prompts: office.runtime.sessions[0]?.prompts,
        chats: office.chats.list(),
      }).toEqual({
        results: [
          { ok: true, value: { id: 'chat-1' } },
          { ok: true, value: null },
          { ok: true, value: null },
          { ok: true, value: null },
        ],
        prompts: ['Ideas for the API?', 'And caching?'],
        chats: [],
      });
    });

    it('starts a chat with someone on the floor, about their work', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      await router.execute('chats.start', { floorId: 'floor-1', text: 'What are you on?', staffId: 'staff-1' });

      // Assert
      expect(office.chats.list()[0]?.staffId).toBe('staff-1');
    });

    it('says why a chat could not start', async () => {
      // Arrange
      const router = routerFor(testOffice());

      // Act
      const result = await router.execute('chats.start', { floorId: 'nope', text: 'Hi' });

      // Assert
      expect(result).toEqual(notFound('FloorNotFoundFailure', 'floorId'));
    });

    it('deletes a floor’s chats when it closes', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await router.execute('chats.start', { floorId: 'floor-1', text: 'Hi' });

      // Act
      await router.execute('floors.close', { floorId: 'floor-1' });

      // Assert
      expect(office.chats.list()).toEqual([]);
    });
  });
  describe('skills', () => {
    it('adds, changes and removes a library skill', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      const text = '---\nname: review\ndescription: Reviews code\n---\nRead the diff.';

      // Act
      const results = [
        await router.execute('skills.add', { text }),
        await router.execute('skills.add', { text: 'no frontmatter' }),
        await router.execute('skills.update', { skillId: 'review', text: text.replace('Read', 'Study') }),
        await router.execute('skills.remove', { skillId: 'review' }),
        await router.execute('skills.remove', { skillId: 'review' }),
      ];

      // Assert
      expect({
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        left: office.skills.list(),
      }).toEqual({
        results: [{ id: 'review' }, 'InvalidSkillFailure', null, null, 'SkillNotFoundFailure'],
        left: [],
      });
    });
  });
  describe('a floor’s library', () => {
    it('adds a type and a skill on one floor, copies the type to another, and removes them floor by floor', async () => {
      // Arrange
      const office = testOffice({
        staff: [],
        floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
      });
      const router = routerFor(office);
      const text = '---\nname: review\ndescription: Reviews code\n---\nRead the diff.';

      // Act
      const created = await router.execute('agentTypes.create', {
        title: 'Reviewer',
        harnessId: 'harness-1',
        defaultRunMode: 'plan',
        skills: ['review'],
        floorId: 'floor-1',
      });
      const added = await router.execute('skills.add', { text, floorId: 'floor-1' });
      const typeId =
        created.ok && typeof created.value === 'object' && created.value && 'id' in created.value
          ? String(created.value.id)
          : '';
      const copied = await router.execute('agentTypes.copy', { agentTypeId: typeId, floorId: 'floor-2' });
      const removed = [
        await router.execute('skills.remove', { skillId: 'review', floorId: 'floor-1' }),
        await router.execute('agentTypes.remove', { agentTypeId: typeId, floorId: 'floor-1' }),
        await router.execute('agentTypes.copy', { agentTypeId: 'gone', floorId: 'floor-2' }),
      ];

      // Assert
      const [types] = await office.agentTypes.list();
      expect({
        added: added.ok,
        copied: copied.ok,
        removed: removed.map((result) => (result.ok ? null : result.failure.name)),
        types: types?.filter((type) => !type.builtIn).map((type) => type.floorId),
        skill: office.skills.get('review')?.floors,
      }).toEqual({
        added: true,
        copied: true,
        removed: [null, null, 'AgentTypeNotFoundFailure'],
        types: ['floor-2'],
        skill: ['floor-2'],
      });
    });
  });
  describe('workshops', () => {
    it('starts, talks to, stops, saves and closes workshops', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const started = await router.execute('workshops.start', {
        kind: 'skill',
        text: 'A lint skill',
        floorId: 'floor-1',
      });
      const changing = await router.execute('workshops.start', { kind: 'skill', text: 'Shorter', targetId: 'gone' });
      office.workshopFolders.files.set(
        '/workshops/workshop-1/SKILL.md',
        '---\nname: lint\ndescription: Lints\n---\nRun.',
      );
      const stopped = await router.execute('workshops.stop', { workshopId: 'workshop-1' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      const sent = await router.execute('workshops.send', { workshopId: 'workshop-1', text: 'Thanks' });
      office.runtime.lastSession.finishTurn();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const saved = await router.execute('workshops.save', { workshopId: 'workshop-1' });
      await router.execute('workshops.start', { kind: 'rule', text: 'No force push' });
      const closed = await router.execute('workshops.close', { workshopId: 'workshop-2' });

      // Assert
      expect({
        started: started.ok ? started.value : null,
        changing: changing.ok ? null : changing.failure.name,
        results: [stopped.ok, sent.ok, closed.ok],
        saved: saved.ok ? saved.value : saved.failure.name,
        floors: office.skills.get('lint')?.floors,
      }).toEqual({
        started: { id: 'workshop-1' },
        changing: 'SkillNotFoundFailure',
        results: [true, true, true],
        saved: { id: 'lint' },
        floors: ['floor-1'],
      });
    });

    it("answers a workshop agent's question, and refuses an answer it did not ask for", async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await router.execute('workshops.start', { kind: 'skill', text: 'A lint skill' });
      const picked = office.runtime.lastSession.requestPermission({
        id: 'q',
        title: 'Which linter?',
        question: true,
        options: [{ id: 'choice:0', name: 'Biome', kind: 'allow_once' }],
      });

      // Act
      const wrong = await router.execute('workshops.answer', { workshopId: 'workshop-1', optionId: 'choice:9' });
      const answered = await router.execute('workshops.answer', { workshopId: 'workshop-1', optionId: 'choice:0' });

      // Assert
      expect({
        wrong: wrong.ok ? null : wrong.failure.name,
        answered: answered.ok,
        picked: await picked,
      }).toEqual({
        wrong: 'WorkshopQuestionFailure',
        answered: true,
        picked: { outcome: 'selected', optionId: 'choice:0' },
      });
    });
  });

  describe('skill files and copies', () => {
    it('reads a file of a skill’s folder and gives a skill to another floor', async () => {
      // Arrange
      const office = testOffice({
        floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
      });
      const router = routerFor(office);
      office.skills.add('---\nname: lint\ndescription: Lints\n---\nRun it.', 'floor-1', [
        { path: 'run.sh', text: 'echo' },
      ]);

      // Act
      const file = await router.execute('skills.file', { skillId: 'lint', path: 'run.sh' });
      const missing = await router.execute('skills.file', { skillId: 'lint', path: 'nope.sh' });
      const copied = await router.execute('skills.copy', { skillId: 'lint', floorId: 'floor-2' });

      // Assert
      expect({
        file: file.ok ? file.value : null,
        missing: missing.ok ? null : missing.failure.name,
        copied: copied.ok,
        floors: office.skills.get('lint')?.floors,
      }).toEqual({
        file: { text: 'echo' },
        missing: 'SkillNotFoundFailure',
        copied: true,
        floors: ['floor-1', 'floor-2'],
      });
    });
  });

  describe('agent type manifests', () => {
    it('saves an AGENT.md and answers the type’s id, or says why it does not read', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      const text = ['---', 'title: Reviewer', 'harness: harness-1', 'run-mode: plan', '---', '', 'Read.'].join('\n');

      // Act
      const saved = await router.execute('agentTypes.saveManifest', { text, floorId: 'floor-1' });
      const refused = await router.execute('agentTypes.saveManifest', {
        text: 'Read.',
        agentTypeId: 'software-engineer',
      });

      // Assert
      expect({
        saved: saved.ok ? saved.value : saved.failure.name,
        refused: refused.ok ? null : refused.failure.name,
      }).toEqual({ saved: { id: 'type-1' }, refused: 'InvalidAgentTypeFailure' });
    });
  });

  describe('preferences', () => {
    it('keeps a preference, and refuses a key it does not know', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const kept = await router.execute('preferences.set', { key: 'floorLook', value: 'board' });
      const refused = await router.execute('preferences.set', { key: 'nope', value: 'x' });

      // Assert
      expect({
        kept,
        refused: refused.ok ? null : refused.failure.name,
        preferences: office.settingsService.current().preferences,
      }).toEqual({
        kept: { ok: true, value: null },
        refused: 'InvalidCommandFailure',
        preferences: { floorLook: 'board' },
      });
    });
  });

  describe('harness sign-in', () => {
    it('says who a harness is signed in as, and signs one harness or all of them out', async () => {
      // Arrange
      const probe = {
        agentName: 'Fake agent',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        probedAt: '2026-12-12T10:00:00.000Z',
      };
      const office = testOffice({ harnesses: [aHarness({ probe })] });
      office.runtime.signIns['harness-1'] = Ok({ state: 'signedIn', accounts: [], canSignOut: true });
      const router = routerFor(office);

      // Act
      const status = await router.execute('harnesses.signIns', {});
      const all = await router.execute('harnesses.signOut', {});
      const one = await router.execute('harnesses.signOut', { harnessId: 'harness-1' });

      // Assert
      expect({ status, all, one }).toEqual({
        status: { ok: true, value: [{ harnessId: 'harness-1', state: 'signedIn', accounts: [], canSignOut: true }] },
        all: { ok: true, value: { signedOut: ['harness-1'], failed: [] } },
        one: { ok: true, value: { signedOut: ['harness-1'], failed: [] } },
      });
    });
  });

  describe('skills-only tasks', () => {
    const skill = (id: string) => `---\nname: ${id}\ndescription: Does ${id}\n---\nDo it.`;

    it('writes a type for the task, hires its person into Temporary even without auto-hire, and lets both go on close', async () => {
      // Arrange
      const office = testOffice({ staff: [], settings: { autoHire: false } });
      office.skills.add(skill('review'));
      const router = routerFor(office);

      // Act
      const created = await router.execute('tasks.create', {
        floorId: 'floor-1',
        prompt: 'Review the change',
        target: { kind: 'skills', skillIds: ['review'] },
      });
      const hired = office.staff.all().map((member) => [member.agentTypeId, member.departmentId]);
      const department = (await office.floors.get('floor-1'))[0]?.departments.at(-1)?.name;
      const taskId = office.journal.all()[0]!.id;
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();
      await router.execute('tasks.close', { taskId });

      // Assert
      expect({
        created: created.ok,
        hired: hired.map(([type]) => type),
        department,
        typesAfter: office.agentTypes.all().map((type) => type.id),
        staffAfter: office.staff.all(),
      }).toEqual({
        created: true,
        hired: ['task-tmp1'],
        department: 'Temporary',
        typesAfter: ['software-engineer'],
        staffAfter: [],
      });
    });

    it('refuses skills the library lacks, and takes the type away when the task cannot start', async () => {
      // Arrange
      const office = testOffice({ staff: [] });
      office.skills.add(skill('review'));
      const router = routerFor(office);

      // Act
      const missing = await router.execute('tasks.create', {
        floorId: 'floor-1',
        prompt: 'x',
        target: { kind: 'skills', skillIds: ['gone'] },
      });
      const noFloor = await router.execute('tasks.create', {
        floorId: 'nope',
        prompt: 'x',
        target: { kind: 'skills', skillIds: ['review'] },
      });

      // Assert
      expect({
        missing: missing.ok ? undefined : missing.failure.name,
        noFloor: noFloor.ok ? undefined : noFloor.failure.name,
        types: office.agentTypes.all().map((type) => type.id),
      }).toEqual({ missing: 'SkillNotFoundFailure', noFloor: 'FloorNotFoundFailure', types: ['software-engineer'] });
    });
  });
  describe('folder skills', () => {
    it('lists the skills a floor’s folder keeps, or says the floor is not there', async () => {
      // Arrange
      const router = routerFor(testOffice({ floors: [aFloor({ path: '/nowhere/cubo-test' })] }));

      // Act
      const listed = await router.execute('skills.folder', { floorId: 'floor-1' });
      const missing = await router.execute('skills.folder', { floorId: 'nope' });

      // Assert
      expect({
        listed: listed.ok ? listed.value : undefined,
        missing: missing.ok ? undefined : missing.failure.name,
      }).toEqual({ listed: { skills: [] }, missing: 'FloorNotFoundFailure' });
    });

    it('lists the agents a floor’s folder defines, or says the floor is not there', async () => {
      // Arrange
      const router = routerFor(testOffice({ floors: [aFloor({ path: '/nowhere/cubo-test' })] }));

      // Act
      const listed = await router.execute('agentTypes.folder', { floorId: 'floor-1' });
      const missing = await router.execute('agentTypes.folder', { floorId: 'nope' });

      // Assert
      expect({
        listed: listed.ok ? listed.value : undefined,
        missing: missing.ok ? undefined : missing.failure.name,
      }).toEqual({ listed: { agentTypes: [] }, missing: 'FloorNotFoundFailure' });
    });
  });
  describe('skill sources', () => {
    it('adds a source, browses it, installs a skill and removes the source, saying why when it cannot', async () => {
      // Arrange
      const office = testOffice();
      const repo = 'https://git.example/team/skills';
      office.sourceReader.repositories.set(repo, [
        { path: 'lint/SKILL.md', text: '---\nname: lint\ndescription: Lints\n---\n\nLint it.', files: 0 },
      ]);
      const router = routerFor(office);

      // Act
      const added = await router.execute('skillSources.add', { kind: 'git', url: repo });
      const invalid = await router.execute('skillSources.add', { kind: 'git', url: 'nope' });
      const browsed = await router.execute('skillSources.browse', { sourceId: 'src-1' });
      const unknown = await router.execute('skillSources.browse', { sourceId: 'nope' });
      const installed = await router.execute('skillSources.install', { sourceId: 'src-1', ref: 'lint/SKILL.md' });
      const removed = await router.execute('skillSources.remove', { sourceId: 'src-1' });

      // Assert
      expect({
        added: added.ok ? added.value : undefined,
        invalid: invalid.ok ? undefined : invalid.failure.name,
        browsed: browsed.ok ? browsed.value : undefined,
        unknown: unknown.ok ? undefined : unknown.failure.name,
        installed: installed.ok ? installed.value : undefined,
        removed: removed.ok,
      }).toEqual({
        added: { id: 'src-1' },
        invalid: 'InvalidSkillSourceFailure',
        browsed: {
          skills: [
            { name: 'lint', description: 'Lints', origin: 'lint', ref: 'lint/SKILL.md', files: 0, installed: false },
          ],
        },
        unknown: 'SkillSourceNotFoundFailure',
        installed: { id: 'lint' },
        removed: true,
      });
    });

    it('adds a registry on a floor, changes it, syncs it alone or with every other, and shows it in the snapshot', async () => {
      // Arrange
      const office = testOffice();
      const repo = 'https://git.example/team/skills';
      office.sourceReader.snapshots.set(`${repo}@v1`, {
        route: 'https',
        commit: 'abc1234',
        skills: [{ path: 'lint/SKILL.md', text: '---\nname: lint\ndescription: Lints\n---\n\nLint it.', files: [] }],
        agentTypes: [],
      });
      const router = routerFor(office);

      // Act
      await router.execute('skillSources.add', { kind: 'git', url: repo, name: 'Team', floorId: 'floor-1' });
      const updated = await router.execute('skillSources.update', { sourceId: 'src-1', ref: 'v1', syncAtStart: true });
      const missing = await router.execute('skillSources.update', { sourceId: 'nope', name: 'x' });
      const synced = await router.execute('skillSources.sync', { sourceId: 'src-1' });
      const all = await router.execute('skillSources.sync', {});

      // Assert
      expect({
        updated: updated.ok,
        missing: missing.ok ? undefined : missing.failure.name,
        synced: synced.ok ? synced.value : undefined,
        all: all.ok ? all.value : undefined,
        source: office.skillSources.list()[0],
        lint: office.skills.get('lint')?.registry,
      }).toEqual({
        updated: true,
        missing: 'SkillSourceNotFoundFailure',
        synced: {
          state: 'synced',
          at: office.clock.now(),
          route: 'https',
          commit: 'abc1234',
          skills: 1,
          agentTypes: 0,
        },
        all: { synced: 1 },
        source: {
          id: 'src-1',
          kind: 'git',
          url: repo,
          addedAt: office.clock.now(),
          name: 'Team',
          ref: 'v1',
          syncAtStart: true,
          floors: ['floor-1'],
          sync: {
            state: 'synced',
            at: office.clock.now(),
            route: 'https',
            commit: 'abc1234',
            skills: 1,
            agentTypes: 0,
          },
        },
        lint: 'src-1',
      });
    });
  });
  describe('skill suggestions', () => {
    it('suggests the library skills that fit a type, or says why it could not', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      office.skills.add('---\nname: review\ndescription: Reviews code\n---\nRead the diff.');

      // Act
      const suggesting = router.execute('skills.suggest', { title: 'Reviewer', description: 'Reviews' });
      await answerOracle(office, 'review');
      const suggested = await suggesting;
      const failing = router.execute('skills.suggest', { title: 'Reviewer' });
      await flush();
      office.oracleRuntime.lastSession.failTurn('rate limited');
      const failed = await failing;

      // Assert
      expect({
        suggested: suggested.ok ? suggested.value : undefined,
        failed: failed.ok ? undefined : failed.failure.name,
      }).toEqual({ suggested: { skillIds: ['review'] }, failed: 'OracleFailure' });
    });
  });
  describe('rules', () => {
    it('adds, changes, accepts and removes a rule', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await office.rules.add({ kind: 'instruction', title: 'Docs', text: 'Write docs.', suggested: true });

      // Act
      const results = [
        await router.execute('rules.add', {
          kind: 'limit',
          title: 'No secrets',
          text: '.env*',
          limitOn: 'path',
          floorId: 'floor-1',
        }),
        await router.execute('rules.update', { ruleId: 'rule-2', agentTypeId: 'software-engineer', floorId: null }),
        await router.execute('rules.accept', { ruleId: 'rule-1' }),
        await router.execute('rules.remove', { ruleId: 'rule-1' }),
        await router.execute('rules.remove', { ruleId: 'rule-1' }),
        await router.execute('rules.add', { kind: 'instruction', title: 'X', text: 'y', floorId: 'nope' }),
      ];

      // Assert
      expect({
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        own: office.rules
          .list()
          .filter((rule) => !rule.builtIn)
          .map((rule) => [rule.id, rule.floorId, rule.agentTypeId]),
      }).toEqual({
        results: [{ id: 'rule-2' }, null, null, null, 'RuleNotFoundFailure', 'FloorNotFoundFailure'],
        own: [['rule-2', undefined, 'software-engineer']],
      });
    });

    it('forgets a floor’s rules when it closes', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      await router.execute('rules.add', {
        kind: 'instruction',
        title: 'Tests',
        text: 'Write tests.',
        floorId: 'floor-1',
      });

      // Act
      await router.execute('floors.close', { floorId: 'floor-1' });

      // Assert
      expect(office.rules.list().filter((rule) => !rule.builtIn)).toEqual([]);
    });
  });

  describe('autonomy', () => {
    it('sets a floor’s dial to a preset or levels of your own', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      const levels = { ...PRESET_LEVELS.careful, edit: 'go' };

      // Act
      const preset = await router.execute('floors.setAutonomy', {
        floorId: 'floor-1',
        preset: 'autopilot',
        planFirst: true,
      });
      const [afterPreset] = await office.floors.get('floor-1');
      const custom = await router.execute('floors.setAutonomy', {
        floorId: 'floor-1',
        preset: 'custom',
        levels,
        planFirst: false,
      });
      const [afterCustom] = await office.floors.get('floor-1');
      const refused = await router.execute('floors.setAutonomy', {
        floorId: 'floor-1',
        preset: 'custom',
        planFirst: false,
      });

      // Assert
      expect({
        preset: preset.ok,
        afterPreset: afterPreset?.autonomy,
        custom: custom.ok,
        afterCustom: afterCustom?.autonomy,
        refused: refused.ok ? undefined : refused.failure.name,
      }).toEqual({
        preset: true,
        afterPreset: { preset: 'autopilot', levels: PRESET_LEVELS.autopilot, planFirst: true },
        custom: true,
        afterCustom: { preset: 'custom', levels, planFirst: false },
        refused: 'InvalidFloorFailure',
      });
    });

    it('puts every agent of a type on a preset of its own on a floor, and back on the floor’s dial', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const set = await router.execute('floors.setTypeDial', {
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        preset: 'balanced',
      });
      const [dialed] = await office.floors.get('floor-1');
      await router.execute('floors.setTypeDial', {
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        preset: null,
      });
      const [back] = await office.floors.get('floor-1');

      // Assert
      expect({ set: set.ok, dialed: dialed?.typeDials, back: back?.typeDials }).toEqual({
        set: true,
        dialed: { 'software-engineer': 'balanced' },
        back: undefined,
      });
    });

    it('moves a floor to another level of the lift', async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/two' })] });
      const router = routerFor(office);

      // Act
      const result = await router.execute('floors.move', { floorId: 'floor-2', to: 0 });

      // Assert
      const [floors] = await office.floorsService.list();
      expect({ result, order: floors?.map((floor) => floor.id) }).toEqual({
        result: { ok: true, value: null },
        order: ['floor-2', 'floor-1'],
      });
    });

    it('gives every agent of a type a model', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const result = await router.execute('agentTypes.setModel', {
        agentTypeId: 'software-engineer',
        model: 'tier:lite',
      });

      // Assert
      expect({ result, model: office.staff.all()[0]?.modelId }).toEqual({
        result: { ok: true, value: null },
        model: 'tier:lite',
      });
    });
  });

  describe('visitors', () => {
    it('looks at a floor’s door and moves a visitor in as a task', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      office.runtime.listings['harness-1'] = Ok({ sessions: [{ sessionId: 'outside-1' }], resumable: true });
      await office.tasksService.recover();

      // Act
      const looked = await router.execute('visitors.look', { floorId: 'floor-1', again: true });
      const moved = await router.execute('visitors.moveIn', {
        floorId: 'floor-1',
        sessionId: 'outside-1',
        agentTypeId: 'software-engineer',
      });

      // Assert
      expect({ looked, moved }).toEqual({
        looked: {
          ok: true,
          value: [{ sessionId: 'outside-1', floorId: 'floor-1', harnessId: 'harness-1', canMoveIn: true }],
        },
        moved: { ok: true, value: { taskId: expect.any(String) } },
      });
    });
  });

  describe('speech', () => {
    it('prepares the speech model and transcribes a recording', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);
      const audio = Buffer.from(aWav([1, 2])).toString('base64');

      // Act
      const prepared = await router.execute('speech.prepare', {});
      const heard = await router.execute('speech.transcribe', { audio, language: 'en' });
      const unread = await router.execute('speech.transcribe', { audio: 'bm90' });

      // Assert
      expect({ prepared, heard, unread }).toEqual({
        prepared: { ok: true, value: null },
        heard: { ok: true, value: { text: 'Hello office' } },
        unread: { ok: false, failure: { name: 'InvalidAudioFailure', why: 'format' } },
      });
    });
  });

  describe('the floor’s lead', () => {
    it('seats a person of the floor as its lead, and leaves the desk empty', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const seated = await router.execute('floors.setLead', { floorId: 'floor-1', staffId: 'staff-1' });
      const [led] = await office.floors.get('floor-1');
      const emptied = await router.execute('floors.setLead', { floorId: 'floor-1', staffId: null });
      const refused = await router.execute('floors.setLead', { floorId: 'floor-9', staffId: 'staff-1' });

      // Assert
      expect({
        seated: seated.ok,
        lead: led?.lead?.staffId,
        emptied: emptied.ok,
        refused: refused.ok ? undefined : refused.failure.name,
      }).toEqual({ seated: true, lead: 'staff-1', emptied: true, refused: 'FloorNotFoundFailure' });
    });
  });

  describe('the floor director', () => {
    it('hires a director of a type into the director’s office, and no second one', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const hired = await router.execute('floors.hireLead', { floorId: 'floor-1', agentTypeId: 'software-engineer' });
      const [floor] = await office.floors.get('floor-1');
      const again = await router.execute('floors.hireLead', { floorId: 'floor-1', agentTypeId: 'software-engineer' });

      // Assert
      expect({
        hired: hired.ok,
        seated: floor?.lead?.staffId !== 'staff-1' && floor?.lead !== undefined,
        office: floor?.departments.some((department) => department.director),
        again: again.ok ? undefined : again.failure.name,
      }).toEqual({ hired: true, seated: true, office: true, again: 'FloorHasLeadFailure' });
    });
  });

  describe('the onboarding interview', () => {
    it('reads a new floor’s folder, then proposes a team from the answers', async () => {
      // Arrange
      const folder = await mkdtemp(join(tmpdir(), 'interview-'));
      await writeFile(join(folder, 'README.md'), '# Shop');
      const office = testOffice({ floors: [aFloor({ path: folder })] });
      const router = routerFor(office);

      // Act
      const reading = router.execute('floors.interview', { floorId: 'floor-1' });
      await vi.waitFor(() => expect(office.oracleRuntime.sessions).toHaveLength(1));
      await answerOracle(office, 'found: A shop.\nquestion: Who uses it?');
      const read = await reading;
      const proposing = router.execute('floors.proposeTeam', {
        floorId: 'floor-1',
        found: 'A shop.',
        answers: [{ question: 'Who uses it?', answer: 'Clients' }],
      });
      await vi.waitFor(() => expect(office.oracleRuntime.sessions).toHaveLength(2));
      await answerOracle(office, 'hire: software-engineer | Build | Writes it\nautonomy: careful | Live');
      const proposed = await proposing;
      await rm(folder, { recursive: true });

      // Assert
      expect({ read, proposed }).toEqual({
        read: { ok: true, value: { found: 'A shop.', read: ['README.md'], questions: ['Who uses it?'] } },
        proposed: {
          ok: true,
          value: {
            hires: [{ agentTypeId: 'software-engineer', department: 'Build', reason: 'Writes it' }],
            autonomy: { preset: 'careful', reason: 'Live' },
          },
        },
      });
    });

    it('proposes the office’s own run mode when the model does not say how freely the floor works', async () => {
      // Arrange
      const office = testOffice({ settings: { defaultRunMode: 'yolo' } });
      const router = routerFor(office);

      // Act
      const proposing = router.execute('floors.proposeTeam', { floorId: 'floor-1', found: 'A shop.', answers: [] });
      await vi.waitFor(() => expect(office.oracleRuntime.sessions).toHaveLength(1));
      await answerOracle(office, 'hire: software-engineer | Build | Writes it');
      const proposed = await proposing;

      // Assert
      expect(proposed).toMatchObject({ ok: true, value: { autonomy: { preset: 'autopilot' } } });
    });

    it('lets a task on a floor set up from the interview install packages on its own when the office runs on autopilot', async () => {
      // Arrange
      const office = testOffice({ settings: { defaultRunMode: 'yolo' } });
      const router = routerFor(office);
      const proposing = router.execute('floors.proposeTeam', { floorId: 'floor-1', found: 'A shop.', answers: [] });
      await vi.waitFor(() => expect(office.oracleRuntime.sessions).toHaveLength(1));
      await answerOracle(office, 'hire: software-engineer | Build | Writes it');
      const proposed = await proposing;
      await router.execute('floors.setUp', { floorId: 'floor-1', team: proposed.ok ? proposed.value : undefined });
      await office.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Check a fresh install',
        target: { kind: 'person', staffId: 'staff-1' },
      });
      await flush();

      // Act
      const decision = office.runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'cd /tmp/cubo-fresh && npm install 2>&1 | grep -E "added|up to date|ERR!"',
        toolKind: 'execute',
        options: [
          { id: 'yes', name: 'Yes', kind: 'allow_once' },
          { id: 'no', name: 'No', kind: 'reject_once' },
        ],
      });
      await flush();

      // Assert
      expect({
        runMode: office.journal.get('task-1')?.runMode,
        status: office.journal.get('task-1')?.status,
        decision: await Promise.race([decision, flush().then(() => 'still asking')]),
      }).toEqual({ runMode: 'yolo', status: 'working', decision: { outcome: 'selected', optionId: 'yes' } });
    });

    it('sets a floor up from the team, skips the interview of another, and refuses a team without names', async () => {
      // Arrange
      const office = testOffice({ floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/billing' })] });
      const router = routerFor(office);
      const team = {
        hires: [{ agentTypeId: 'software-engineer', department: 'Build', reason: '' }],
        autonomy: { preset: 'careful', reason: '' },
      };

      // Act
      const setUp = await router.execute('floors.setUp', { floorId: 'floor-1', team, found: 'A shop.' });
      const skipped = await router.execute('floors.skipInterview', { floorId: 'floor-2' });
      const nameless = await router.execute('floors.setUp', {
        floorId: 'floor-1',
        team: { ...team, hires: [{ ...team.hires[0], department: '  ' }] },
      });

      // Assert
      expect({
        setUp,
        departments: office.floors.find('floor-1')?.departments.map((department) => department.name),
        skipped: office.floors.find('floor-2')?.interview?.state,
        ok: skipped.ok,
        nameless: nameless.ok ? undefined : nameless.failure.name,
      }).toEqual({
        setUp: { ok: true, value: {} },
        departments: ['Engineering', 'Build'],
        skipped: 'done',
        ok: true,
        nameless: 'InvalidCommandFailure',
      });
    });
  });

  describe('repeats', () => {
    it('pauses, runs now and stops a task’s repeat', async () => {
      // Arrange
      const repeat = { instruction: 'Check the inbox', everySeconds: 600, paused: false, runs: 0, quietRuns: 0 };
      const office = testOffice({ tasks: [aTask({ status: 'idle', sessionId: 'old', repeat })] });
      await office.tasksService.recover();
      const router = routerFor(office);

      // Act
      const results = [
        await router.execute('tasks.repeatPause', { taskId: 'task-1', paused: true }),
        await router.execute('tasks.repeatRunNow', { taskId: 'task-1' }),
        await router.execute('tasks.repeatStop', { taskId: 'task-1' }),
        await router.execute('tasks.repeatStop', { taskId: 'task-1' }),
      ];
      await flush();

      // Assert
      expect({
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        prompts: office.runtime.lastSession.prompts,
      }).toEqual({
        results: [null, null, null, 'InvalidRepeatFailure'],
        prompts: ['[Scheduled run 1] Check the inbox'],
      });
    });

    it('creates an automation, with or without a run mode, changes it, and refuses one that cannot be kept', async () => {
      // Arrange
      const office = testOffice();
      await office.tasksService.recover();
      const router = routerFor(office);
      const target = { kind: 'person', staffId: 'staff-1' } as const;

      // Act
      const created = await router.execute('automations.create', {
        floorId: 'floor-1',
        target,
        runMode: 'plan',
        instruction: 'Look at the issues',
        everySeconds: 3600,
      });
      const plain = await router.execute('automations.create', {
        floorId: 'floor-1',
        target,
        instruction: 'Look again',
        everySeconds: 600,
      });
      const refused = await router.execute('automations.create', {
        floorId: 'floor-1',
        target,
        instruction: 'Look',
        everySeconds: 5,
      });
      const [first] = office.journal.all();
      const updated = await router.execute('automations.update', {
        taskId: first!.id,
        instruction: 'Look at the pull requests',
        everySeconds: 1800,
        hours: { days: [1], from: 540, to: 1020 },
      });

      // Assert
      expect({
        results: [created, plain, refused, updated].map((result) => (result.ok ? result.value : result.failure.name)),
        repeats: office.journal
          .all()
          .map((task) => [task.runMode, task.repeat?.instruction, task.repeat?.everySeconds]),
      }).toEqual({
        results: [{ taskId: first!.id }, { taskId: expect.any(String) }, 'InvalidRepeatFailure', null],
        repeats: [
          ['plan', 'Look at the pull requests', 1800],
          [expect.anything(), 'Look again', 600],
        ],
      });
    });
  });

  describe('notebook', () => {
    it('adds, edits, keeps and drops entries, and starts the task that exports them', async () => {
      // Arrange
      const office = testOffice();
      await office.tasksService.recover();
      await office.journal.load();
      const router = routerFor(office);

      // Act
      const empty = await router.execute('notebook.export', { floorId: 'floor-1' });
      const results = [
        await router.execute('notebook.add', { floorId: 'floor-1', kind: 'decision', text: 'Cents.' }),
        await router.execute('notebook.update', { entryId: 'note-1', kind: 'gotcha', text: 'Cents, always.' }),
        await router.execute('notebook.keep', { entryId: 'note-1' }),
      ];
      const exporting = router.execute('notebook.export', { floorId: 'floor-1' });
      await answerOracle(office, 'type: software-engineer\nname: Export the notebook\nsplit: no');
      const exported = await exporting;
      const refused = await router.execute('notebook.export', { floorId: 'gone' });
      await router.execute('notebook.add', { floorId: 'floor-1', kind: 'link', text: 'x', paths: ['../x'] });
      const dropped = await router.execute('notebook.drop', { entryId: 'note-1' });
      await flush();

      // Assert
      expect({
        empty: empty.ok ? empty.value : empty.failure.name,
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        exported: exported.ok ? exported.value : exported.failure.name,
        refused: refused.ok ? refused.value : refused.failure.name,
        dropped: dropped.ok ? dropped.value : dropped.failure.name,
        left: office.notebook.list(),
        prompt: office.journal.all()[0]?.prompt,
      }).toEqual({
        empty: 'InvalidNotebookEntryFailure',
        results: [null, null, null],
        exported: { taskId: expect.any(String) },
        refused: 'InvalidNotebookEntryFailure',
        dropped: null,
        left: [],
        prompt: expect.stringContaining('- Gotcha: Cents, always.'),
      });
    });

    it('says when the export task cannot start', async () => {
      // Arrange
      const office = testOffice({ notebook: [] });
      await office.tasksService.recover();
      await office.notebook.add('floor-1', { kind: 'decision', text: 'Cents.' });
      await office.floors.remove('floor-1');
      const router = routerFor(office);

      // Act
      const result = await router.execute('notebook.export', { floorId: 'floor-1' });

      // Assert
      expect(result.ok ? result.value : result.failure.name).toBe('FloorNotFoundFailure');
    });
  });

  describe('playbooks', () => {
    const TEXT = '---\nname: quick\ndescription: Quick.\n---\n## Do\nWho: software-engineer\n\n## Approve\nWho: you\n';

    it('adds a playbook, changes it and removes it, refusing one that does not read', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const results = [
        await router.execute('playbooks.add', { text: TEXT }),
        await router.execute('playbooks.update', { playbookId: 'quick', text: TEXT.replace('Quick.', 'Fast.') }),
      ];
      const changed = office.playbookLibrary.get('quick')?.description;
      results.push(
        await router.execute('playbooks.update', { playbookId: 'quick', text: 'nothing' }),
        await router.execute('playbooks.remove', { playbookId: 'quick' }),
        await router.execute('playbooks.add', { text: 'nothing' }),
      );

      // Assert
      expect({
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        changed,
        left: office.playbookLibrary.list(),
      }).toEqual({
        results: [{ id: 'quick' }, null, 'InvalidPlaybookFailure', null, 'InvalidPlaybookFailure'],
        changed: 'Fast.',
        left: [],
      });
    });

    it('starts a task on a playbook, moves your step on and refuses to send back what is not stuck', async () => {
      // Arrange
      const office = testOffice({ reviews: true });
      await office.tasksService.recover();
      const router = routerFor(office);
      await router.execute('playbooks.add', { text: TEXT });

      // Act
      const created = await router.execute('tasks.create', {
        floorId: 'floor-1',
        prompt: 'Fix the bug',
        target: { kind: 'auto' },
        playbookId: 'quick',
      });
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();
      const atYou = office.journal.get('task-1')?.playbook?.state;
      const results = [
        await router.execute('tasks.playbookSendBack', { taskId: 'task-1' }),
        await router.execute('tasks.playbookMoveOn', { taskId: 'task-1' }),
      ];

      // Assert
      expect({
        created: created.ok,
        atYou,
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        state: office.journal.get('task-1')?.playbook?.state,
      }).toEqual({
        created: true,
        atYou: 'yourStep',
        results: ['InvalidTaskTransitionFailure', null],
        state: 'done',
      });
    });
  });

  describe('connections', () => {
    it('adds one with its sign-in, changes who may use it, signs out, looks again and removes it', async () => {
      // Arrange
      const office = testOffice();
      const router = routerFor(office);

      // Act
      const results = [
        await router.execute('connectors.add', {
          name: 'Tracker',
          kind: 'openapi',
          address: 'https://tracker.example.com/openapi.json',
          signIn: { kind: 'bearer' },
          writes: 'off',
          agentTypeIds: ['software-engineer'],
          secret: 'token',
        }),
        await router.execute('connectors.update', { connectorId: 'conn-1', writes: 'ask' }),
      ];
      const kept = office.connectorRecords.find('conn-1')?.agentTypeIds;
      results.push(
        await router.execute('connectors.update', { connectorId: 'conn-1', agentTypeIds: null }),
        await router.execute('connectors.signIn', { connectorId: 'conn-1', secret: null }),
        await router.execute('connectors.refresh', { connectorId: 'conn-1' }),
      );
      const signedOut = office.connectorSecrets.all();
      const open = office.connectorRecords.find('conn-1');
      results.push(
        await router.execute('connectors.remove', { connectorId: 'conn-1' }),
        await router.execute('connectors.refresh', { connectorId: 'conn-1' }),
        await router.execute('connectors.add', {
          name: '',
          kind: 'graphql',
          address: 'https://x.example.com',
          signIn: { kind: 'none' },
          writes: 'off',
        }),
      );

      // Assert
      expect({
        results: results.map((result) => (result.ok ? result.value : result.failure.name)),
        kept,
        signedOut,
        open: [open?.writes, open?.agentTypeIds],
        left: office.connectorRecords.all(),
      }).toEqual({
        results: [
          { id: 'conn-1' },
          null,
          null,
          null,
          null,
          null,
          'ConnectorNotFoundFailure',
          'InvalidConnectorFailure',
        ],
        kept: ['software-engineer'],
        signedOut: [],
        open: ['ask', undefined],
        left: [],
      });
    });
  });
});
