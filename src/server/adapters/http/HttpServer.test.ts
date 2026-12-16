import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';

import type { ServerEvent } from '#shared/contract/ServerEvent';

import { CommandRouter } from '../../application/commands/CommandRouter';
import { OfficeEventHub } from '../../application/events/OfficeEventHub';
import { OfficeQueries } from '../../application/OfficeQueries';
import { UsageQueries } from '../../application/UsageQueries';
import { DEFAULT_SETTINGS } from '../../domain/models/office/OfficeSettings';
import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../test/builders';
import { testOffice } from '../../test/TestOffice';
import type { McpEndpointOptions } from '../mcp/McpEndpoint';
import { NodeFolderBrowser } from '../system/NodeFolderBrowser';
import { createHttpServer, RAW_SANDBOX } from './HttpServer';
import { STORAGE_FALLBACK } from './SandboxedPage';

const TOKEN = 'test-token';
const AUTH = { authorization: `Bearer ${TOKEN}`, host: '127.0.0.1:4517' };

describe('HttpServer', () => {
  let folder: string;
  let app: FastifyInstance;
  let office: ReturnType<typeof testOffice>;
  let hub: OfficeEventHub;

  async function start(webRoot?: string, mcp?: McpEndpointOptions) {
    office = testOffice({ tasks: [aTask({ status: 'idle' })] });
    await office.tasksService.recover();
    const queries = new OfficeQueries(
      office.floorsService,
      office.staffService,
      office.agentTypesService,
      office.harnessesService,
      office.tasksService,
      office.settingsService,
      office.notices,
      office.terminals,
      office.browsers,
      office.chats,
      office.rules,
      office.acting,
      office.skills,
      office.skillSources,
    );
    hub = new OfficeEventHub(() => queries.snapshot(), 1);
    const router = new CommandRouter({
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
      repeats: office.repeats,
      automations: office.automations,
      notebook: office.notebook,
      skills: office.skills,
      floorLibrary: office.floorLibrary,
      skillAdvisor: office.skillAdvisor,
      folderSkills: office.folderSkills,
      skillSources: office.skillSources,
      temporaryStaff: office.temporaryStaff,
      rules: office.rules,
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
    app = await createHttpServer({
      router,
      queries,
      usage: new UsageQueries(office.usage, office.journal, office.slotWatch),
      tasks: office.tasksService,
      hub,
      folders: new NodeFolderBrowser({ home: folder, platform: 'linux' }),
      files: office.filesService,
      terminals: office.terminals,
      token: TOKEN,
      allowAnyHost: false,
      ...(webRoot ? { webRoot } : {}),
      ...(mcp ? { mcp } : {}),
    });
  }

  const snapshotView = () => ({
    floors: [aFloor()],
    staff: [aStaffMember()],
    agentTypes: [anAgentType()],
    harnesses: [aHarness()],
    tasks: [aTask({ status: 'idle' })],
    settings: DEFAULT_SETTINGS,
    notices: [],
    terminals: [],
    browserTabs: [],
    floorChats: [],
    rules: office.rules.list(),
    acting: [],
    leadLog: [],
    connectors: [],
    playbooks: [],
    skills: [],
    skillSources: [],
    notebook: [],
    apps: [],
    visitors: [],
    designs: [],
  });

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-http-'));
  });

  afterEach(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  });

  describe('mcp', () => {
    it('serves the office’s tools to an agent with its task’s key, without the office token', async () => {
      // Arrange
      await start(undefined, {
        taskFor: (token) => (token === 'task-key' ? 'task-1' : undefined),
        tools: async () => [],
      });

      // Act
      const response = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: '127.0.0.1:4517',
          authorization: 'Bearer task-key',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
        },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      });

      // Assert
      expect(response.statusCode).toBe(200);
    });
  });

  describe('terminals', () => {
    it('gives back what a tab printed, or 404 for a tab that is gone', async () => {
      // Arrange
      await start();
      await office.terminals.start('floor-1', { kind: 'you' });
      office.ptys.last.print('hello');
      const get = (url: string) => app.inject({ method: 'GET', url, headers: AUTH });

      // Act
      const history = await get('/api/terminals/tab-1/history');
      const missing = await get('/api/terminals/nope/history');

      // Assert
      expect([history.json(), missing.statusCode, missing.json()]).toEqual([
        { text: 'hello', seq: 1 },
        404,
        { name: 'TerminalNotFoundFailure', tabId: 'nope' },
      ]);
      office.terminals.shutdown();
    });
  });

  describe('files', () => {
    beforeEach(async () => {
      await start();
      await office.floors.save(aFloor({ path: folder }));
      await writeFile(join(folder, 'README.md'), '# Orders\n');
      await writeFile(join(folder, 'index.html'), '<h1>Hi</h1>');
      await writeFile(join(folder, '.env.example'), 'KEY=');
    });

    const get = (url: string, headers: Record<string, string> = {}) =>
      app.inject({ method: 'GET', url, headers: { ...AUTH, ...headers } });

    it('lists the floor’s workspaces and a folder, reads a file, and has no changes without git', async () => {
      // Act
      const workspaces = await get('/api/floors/floor-1/workspaces');
      const listing = await get('/api/floors/floor-1/workspaces/floor/list');
      const content = await get('/api/floors/floor-1/workspaces/floor/read?path=README.md');
      const changes = await get('/api/floors/floor-1/workspaces/floor/changes');
      const diff = await get('/api/floors/floor-1/workspaces/floor/diff?path=README.md');

      // Assert
      expect({
        workspaces: workspaces.json(),
        names: listing.json().entries.map((entry: { name: string }) => entry.name),
        content: content.json(),
        changes: changes.json(),
        diff: diff.json(),
      }).toEqual({
        workspaces: [{ id: 'floor', kind: 'floor', name: 'orders-api', path: folder }],
        names: ['.env.example', 'index.html', 'README.md'],
        content: { kind: 'text', text: '# Orders\n', size: 9 },
        changes: [],
        diff: { kind: 'none' },
      });
    });

    it("finds files in the floor's folder by name", async () => {
      // Act
      const response = await get('/api/floors/floor-1/find?q=index');

      // Assert
      expect(response.json()).toEqual({ paths: ['index.html'], truncated: false });
    });

    it('lists what a task changed', async () => {
      // Act
      const response = await get('/api/tasks/task-1/files');

      // Assert
      expect(response.json().workspaceId).toBe('floor');
    });

    it('shows a file of a task’s work as it is now', async () => {
      // Act
      const response = await get('/api/tasks/task-1/diff?path=README.md');

      // Assert
      expect(response.json()).toEqual({ kind: 'text', before: '', after: '# Orders\n' });
    });

    it.each([
      ['a path out of the workspace', '/api/floors/floor-1/workspaces/floor/read?path=../x', 400],
      ['a file that is not there', '/api/floors/floor-1/workspaces/floor/read?path=nope', 404],
      ['a floor that is not there', '/api/floors/nope/workspaces', 404],
      ['a workspace that is not there', '/api/floors/floor-1/workspaces/task-9/list', 404],
      ['a task that is not there', '/api/tasks/nope/files', 404],
      ['a task’s diff that is not there', '/api/tasks/nope/diff?path=README.md', 404],
    ])('answers %s with %s', async (_, url, status) => {
      // Act
      const response = await get(url);

      // Assert
      expect(response.statusCode).toBe(status);
    });

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'answers a folder the account may not list with 403 and its path',
      async () => {
        // Arrange
        await mkdir(join(folder, 'locked'));
        await chmod(join(folder, 'locked'), 0o000);

        // Act
        const response = await get('/api/floors/floor-1/workspaces/floor/list?path=locked');

        // Assert
        await chmod(join(folder, 'locked'), 0o755);
        expect({ status: response.statusCode, body: response.json() }).toEqual({
          status: 403,
          body: { name: 'FileNotReadableFailure', path: 'locked' },
        });
      },
    );

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'answers a file the account may not read with 403 and its path',
      async () => {
        // Arrange
        await chmod(join(folder, 'README.md'), 0o000);

        // Act
        const response = await get('/api/floors/floor-1/workspaces/floor/read?path=README.md');

        // Assert
        await chmod(join(folder, 'README.md'), 0o644);
        expect({ status: response.statusCode, body: response.json() }).toEqual({
          status: 403,
          body: { name: 'FileNotReadableFailure', path: 'README.md' },
        });
      },
    );

    it('reports a floor it cannot read', async () => {
      // Arrange
      office.floors.failOn('get', new StorageFailure('disk'));

      // Act
      const response = await get('/api/floors/floor-1/workspaces');

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 500,
        body: { name: 'StorageFailure', message: 'disk' },
      });
    });

    it('sends a raw file with the token in its path, part of it when asked', async () => {
      // Act
      const whole = await get(`/api/raw/${TOKEN}/floor-1/floor/README.md`, { authorization: '' });
      const part = await get(`/api/raw/${TOKEN}/floor-1/floor/README.md`, { authorization: '', range: 'bytes=2-7' });
      const dotfile = await get(`/api/raw/${TOKEN}/floor-1/floor/.env.example`, { authorization: '' });

      // Assert
      expect({
        whole: [
          whole.statusCode,
          whole.body,
          whole.headers['x-content-type-options'],
          whole.headers['content-security-policy'],
        ],
        part: [part.statusCode, part.body],
        dotfile: dotfile.body,
      }).toEqual({
        whole: [200, '# Orders\n', 'nosniff', undefined],
        part: [206, 'Orders'],
        dotfile: 'KEY=',
      });
    });

    it('sends a web page sandboxed, apart from the office', async () => {
      // Act
      const response = await get(`/api/raw/${TOKEN}/floor-1/floor/index.html`, { authorization: '' });

      // Assert
      expect({
        type: response.headers['content-type'],
        csp: response.headers['content-security-policy'],
        body: response.body,
      }).toEqual({
        type: 'text/html; charset=utf-8',
        csp: RAW_SANDBOX,
        body: `${STORAGE_FALLBACK}<h1>Hi</h1>`,
      });
    });

    it('refuses a raw file without the right token, and finds none that is not there', async () => {
      // Act
      const wrong = await get('/api/raw/wrong/floor-1/floor/README.md', { authorization: '' });
      const missing = await get(`/api/raw/${TOKEN}/floor-1/floor/nope.md`);

      // Assert
      expect([wrong.statusCode, missing.statusCode]).toEqual([401, 404]);
    });

    it('refuses a sandboxed page’s requests to the office', async () => {
      // Act
      const response = await get('/api/snapshot', { origin: 'null' });

      // Assert
      expect(response.statusCode).toBe(401);
    });
  });

  describe('api', () => {
    beforeEach(() => start());

    it('serves the office snapshot', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/api/snapshot', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({ status: 200, body: snapshotView() });
    });

    it('serves the token report for a period, this week when it cannot read the query, and the slots', async () => {
      // Arrange
      office.usage.record({
        floorId: 'floor-1',
        subject: { kind: 'task', id: 'task-1', title: 'Fix it' },
        tokens: { input: 1, output: 1, cachedRead: 0, cachedWrite: 0, total: 2 },
        warm: false,
      });
      const get = (url: string) => app.inject({ method: 'GET', url, headers: AUTH });

      // Act
      const month = (await get('/api/usage?period=month&floorId=floor-1')).json();
      const fallback = (await get('/api/usage?period=decade')).json();
      const slots = await get('/api/slots');

      // Assert
      expect({
        month: [month.period, month.total],
        fallback: [fallback.period, fallback.by],
        slots: [slots.statusCode, slots.json().slots],
      }).toEqual({ month: ['month', 2], fallback: ['week', 'day'], slots: [200, 4] });
    });

    it('reports a snapshot that cannot be read', async () => {
      // Arrange
      office.floors.failOn('list', new StorageFailure(new Error('disk')));

      // Act
      const response = await app.inject({ method: 'GET', url: '/api/snapshot', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 500,
        body: { name: 'StorageFailure', message: 'disk' },
      });
    });

    it('runs commands', async () => {
      // Act
      const response = await app.inject({
        method: 'POST',
        url: '/api/commands/floors.rename',
        headers: AUTH,
        payload: { floorId: 'floor-1', name: 'Orders' },
      });

      // Assert
      expect(response.json()).toEqual({ ok: true, value: { ...aFloor(), name: 'Orders' } });
    });

    it('runs commands sent without a body', async () => {
      // Act
      const response = await app.inject({ method: 'POST', url: '/api/commands/tasks.stop', headers: AUTH });

      // Assert
      expect(response.json()).toEqual({
        ok: false,
        failure: {
          name: 'InvalidCommandFailure',
          message: 'taskId: Invalid input: expected string, received undefined',
        },
      });
    });

    it('serves the transcript of a task', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/api/tasks/task-1/transcript', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({ status: 200, body: [] });
    });

    it('answers not found for the transcript of an unknown task', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/api/tasks/nope/transcript', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 404,
        body: { name: 'TaskNotFoundFailure', taskId: 'nope' },
      });
    });

    it('browses folders', async () => {
      // Arrange
      await mkdir(join(folder, 'project'));

      // Act
      const response = await app.inject({ method: 'GET', url: '/api/folders', headers: AUTH });

      // Assert
      expect(response.json()).toEqual({
        path: folder,
        parent: tmpdir(),
        roots: ['/'],
        folders: [{ name: 'project', path: join(folder, 'project') }],
      });
    });

    it('makes a new folder and lists it', async () => {
      // Act
      const response = await app.inject({
        method: 'POST',
        url: '/api/folders',
        headers: AUTH,
        payload: { path: folder, name: 'billing' },
      });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 200,
        body: { path: join(folder, 'billing'), parent: folder, roots: ['/'], folders: [] },
      });
    });

    it('answers why a new folder cannot be made', async () => {
      // Arrange
      await mkdir(join(folder, 'taken'));
      const missing = join(folder, 'missing');
      const attempts = [
        { path: folder, name: '..' },
        { path: folder, name: 'taken' },
        { path: missing, name: 'billing' },
        { name: 'billing' },
      ];

      // Act
      const responses = await Promise.all(
        attempts.map((payload) => app.inject({ method: 'POST', url: '/api/folders', headers: AUTH, payload })),
      );

      // Assert
      expect(responses.map((response) => ({ status: response.statusCode, body: response.json() }))).toEqual([
        { status: 400, body: { name: 'InvalidFolderNameFailure', folderName: '..' } },
        { status: 409, body: { name: 'FolderExistsFailure', path: join(folder, 'taken') } },
        { status: 404, body: { name: 'FolderNotFoundFailure', path: missing } },
        { status: 400, body: { name: 'InvalidRequestFailure' } },
      ]);
    });

    it('answers not found for a missing folder', async () => {
      // Arrange
      const missing = join(folder, 'missing');

      // Act
      const response = await app.inject({
        method: 'GET',
        url: `/api/folders?path=${encodeURIComponent(missing)}`,
        headers: AUTH,
      });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 404,
        body: { name: 'FolderNotFoundFailure', path: missing },
      });
    });

    it('refuses requests without the token', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/api/snapshot', headers: { host: '127.0.0.1:4517' } });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 401,
        body: { name: 'UnauthorizedFailure' },
      });
    });

    it('refuses requests for another host', async () => {
      // Act
      const response = await app.inject({
        method: 'GET',
        url: '/api/snapshot',
        headers: { ...AUTH, host: 'evil.test' },
      });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 421,
        body: { name: 'WrongHostFailure' },
      });
    });

    it('answers not found for unknown paths when there is no web app', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/somewhere', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 404,
        body: { name: 'NotFoundFailure' },
      });
    });

    it('streams a snapshot and then office events over the socket', async () => {
      // Arrange
      await app.ready();
      const received: ServerEvent[] = [];
      let resolveTwo: () => void = () => undefined;
      const twoEvents = new Promise<void>((resolve) => {
        resolveTwo = resolve;
      });
      const listen = (socket: WebSocket) =>
        socket.on('message', (data) => {
          received.push(JSON.parse(String(data)));
          if (received.length === 1) hub.publish({ type: 'task.changed', task: aTask() });
          if (received.length === 2) resolveTwo();
        });

      // Act
      const socket = await app.injectWS(
        `/api/events?token=${TOKEN}`,
        { headers: { host: '127.0.0.1:4517' } },
        { onInit: listen },
      );
      await twoEvents;
      socket.terminate();

      // Assert
      expect(received).toEqual([
        { type: 'snapshot', snapshot: snapshotView() },
        { type: 'tasks', tasks: [aTask()] },
      ]);
    });

    it('opens the socket quietly when the snapshot cannot be read', async () => {
      // Arrange
      await app.ready();
      office.floors.failOn('list', new StorageFailure(new Error('disk')));
      const socket = await app.injectWS(`/api/events?token=${TOKEN}`, { headers: { host: '127.0.0.1:4517' } });
      const received: ServerEvent[] = [];
      socket.on('message', (data) => received.push(JSON.parse(String(data))));
      const closed = new Promise((resolve) => socket.on('close', resolve));

      // Act
      hub.publish({ type: 'task.changed', task: aTask() });
      await new Promise((resolve) => setTimeout(resolve, 20));
      socket.terminate();
      await closed;

      // Assert
      expect(received).toEqual([{ type: 'tasks', tasks: [aTask()] }]);
    });
  });

  describe('web app', () => {
    beforeEach(async () => {
      const webRoot = join(folder, 'web');
      await mkdir(join(webRoot, 'assets'), { recursive: true });
      await writeFile(join(webRoot, 'index.html'), '<html>office</html>');
      await writeFile(join(webRoot, 'assets', 'app.js'), 'console.log(1)');
      await start(webRoot);
    });

    it('serves the built files', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/assets/app.js', headers: { host: 'localhost:4517' } });

      // Assert
      expect({ status: response.statusCode, body: response.body }).toEqual({ status: 200, body: 'console.log(1)' });
    });

    it('serves the page for any other path so the app can route it', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/tasks/task-1', headers: { host: 'localhost:4517' } });

      // Assert
      expect({ status: response.statusCode, body: response.body }).toEqual({
        status: 200,
        body: '<html>office</html>',
      });
    });

    it('answers not found for a missing file instead of the page', async () => {
      // Act
      const response = await app.inject({
        method: 'GET',
        url: '/assets/old-build.js?v=1',
        headers: { host: 'localhost:4517' },
      });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 404,
        body: { name: 'NotFoundFailure' },
      });
    });

    it('answers not found for unknown api paths', async () => {
      // Act
      const response = await app.inject({ method: 'GET', url: '/api/nothing', headers: AUTH });

      // Assert
      expect({ status: response.statusCode, body: response.json() }).toEqual({
        status: 404,
        body: { name: 'NotFoundFailure' },
      });
    });

    it('answers not found for other methods', async () => {
      // Act
      const response = await app.inject({ method: 'DELETE', url: '/tasks', headers: { host: 'localhost:4517' } });

      // Assert
      expect(response.statusCode).toBe(404);
    });
  });
});
