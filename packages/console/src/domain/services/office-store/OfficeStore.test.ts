import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { FakeBrowserStreams } from '../../../../test/FakeBrowserStreams';
import { FakeFramePainter } from '../../../../test/FakeFramePainter';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aNotice, anAgentEntry, aSnapshot } from '../../../../test/fixtures';
import { OfficeFailure } from '../../models/OfficeFailure';
import { OfficeStateChanges } from '../../models/OfficeStateChanges';
import { SnapshotSharing } from '../../models/SnapshotSharing';
import { OfficeStore } from './OfficeStore';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function connectedStore() {
  const client = new FakeOfficeClient();
  const store = new OfficeStore(
    client,
    new OfficeStateChanges(new SnapshotSharing()),
    new FakeBrowserStreams(),
    new FakeFramePainter(),
  );
  const disconnect = store.connect();
  return { client, store, disconnect };
}

describe('OfficeStore', () => {
  it('follows the connection status and events of the server', () => {
    // Arrange
    const { client, store } = connectedStore();
    const snapshot = aSnapshot();

    // Act
    client.status('online');
    client.emit({ type: 'snapshot', snapshot });

    // Assert
    expect(store.getState()).toEqual({
      connection: 'online',
      snapshot,
      transcripts: {},
      starting: [],
    });
  });

  it('tells its listeners about changes, until they leave', () => {
    // Arrange
    const { client, store } = connectedStore();
    const calls: string[] = [];
    const unsubscribe = store.subscribe(() => calls.push(store.getState().connection));

    // Act
    client.status('online');
    client.status('online');
    unsubscribe();
    client.status('offline');

    // Assert
    expect(calls).toEqual(['online']);
  });

  it('tells notice listeners of each new notice, until they leave', () => {
    // Arrange
    const { client, store } = connectedStore();
    client.emit({ type: 'snapshot', snapshot: aSnapshot() });
    const heard: string[] = [];
    const unsubscribe = store.subscribeNotices((notice) => heard.push(notice.id));

    // Act
    client.emit({ type: 'notice', notice: aNotice() });
    client.emit({ type: 'tasks', tasks: [] });
    unsubscribe();
    client.emit({ type: 'notice', notice: aNotice(undefined, { id: 'n-2' }) });

    // Assert
    expect({ heard, kept: store.getState().snapshot?.notices.map((notice) => notice.id) }).toEqual({
      heard: ['n-1'],
      kept: ['n-2', 'n-1'],
    });
  });

  it('hands each terminal tab’s output to whoever listens to that tab', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.histories['tab-1'] = { text: 'before', seq: 3 };
    const heard: string[] = [];
    const first = store.subscribeTerminal('tab-1', (output) =>
      heard.push(`a${output.seq}:${output.data}`),
    );
    const second = store.subscribeTerminal('tab-1', (output) =>
      heard.push(`b${output.seq}:${output.data}`),
    );

    // Act
    client.emit({ type: 'terminal', tabId: 'tab-1', seq: 4, data: 'x' });
    client.emit({ type: 'terminal', tabId: 'tab-2', seq: 1, data: 'other' });
    first();
    client.emit({ type: 'terminal', tabId: 'tab-1', seq: 5, data: 'y' });
    second();
    client.emit({ type: 'terminal', tabId: 'tab-1', seq: 6, data: 'z' });
    const history = await store.terminalHistory('tab-1');

    // Assert
    expect({ heard, history }).toEqual({
      heard: ['a4:x', 'b4:x', 'b5:y'],
      history: [{ text: 'before', seq: 3 }, undefined],
    });
  });

  it('reads a script’s text through the client', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.scriptTexts = { 'script-1': 'echo 1' };
    const store = new OfficeStore(
      client,
      new OfficeStateChanges(new SnapshotSharing()),
      new FakeBrowserStreams(),
      new FakeFramePainter(),
    );

    // Act
    const texts = [await store.scriptText('script-1'), await store.scriptText('gone')];

    // Assert
    expect(texts.map(([text, failure]) => text ?? failure?.view.name)).toEqual([
      { text: 'echo 1' },
      'KeptScriptNotFoundFailure',
    ]);
  });

  it('opens a browser tab’s live view on the browser streams, and draws its pictures on a canvas', async () => {
    // Arrange
    const streams = new FakeBrowserStreams();
    const painter = new FakeFramePainter();
    const store = new OfficeStore(
      new FakeOfficeClient(),
      new OfficeStateChanges(new SnapshotSharing()),
      streams,
      painter,
    );
    const canvas = document.createElement('canvas');
    const bytes = new Uint8Array([1]);

    // Act
    const handle = store.openBrowser('web-1', { onFrame: () => undefined });
    handle.size(800, 600, 2);
    await store.paintBrowser(canvas, bytes);

    // Assert
    expect([streams.of('web-1').sizes, painter.painted]).toEqual([
      [[800, 600, 2]],
      [{ canvas, bytes }],
    ]);
  });

  it('stops listening to the server on disconnect', () => {
    // Arrange
    const { client, disconnect } = connectedStore();

    // Act
    disconnect();

    // Assert
    expect(client.stopped).toBe(1);
  });

  it('sends commands to the server', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.commandResults['floors.open'] = Ok({ id: 'f-9' });

    // Act
    const result = await store.command('floors.open', { path: '/work/new' });

    // Assert
    expect({ result, commands: client.commands }).toEqual({
      result: Ok({ id: 'f-9' }),
      commands: [{ name: 'floors.open', input: { path: '/work/new' } }],
    });
  });

  it('loads a transcript once and keeps it current', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.transcripts['task-1'] = [anAgentEntry('e1', 'Hello')];

    // Act
    await store.openTranscript('task-1');
    await store.openTranscript('task-1');
    client.emit({ type: 'transcript', taskId: 'task-1', entries: [anAgentEntry('e2', 'Next')] });

    // Assert
    expect({
      requests: client.transcriptRequests,
      transcripts: store.getState().transcripts,
    }).toEqual({
      requests: ['task-1'],
      transcripts: { 'task-1': [anAgentEntry('e1', 'Hello'), anAgentEntry('e2', 'Next')] },
    });
  });

  it('keeps following a transcript that could not load', async () => {
    // Arrange
    const { store } = connectedStore();

    // Act
    await store.openTranscript('missing');

    // Assert
    expect(store.getState().transcripts).toEqual({ missing: [] });
  });

  it('reloads the followed transcripts after reconnecting', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.transcripts['task-1'] = [anAgentEntry('e1', 'Hello')];
    await store.openTranscript('task-1');
    client.transcripts['task-1'] = [anAgentEntry('e1', 'Hello'), anAgentEntry('e2', 'Missed')];

    // Act
    client.status('offline');
    client.status('online');
    await flush();

    // Assert
    expect(store.getState().transcripts).toEqual({
      'task-1': [anAgentEntry('e1', 'Hello'), anAgentEntry('e2', 'Missed')],
    });
  });

  it('browses folders through the server', async () => {
    // Arrange
    const { client, store } = connectedStore();

    // Act
    const [listing] = await store.folders('/home/ada');

    // Assert
    expect({ listing, requests: client.folderRequests }).toEqual({
      listing: client.listing,
      requests: ['/home/ada'],
    });
  });

  it('makes a new folder through the server', async () => {
    // Arrange
    const { client, store } = connectedStore();

    // Act
    const [listing] = await store.createFolder('/home/ada', 'billing');

    // Assert
    expect({ listing, created: client.createdFolders }).toEqual({
      listing: { path: '/home/ada/billing', parent: '/home/ada', roots: ['/'], folders: [] },
      created: [{ path: '/home/ada', name: 'billing' }],
    });
  });

  it('shows a task among the starting ones until the office has started it', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.startResult = Fail(new OfficeFailure({ name: 'TriageFailure' }));
    client.hold('starts');

    // Act
    const started = store.startTask({
      floorId: 'floor-1',
      prompt: 'Do it',
      target: { kind: 'auto' },
    });
    await flush();
    const during = store.getState().starting;
    client.release('starts');
    const result = await started;

    // Assert
    expect({ during, after: store.getState().starting, result }).toEqual({
      during: [
        {
          startId: expect.any(String),
          floorId: 'floor-1',
          prompt: 'Do it',
          target: { kind: 'auto' },
          cancelling: false,
        },
      ],
      after: [],
      result: client.startResult,
    });
  });

  it('cancels a start through the server', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.hold('starts');
    void store.startTask({ floorId: 'floor-1', prompt: 'Do it', target: { kind: 'auto' } });
    const [start] = store.getState().starting;

    // Act
    await store.cancelStart(start!.startId);

    // Assert
    expect({
      cancelling: store.getState().starting[0]?.cancelling,
      sent: client.commands.at(-1),
    }).toEqual({
      cancelling: true,
      sent: { name: 'tasks.cancelStart', input: { startId: start!.startId } },
    });
    client.release('starts');
  });

  it('asks the server who would take a task', async () => {
    // Arrange
    const { client, store } = connectedStore();

    // Act
    const result = await store.checkStaffing({
      floorId: 'floor-1',
      target: { kind: 'person', staffId: 'staff-1' },
    });

    // Assert
    expect(result).toBe(client.checkResult);
  });

  it('tells its refusal listeners when the office refuses a command run for the person, until they leave', async () => {
    // Arrange
    const { client, store } = connectedStore();
    const refused = new OfficeFailure({ name: 'FloorNotFoundFailure' });
    client.commandResults['floors.close'] = Fail(refused);
    const heard: OfficeFailure[] = [];
    const leave = store.subscribeRefusals((failure) => heard.push(failure));

    // Act
    const results = [
      await store.run('floors.close', { floorId: 'floor-1' }),
      await store.run('floors.rename', { floorId: 'floor-1', name: 'New' }),
    ];
    leave();
    await store.run('floors.close', { floorId: 'floor-1' });

    // Assert
    expect({ results, heard }).toEqual({ results: [Fail(refused), Ok(null)], heard: [refused] });
  });

  it('tells its refusal listeners which app a refused command was about', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.commandResults['apps.remove'] = Fail(new OfficeFailure({ name: 'AppNotFoundFailure' }));
    client.commandResults['floors.close'] = Fail(
      new OfficeFailure({ name: 'FloorNotFoundFailure' }),
    );
    const heard: (string | undefined)[] = [];
    store.subscribeRefusals((_failure, appId) => heard.push(appId));

    // Act
    await store.run('apps.remove', { appId: 'app-1' });
    await store.run('floors.close', { floorId: 'floor-1' });

    // Assert
    expect(heard).toEqual(['app-1', undefined]);
  });

  it('decides an agent’s proposal, telling the refusal listeners when the office refuses', async () => {
    // Arrange
    const { client, store } = connectedStore();
    const heard: OfficeFailure[] = [];
    store.subscribeRefusals((failure) => heard.push(failure));
    const refused = new OfficeFailure({ name: 'InvalidRepeatFailure' });

    // Act
    const approved = await store.approveEventProposal('p-1', ['push']);
    client.proposalResult = Fail(refused);
    const declined = await store.declineEventProposal('p-2');

    // Assert
    expect({ approved, declined, heard, sent: client.proposalDecisions }).toEqual({
      approved: Ok(undefined),
      declined: Fail(refused),
      heard: [refused],
      sent: [{ id: 'p-1', types: ['push'] }, { id: 'p-2' }],
    });
  });

  it('runs a quiet command without telling the refusal listeners', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.commandResults['floors.close'] = Fail(
      new OfficeFailure({ name: 'FloorNotFoundFailure' }),
    );
    const heard: OfficeFailure[] = [];
    store.subscribeRefusals((failure) => heard.push(failure));

    // Act
    await store.command('floors.close', { floorId: 'floor-1' });

    // Assert
    expect(heard).toEqual([]);
  });

  describe('pairing prompts', () => {
    const KEY_REQUIRED = new OfficeFailure({ name: 'ConsoleKeyRequiredFailure' });
    const quiet = { banner: false, dialog: false };

    it('starts quiet, and stays quiet while the office holds the page’s key after a connection', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.keyHeld = true;

      // Act
      client.status('online');
      await flush();

      // Assert
      expect(store.getPairingPrompt()).toEqual(quiet);
    });

    it('shows the banner, without the dialog, when a connection finds the office no longer holds the key', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.keyHeld = false;

      // Act
      client.status('online');
      await flush();

      // Assert
      expect(store.getPairingPrompt()).toEqual({ banner: true, dialog: false });
    });

    it('says nothing when the office could not say whether it holds the key', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.keyHeld = undefined;

      // Act
      client.status('online');
      await flush();

      // Assert
      expect(store.getPairingPrompt()).toEqual(quiet);
    });

    it.each([
      ['run', (store: OfficeStore) => store.run('rules.remove', { ruleId: 'r-1' })],
      ['command', (store: OfficeStore) => store.command('rules.remove', { ruleId: 'r-1' })],
    ] as const)(
      'shows the banner and the dialog when a command (%s) needs the paired console, without a refusal toast and without sending it again',
      async (_name, act) => {
        // Arrange
        const { client, store } = connectedStore();
        client.commandResults['rules.remove'] = Fail(KEY_REQUIRED);
        const heard: OfficeFailure[] = [];
        store.subscribeRefusals((failure) => heard.push(failure));

        // Act
        const result = await act(store);

        // Assert
        expect({
          result,
          prompt: store.getPairingPrompt(),
          heard,
          sent: client.commands.length,
        }).toEqual({
          result: Fail(KEY_REQUIRED),
          prompt: { banner: true, dialog: true },
          heard: [],
          sent: 1,
        });
      },
    );

    it('shows them when starting a task needs the paired console', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.startResult = Fail(KEY_REQUIRED);

      // Act
      await store.startTask({
        floorId: 'floor-1',
        prompt: 'Go',
        target: { kind: 'auto' },
        runMode: 'yolo',
      });

      // Assert
      expect(store.getPairingPrompt()).toEqual({ banner: true, dialog: true });
    });

    it('closes the dialog when read, and the banner when the page is given a key', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.commandResults['rules.remove'] = Fail(KEY_REQUIRED);
      const prompts: unknown[] = [];
      const leave = store.subscribePairingPrompt(() => prompts.push(store.getPairingPrompt()));
      await store.run('rules.remove', { ruleId: 'r-1' });

      // Act
      store.dismissPairingDialog();
      client.giveKey();
      leave();
      client.giveKey();

      // Assert
      expect(prompts).toEqual([
        { banner: true, dialog: true },
        { banner: true, dialog: false },
        quiet,
      ]);
    });

    it('closes the dialog and the banner when the page is given a key while the dialog is open', async () => {
      // Arrange
      const { client, store } = connectedStore();
      client.commandResults['rules.remove'] = Fail(KEY_REQUIRED);
      await store.run('rules.remove', { ruleId: 'r-1' });

      // Act
      client.giveKey();

      // Assert
      expect(store.getPairingPrompt()).toEqual(quiet);
    });
  });

  it('pairs through its client', async () => {
    // Arrange
    const { client, store } = connectedStore();
    client.pairing = 'expired';

    // Act
    const outcome = await store.pair();

    // Assert
    expect(outcome).toBe('expired');
  });
});
