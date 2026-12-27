import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aConsoleSession } from '../../../test/aConsoleSession';
import { anAgentEntry } from '../../../test/fixtures';
import { OfficeFailure } from '../../domain/models/OfficeFailure';
import type { ConsoleSession } from '../console-session/ConsoleSession';
import { ResponseSchemas } from '../response-schemas/ResponseSchemas';
import { ServerEventStream } from '../server-event-stream/ServerEventStream';
import { HttpOfficeClient } from './HttpOfficeClient';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function stubFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: init.body ?? null,
    });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  });
  return calls;
}

function accessToken(href = 'http://office/', token = 'tok') {
  return aConsoleSession({ href, token });
}

const schemas = new ResponseSchemas();

function client(token = accessToken()) {
  return new HttpOfficeClient('http://office', token, new ServerEventStream(schemas), schemas);
}

const REPORT = {
  period: 'week',
  by: 'day',
  from: '2026-12-06',
  to: '2026-12-12',
  total: 110,
  previousTotal: 0,
  input: 40,
  output: 20,
  cachedRead: 0,
  cachedWrite: 50,
  resent: 0,
  compactions: 0,
  freed: 0,
  delivered: { count: 0, tokens: 0 },
  history: [{ start: '2026-12-12', tokens: 110 }],
  average: 110,
  tasks: [
    {
      taskId: 't',
      title: 'T',
      floorId: 'f',
      agentTypeId: 'software-engineer',
      tokens: 110,
      unusual: false,
    },
  ],
  people: [{ staffId: 's', tokens: 110 }],
  types: [{ agentTypeId: 'software-engineer', tokens: 110 }],
  sources: [{ kind: 'task', tokens: 110 }],
  harnesses: [],
  models: [],
  filters: { harnesses: [], models: [] },
};

const SLOTS = {
  slots: 3,
  busy: 1,
  waiting: 0,
  suggested: 3,
  reason: 'learning',
  machine: { cores: 8, memoryGb: 16, load: 0.5 },
};

describe('HttpOfficeClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts commands with the access token', async () => {
    // Arrange
    const calls = stubFetch(200, { ok: true, value: { id: 'f-1' } });

    // Act
    const result = await client().command('floors.open', { path: '/work' });

    // Assert
    expect({ result, calls }).toEqual({
      result: Ok({ id: 'f-1' }),
      calls: [
        {
          url: 'http://office/api/commands/floors.open',
          method: 'POST',
          headers: {
            authorization: 'Bearer tok',
            'content-type': 'application/json',
            'cubo-console-key': 'key',
          },
          body: '{"path":"/work"}',
        },
      ],
    });
  });

  it('returns the failure of a refused command', async () => {
    // Arrange
    stubFetch(200, { ok: false, failure: { name: 'FloorNotFoundFailure', floorId: 'f' } });

    // Act
    const result = await client().command('floors.close', { floorId: 'f' });

    // Assert
    expect(result).toEqual(Fail(new OfficeFailure({ name: 'FloorNotFoundFailure', floorId: 'f' })));
  });

  it('reads the refusal of a command that needs the paired console, and forgets the key it sent', async () => {
    // Arrange
    stubFetch(403, { ok: false, failure: { name: 'ConsoleKeyRequiredFailure' } });
    const session = accessToken();

    // Act
    const result = await client(session).command('rules.add', {
      kind: 'instruction',
      title: 'T',
      text: 'X',
    });

    // Assert
    expect({ result, key: session.key(), token: session.token() }).toEqual({
      result: Fail(new OfficeFailure({ name: 'ConsoleKeyRequiredFailure' })),
      key: undefined,
      token: 'tok',
    });
  });

  it('keeps the key when a command is refused for another reason', async () => {
    // Arrange
    stubFetch(200, { ok: false, failure: { name: 'FloorNotFoundFailure', floorId: 'f' } });
    const session = accessToken();

    // Act
    await client(session).command('floors.close', { floorId: 'f' });

    // Assert
    expect(session.key()).toBe('key');
  });

  it('asks the page’s session whether the office holds the key, and passes on only the keys it is given', async () => {
    // Arrange
    const given = vi.fn();
    const session = mock<ConsoleSession>({
      holdsKey: async () => false,
      onKey: (listener: (held: boolean) => void) => {
        listener(false);
        listener(true);
        return () => undefined;
      },
    });
    const web = client(session);

    // Act
    web.onKeyGiven(given);
    const held = await web.holdsKey();

    // Assert
    expect({ held, given: given.mock.calls.length }).toEqual({ held: false, given: 1 });
  });

  it('describes a request the server turned down', async () => {
    // Arrange
    stubFetch(401, { name: 'UnauthorizedFailure' });

    // Act
    const result = await client().command('floors.close', { floorId: 'f' });

    // Assert
    expect(result).toEqual(Fail(new OfficeFailure({ name: 'UnauthorizedFailure' })));
  });

  it('describes a server that cannot be reached', async () => {
    // Arrange
    vi.stubGlobal('fetch', async () => {
      throw new Error('connection refused');
    });

    // Act
    const result = await client().transcript('task-1');

    // Assert
    expect(result).toEqual(
      Fail(new OfficeFailure({ name: 'NetworkFailure', message: 'connection refused' })),
    );
  });

  it('describes a reply it does not understand', async () => {
    // Arrange
    stubFetch(200, { unexpected: true });

    // Act
    const result = await client().transcript('task-1');

    // Assert
    expect(result).toEqual(
      Fail(new OfficeFailure({ name: 'ServerReplyFailure', message: 'Invalid response body' })),
    );
  });

  it('describes a failure that carries no error', async () => {
    // Arrange
    stubFetch(404, { reason: 'gone' });

    // Act
    const result = await client().transcript('task-1');

    // Assert
    expect(result).toEqual(Fail(new OfficeFailure({ name: 'NotFoundFailure' })));
  });

  it('loads a transcript', async () => {
    // Arrange
    const calls = stubFetch(200, [anAgentEntry('e1', 'Hi')]);

    // Act
    const result = await client().transcript('task/1');

    // Assert
    expect({ result, url: calls[0]?.url }).toEqual({
      result: Ok([anAgentEntry('e1', 'Hi')]),
      url: 'http://office/api/tasks/task%2F1/transcript',
    });
  });

  it('returns the failure the server explains for a missing transcript', async () => {
    // Arrange
    stubFetch(404, { name: 'TaskNotFoundFailure', taskId: 'nope' });

    // Act
    const result = await client().transcript('nope');

    // Assert
    expect(result).toEqual(
      Fail(new OfficeFailure({ name: 'TaskNotFoundFailure', taskId: 'nope' })),
    );
  });

  it('browses folders from home or from a path', async () => {
    // Arrange
    const listing = { path: '/home/ada', roots: ['/'], folders: [] };
    const calls = stubFetch(200, listing);

    // Act
    const results = [await client().folders(), await client().folders('/a b')];

    // Assert
    expect({ results, urls: calls.map((c) => c.url) }).toEqual({
      results: [Ok(listing), Ok(listing)],
      urls: ['http://office/api/folders', 'http://office/api/folders?path=%2Fa%20b'],
    });
  });

  it('makes a new folder and reads its listing', async () => {
    // Arrange
    const listing = { path: '/home/ada/billing', parent: '/home/ada', roots: ['/'], folders: [] };
    const calls = stubFetch(200, listing);

    // Act
    const result = await client().createFolder('/home/ada', 'billing');

    // Assert
    expect({ result, call: calls[0] }).toEqual({
      result: Ok(listing),
      call: expect.objectContaining({
        url: 'http://office/api/folders',
        method: 'POST',
        body: JSON.stringify({ path: '/home/ada', name: 'billing' }),
      }),
    });
  });

  it('returns why the server could not make a new folder', async () => {
    // Arrange
    stubFetch(409, { name: 'FolderExistsFailure', path: '/home/ada/work' });

    // Act
    const result = await client().createFolder('/home/ada', 'work');

    // Assert
    expect(result).toEqual(
      Fail(new OfficeFailure({ name: 'FolderExistsFailure', path: '/home/ada/work' })),
    );
  });

  it('opens the event stream', () => {
    // Arrange
    const stream = new ServerEventStream(schemas);
    const close = vi.fn();
    const open = vi.spyOn(stream, 'open').mockReturnValue(close);
    const handlers = { onEvent: vi.fn(), onStatus: vi.fn() };

    // Act
    const stop = new HttpOfficeClient('', accessToken(), stream, schemas).events(handlers);

    // Assert
    expect({ opened: open.mock.calls[0]?.[0], stop }).toEqual({
      opened: 'ws://office/api/events?token=tok',
      stop: close,
    });
  });

  it('hands the event stream’s events and status on to its handlers', () => {
    // Arrange
    const stream = new ServerEventStream(schemas);
    const open = vi.spyOn(stream, 'open').mockReturnValue(vi.fn());
    const handlers = { onEvent: vi.fn(), onStatus: vi.fn() };
    new HttpOfficeClient('', accessToken(), stream, schemas).events(handlers);
    const opened = open.mock.calls[0]![1];

    // Act
    opened.onStatus('online');
    opened.onStatus('offline');
    opened.onEvent({ type: 'tasks', tasks: [] });

    // Assert
    expect({ status: handlers.onStatus.mock.calls, events: handlers.onEvent.mock.calls }).toEqual({
      status: [['online'], ['offline']],
      events: [[{ type: 'tasks', tasks: [] }]],
    });
  });

  it('pairs through its session', async () => {
    // Arrange
    const session = accessToken();
    const start = vi.spyOn(session, 'start').mockResolvedValue('used');

    // Act
    const outcome = await new HttpOfficeClient(
      'http://office',
      session,
      new ServerEventStream(schemas),
      schemas,
    ).pair();

    // Assert
    expect({ outcome, started: start.mock.calls }).toEqual({ outcome: 'used', started: [[]] });
  });

  it('asks with an empty key when the browser has none, so the office refuses it', async () => {
    // Arrange
    const calls = stubFetch(200, { ok: true, value: [] });

    // Act
    await client(aConsoleSession()).workspaces('floor-1');

    // Assert
    expect(
      calls.map((call) => [call.headers.authorization, call.headers['cubo-console-key']]),
    ).toEqual([['Bearer', undefined]]);
  });

  it('starts a task and reads how it found its person', async () => {
    // Arrange
    const start = {
      task: { id: 'task-1', floorId: 'floor-1' },
      outcome: 'queued',
      also: [],
      notStarted: [],
    };
    stubFetch(200, { ok: true, value: start });

    // Act
    const result = await client().startTask({
      floorId: 'floor-1',
      prompt: 'Do it',
      target: { kind: 'auto' },
    });

    // Assert
    expect(result).toEqual(Ok(start));
  });

  it('refuses a start reply it does not understand', async () => {
    // Arrange
    stubFetch(200, {
      ok: true,
      value: { task: 'task-1', outcome: 'queued', also: [], notStarted: [] },
    });

    // Act
    const result = await client().startTask({
      floorId: 'floor-1',
      prompt: 'Do it',
      target: { kind: 'auto' },
    });

    // Assert
    expect(result).toEqual(Fail(new OfficeFailure({ name: 'InvalidReplyFailure' })));
  });

  it('returns the failure of a task that did not start', async () => {
    // Arrange
    stubFetch(200, { ok: false, failure: { name: 'TriageFailure', message: 'no answer' } });

    // Act
    const result = await client().startTask({
      floorId: 'floor-1',
      prompt: 'Do it',
      target: { kind: 'auto' },
    });

    // Assert
    expect(result).toEqual(
      Fail(new OfficeFailure({ name: 'TriageFailure', message: 'no answer' })),
    );
  });

  it('reads who would take a task', async () => {
    // Arrange
    const check = {
      agentTypeId: 'software-engineer',
      decision: { kind: 'queue' },
      ofType: 0,
      ofTypeWorking: 0,
      peopleWorking: 3,
      limit: 3,
    };
    stubFetch(200, { ok: true, value: check });

    // Act
    const result = await client().checkStaffing({
      floorId: 'f',
      target: { kind: 'agentType', agentTypeId: 'software-engineer' },
    });

    // Assert
    expect(result).toEqual(Ok(check));
  });

  describe('an agent’s proposal', () => {
    it('posts the user’s yes with the types, and their no, to the proposal’s own routes', async () => {
      // Arrange
      const calls = stubFetch(200, {});

      // Act
      const results = [
        await client().approveEventProposal('p/1', ['push']),
        await client().declineEventProposal('p-2'),
      ];

      // Assert
      expect({
        results,
        calls: calls.map(({ url, method, body }) => [method, url, body]),
      }).toEqual({
        results: [Ok(undefined), Ok(undefined)],
        calls: [
          ['POST', 'http://office/api/event-trigger-proposals/p%2F1/approve', '{"types":["push"]}'],
          ['POST', 'http://office/api/event-trigger-proposals/p-2/decline', '{}'],
        ],
      });
    });

    it('forgets the key the office no longer holds', async () => {
      // Arrange
      stubFetch(403, { name: 'ConsoleKeyRequiredFailure' });
      const session = accessToken();
      const forget = vi.spyOn(session, 'forgetKey');

      // Act
      const [, failure] = await client(session).declineEventProposal('p-1');

      // Assert
      expect([failure?.view.name, forget.mock.calls.length]).toEqual([
        'ConsoleKeyRequiredFailure',
        1,
      ]);
    });
  });

  describe('files', () => {
    it.each([
      [
        'the floor’s workspaces',
        (c: HttpOfficeClient) => c.workspaces('floor 1'),
        [],
        '/api/floors/floor%201/workspaces',
      ],
      [
        'the files a search found',
        (c: HttpOfficeClient) => c.findFiles('floor 1', 'app ts'),
        { paths: ['app.ts'], truncated: false },
        '/api/floors/floor%201/find?q=app+ts',
      ],
      [
        'a folder',
        (c: HttpOfficeClient) => c.listFiles({ floorId: 'f', workspaceId: 'floor', path: '' }),
        { entries: [], truncated: false },
        '/api/floors/f/workspaces/floor/list',
      ],
      [
        'a file',
        (c: HttpOfficeClient) =>
          c.readFile({ floorId: 'f', workspaceId: 'floor', path: 'src/a b.ts' }),
        { kind: 'binary', size: 1 },
        '/api/floors/f/workspaces/floor/read?path=src%2Fa%20b.ts',
      ],
      [
        'the changes',
        (c: HttpOfficeClient) => c.fileChanges({ floorId: 'f', workspaceId: 'task-1' }),
        [{ path: 'a.ts', change: 'modified' }],
        '/api/floors/f/workspaces/task-1/changes',
      ],
      [
        'a diff',
        (c: HttpOfficeClient) => c.fileDiff({ floorId: 'f', workspaceId: 'floor', path: 'a.ts' }),
        { kind: 'none' },
        '/api/floors/f/workspaces/floor/diff?path=a.ts',
      ],
      [
        'a task’s files',
        (c: HttpOfficeClient) => c.taskFiles('task-1'),
        { files: [], truncated: false },
        '/api/tasks/task-1/files',
      ],
      [
        'a file of a task’s work',
        (c: HttpOfficeClient) => c.taskDiff('task-1', 'src/a b.ts'),
        { kind: 'none' },
        '/api/tasks/task-1/diff?path=src%2Fa%20b.ts',
      ],
      [
        'a terminal’s history',
        (c: HttpOfficeClient) => c.terminalHistory('tab 1'),
        { text: 'hello', seq: 3 },
        '/api/terminals/tab%201/history',
      ],
      [
        'a script’s text',
        (c: HttpOfficeClient) => c.scriptText('script 1'),
        { text: 'echo 1' },
        '/api/scripts/script%201/text',
      ],
      [
        'a week’s usage',
        (c: HttpOfficeClient) => c.usage({ period: 'week' }),
        REPORT,
        '/api/usage?period=week',
      ],
      [
        'a floor’s usage by month',
        (c: HttpOfficeClient) => c.usage({ period: 'year', by: 'month', floorId: 'floor 1' }),
        REPORT,
        '/api/usage?period=year&by=month&floorId=floor+1',
      ],
      [
        'a harness’s and a model’s usage',
        (c: HttpOfficeClient) =>
          c.usage({ period: 'week', harnessId: 'claude-code', modelId: 'opus' }),
        REPORT,
        '/api/usage?period=week&harnessId=claude-code&modelId=opus',
      ],
      ['the slots', (c: HttpOfficeClient) => c.slots(), SLOTS, '/api/slots'],
    ] as const)('reads %s', async (_, ask, body, path) => {
      // Arrange
      const calls = stubFetch(200, body);

      // Act
      const result = await ask(client());

      // Assert
      expect({ result, url: calls[0]?.url }).toEqual({
        result: Ok(body),
        url: `http://office${path}`,
      });
    });

    it('gives a file’s raw address with the raw file token in its path, never the office token', async () => {
      // Arrange
      const calls = stubFetch(200, { token: 'raw-tok' });

      // Act
      const url = await client().rawUrl({
        floorId: 'f',
        workspaceId: 'floor',
        path: 'site/my page.html',
      });

      // Assert
      expect({
        url,
        asked: calls.map(({ url: asked, headers }) => [asked, headers.authorization]),
      }).toEqual({
        url: Ok('http://office/api/raw/raw-tok/f/floor/site/my%20page.html'),
        asked: [['http://office/api/raw-token?floorId=f&workspaceId=floor', 'Bearer tok']],
      });
    });

    it('asks for the raw file token of each workspace, once for each', async () => {
      // Arrange
      const calls = stubFetch(200, { token: 'raw-tok' });
      const office = client();

      // Act
      await Promise.all([
        office.rawUrl({ floorId: 'f', workspaceId: 'floor', path: 'a.png' }),
        office.rawUrl({ floorId: 'f', workspaceId: 'task-1', path: 'a.png' }),
        office.rawUrl({ floorId: 'g', workspaceId: 'floor', path: 'a.png' }),
        office.rawUrl({ floorId: 'f', workspaceId: 'floor', path: 'b.png' }),
      ]);

      // Assert
      expect(calls.map(({ url }) => url)).toEqual([
        'http://office/api/raw-token?floorId=f&workspaceId=floor',
        'http://office/api/raw-token?floorId=f&workspaceId=task-1',
        'http://office/api/raw-token?floorId=g&workspaceId=floor',
      ]);
    });

    it('asks for the raw file token once, for every address', async () => {
      // Arrange
      const calls = stubFetch(200, { token: 'raw-tok' });
      const office = client();

      // Act
      const urls = await Promise.all([
        office.rawUrl({ floorId: 'f', workspaceId: 'floor', path: 'a.png' }),
        office.rawUrl({ floorId: 'f', workspaceId: 'floor', path: 'b.png' }),
      ]);

      // Assert
      expect({ urls, asked: calls.length }).toEqual({
        urls: [
          Ok('http://office/api/raw/raw-tok/f/floor/a.png'),
          Ok('http://office/api/raw/raw-tok/f/floor/b.png'),
        ],
        asked: 1,
      });
    });

    it('asks again when the office was away, as its raw file token is new at each start', async () => {
      // Arrange
      const stream = new ServerEventStream(schemas);
      let status: (status: 'online' | 'offline') => void = () => {};
      vi.spyOn(stream, 'open').mockImplementation((_url, handlers) => {
        status = handlers.onStatus;
        return vi.fn();
      });
      const office = new HttpOfficeClient('http://office', accessToken(), stream, schemas);
      office.events({ onEvent: vi.fn(), onStatus: vi.fn() });
      const file = { floorId: 'f', workspaceId: 'floor', path: 'a.png' };
      stubFetch(200, { token: 'before' });
      const before = await office.rawUrl(file);

      // Act
      status('offline');
      stubFetch(200, { token: 'after' });
      const after = await office.rawUrl(file);

      // Assert
      expect({ before, after }).toEqual({
        before: Ok('http://office/api/raw/before/f/floor/a.png'),
        after: Ok('http://office/api/raw/after/f/floor/a.png'),
      });
    });

    it('fails when the office does not give the raw file token, and asks again next time', async () => {
      // Arrange
      const office = client();
      const file = { floorId: 'f', workspaceId: 'floor', path: 'a.png' };
      stubFetch(401, { name: 'UnauthorizedFailure' });
      const refused = await office.rawUrl(file);
      stubFetch(200, { token: 'raw-tok' });

      // Act
      const retried = await office.rawUrl(file);

      // Assert
      expect({ refused, retried }).toEqual({
        refused: Fail(new OfficeFailure({ name: 'UnauthorizedFailure' })),
        retried: Ok('http://office/api/raw/raw-tok/f/floor/a.png'),
      });
    });

    it('fails when the office answers something else for the raw file token', async () => {
      // Arrange
      stubFetch(200, { nope: true });

      // Act
      const result = await client().rawUrl({ floorId: 'f', workspaceId: 'floor', path: 'a.png' });

      // Assert
      expect(result).toEqual(
        Fail(new OfficeFailure({ name: 'ServerReplyFailure', message: 'Invalid response body' })),
      );
    });
  });
});
