import { mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { FakeAgentRuntime } from '../../../../test/FakeAgentRuntime';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import type { Floor } from '../../models/Floor';
import type { FloorChat } from '../../models/FloorChat';
import { FloorChatBusyFailure } from '../../models/FloorChatBusyFailure';
import { FloorChatNotFoundFailure } from '../../models/FloorChatNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { Harness } from '../../models/Harness';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { InvalidChatMessageFailure } from '../../models/InvalidChatMessageFailure';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import { ChatTranscriptBook } from '../chat-transcript-book/ChatTranscriptBook';
import { ChatContexts } from '../session-contexts/ChatContexts';
import type { SettingsService } from '../settings-service/SettingsService';
import type { TaskJournal } from '../task-journal/TaskJournal';
import { TaskPrompts } from '../task-prompts/TaskPrompts';
import type { TokenRecorder, UsageLedger } from '../usage-ledger/UsageLedger';
import { FloorChats, MAX_OPEN_CHATS_PER_FLOOR } from './FloorChats';

const models = new TestModels();

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(initial: readonly FloorChat[] = [], usage: Partial<TokenRecorder> = {}) {
  const repositories = {
    chats: new InMemoryRepository<FloorChat>(initial),
    floors: new InMemoryRepository<Floor>([
      aFloor(),
      aFloor({ id: 'floor-2', name: 'shop', path: '/work/shop' }),
    ]),
    staff: new InMemoryRepository<StaffMember>([
      aStaffMember(),
      aStaffMember({ id: 'staff-9', floorId: 'floor-2' }),
    ]),
    agentTypes: new InMemoryRepository<AgentType>([anAgentType()]),
    harnesses: new InMemoryRepository<Harness>([aHarness()]),
  };
  const tasks = [
    aTask({ title: 'Fix the VAT' }),
    aTask({ id: 't2', floorId: 'floor-2', title: 'Elsewhere' }),
  ];
  const store = new InMemoryTranscriptStore();
  const events = new RecordingEvents();
  const clock = new FixedClock();
  const runtime = new FakeAgentRuntime();
  const ids = new SequentialIds();
  const settings = mock<SettingsService>({
    current: () => ({ ...DEFAULT_SETTINGS, officeHarnessId: 'harness-1' }),
  });
  const book = new ChatTranscriptBook(store, events, clock, new SequentialIds(), models.transcript);
  const chats = new FloorChats(
    repositories.chats,
    repositories.floors,
    repositories.staff,
    repositories.agentTypes,
    repositories.harnesses,
    mock<TaskJournal>({ all: () => tasks }),
    book,
    runtime,
    settings,
    events,
    ids,
    clock,
    mock<UsageLedger>({ record: () => undefined, recordCompaction: () => undefined, ...usage }),
    new TaskPrompts(models.playbookRules),
    models.floorChatText,
    models.floorChatPersona,
    models.permissionPolicy,
    models.harnessRules,
    new ChatContexts(models.compaction),
  );
  const said = async (chatId: string) => {
    const [entries] = await chats.transcript(chatId);
    return entries?.map((entry) =>
      entry.kind === 'notice' ? `${entry.severity}: ${entry.text}` : entry.kind,
    );
  };
  return { chats, repositories, store, events, clock, runtime, said };
}

const aChat = (overrides: Partial<FloorChat> = {}): FloorChat => ({
  id: 'old',
  floorId: 'floor-1',
  title: 'Old chat',
  sessionId: 'saved-session',
  startedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

describe('FloorChats', () => {
  describe('load and list', () => {
    it('lists the chats it loaded, newest first, a floor’s alone when it is named', async () => {
      // Arrange
      const { chats } = setup([
        aChat(),
        aChat({ id: 'newer', startedAt: '2026-12-05T10:00:00.000Z' }),
        aChat({ id: 'shop', floorId: 'floor-2' }),
      ]);

      // Act
      const [, failure] = await chats.load();

      // Assert
      expect({
        failure,
        floor: chats.list('floor-1').map((chat) => [chat.id, chat.working]),
        all: chats.list().length,
      }).toEqual({
        failure: undefined,
        floor: [
          ['newer', false],
          ['old', false],
        ],
        all: 3,
      });
    });

    it('fails to load when the chats cannot be read', async () => {
      // Arrange
      const { chats, repositories } = setup();
      repositories.chats.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await chats.load();

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('asking someone', () => {
    it('answers as the person on their own harness, and counts the tokens on them and their type', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { chats, runtime, repositories } = setup([], { record: (turn) => turns.push(turn) });
      await repositories.agentTypes.save(anAgentType({ id: 'tester', harnessId: 'harness-2' }));
      await repositories.harnesses.save(aHarness({ id: 'harness-2' }));
      await repositories.staff.save(
        aStaffMember({ id: 'tess', name: 'Tess', agentTypeId: 'tester' }),
      );

      // Act
      const [chat] = await chats.start('floor-1', 'What are you on?', 'tess');
      runtime.sessions[0]!.finishTurn('end_turn', {
        input: 1,
        output: 1,
        cachedRead: 0,
        cachedWrite: 0,
        total: 2,
      });
      await settle();

      // Assert
      expect({
        staffId: chat?.staffId,
        harness: runtime.requests[0]!.harness.id,
        voice: runtime.requests[0]!.instructions.includes('## You are Tess'),
        subject: turns[0]?.subject,
      }).toEqual({
        staffId: 'tess',
        harness: 'harness-2',
        voice: true,
        subject: {
          kind: 'chat',
          id: 'chat-1',
          title: 'What are you on?',
          staffId: 'tess',
          agentTypeId: 'tester',
        },
      });
    });

    it('holds a chat about the floor on the office’s harness when the person left or is elsewhere', async () => {
      // Arrange
      const { chats, runtime } = setup();

      // Act
      await chats.start('floor-1', 'Hi', 'gone');
      await chats.start('floor-1', 'Hi', 'staff-9');

      // Assert
      expect(
        runtime.requests.map((request) => [
          request.harness.id,
          request.instructions.includes('## You are'),
        ]),
      ).toEqual([
        ['harness-1', false],
        ['harness-1', false],
      ]);
    });
  });

  describe('start', () => {
    it('opens an agent on the floor’s folder in plan mode, told about the floor, and sends the first message', async () => {
      // Arrange
      const { chats, runtime, repositories, said } = setup();

      // Act
      const [chat] = await chats.start('floor-1', '  How do refunds work?\nand VAT  ');

      // Assert
      const request = runtime.requests[0]!;
      const session = runtime.sessions[0]!;
      expect({
        chat,
        saved: (await repositories.chats.get('chat-1'))[0],
        cwd: request.cwd,
        harness: request.harness.id,
        resume: request.resumeSessionId,
        floor: request.instructions.includes('- Folder: /work/orders-api'),
        people:
          request.instructions.includes('Rita (Software Engineer)') &&
          !request.instructions.includes('staff-9'),
        tasks:
          request.instructions.includes('Fix the VAT') &&
          !request.instructions.includes('Elsewhere'),
        modes: session.modes,
        prompts: session.prompts,
        working: chats.list().map((each) => each.working),
        said: await said('chat-1'),
      }).toEqual({
        chat: {
          id: 'chat-1',
          floorId: 'floor-1',
          title: 'How do refunds work?',
          sessionId: 'session-1',
          startedAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
        saved: expect.objectContaining({ id: 'chat-1', sessionId: 'session-1' }),
        cwd: '/work/orders-api',
        harness: 'harness-1',
        resume: undefined,
        floor: true,
        people: true,
        tasks: true,
        modes: ['plan'],
        prompts: ['How do refunds work?\nand VAT'],
        working: [true],
        said: ['user'],
      });
    });

    it('lets the agent read, search and fetch, and refuses anything that could change something', async () => {
      // Arrange
      const { chats, runtime } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0]!;
      const options = [
        { id: 'yes', name: 'Allow', kind: 'allow_once' as const },
        { id: 'no', name: 'Reject', kind: 'reject_once' as const },
      ];

      // Act
      const decisions = await Promise.all([
        session.requestPermission({ id: 'p1', title: 'Read', toolKind: 'read', options }),
        session.requestPermission({ id: 'p2', title: 'Edit', toolKind: 'edit', options }),
      ]);

      // Assert
      expect(decisions).toEqual([
        { outcome: 'selected', optionId: 'yes' },
        { outcome: 'selected', optionId: 'no' },
      ]);
    });

    it('goes on with a chat whose agent reaches for a tool no activity shows', async () => {
      // Arrange
      const { chats, runtime, said } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0]!;

      // Act
      session.reach();
      session.emit({ type: 'message', role: 'agent', messageId: 'm', text: 'Hello' });
      session.finishTurn();
      await settle();

      // Assert
      expect({ said: await said('chat-1'), cancelled: session.cancelled }).toEqual({
        said: ['user', 'agent'],
        cancelled: 0,
      });
    });

    it('writes down what the agent says and the tools it uses, nothing else, and is idle when the turn ends', async () => {
      // Arrange
      const { chats, runtime, said, clock } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0]!;
      clock.set('2026-12-11T11:00:00.000Z');

      // Act
      session.emit({ type: 'message', role: 'agent', messageId: 'm', text: 'Hello' });
      session.emit({ type: 'plan', items: [] });
      session.finishTurn();
      await settle();

      // Assert
      expect({ said: await said('chat-1'), chat: chats.list()[0] }).toEqual({
        said: ['user', 'agent'],
        chat: expect.objectContaining({ working: false, updatedAt: '2026-12-11T11:00:00.000Z' }),
      });
    });

    it('counts each answer’s tokens in the ledger, and the later ones as warm', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const tokens = { input: 10, output: 5, cachedRead: 0, cachedWrite: 0, total: 15 };
      const { chats, runtime } = setup([], { record: (turn) => turns.push(turn) });
      await chats.start('floor-1', 'Hi');

      // Act
      runtime.sessions[0]!.finishTurn('end_turn', tokens);
      await settle();
      await chats.send('chat-1', 'And?');
      runtime.sessions[0]!.finishTurn('end_turn', tokens);
      await settle();

      // Assert
      expect(turns).toEqual([
        {
          floorId: 'floor-1',
          subject: { kind: 'chat', id: 'chat-1', title: 'Hi' },
          tokens,
          warm: false,
          run: { harnessId: 'harness-1', modelId: 'opus', modelName: 'Opus' },
        },
        {
          floorId: 'floor-1',
          subject: { kind: 'chat', id: 'chat-1', title: 'Hi' },
          tokens,
          warm: true,
          run: { harnessId: 'harness-1', modelId: 'opus', modelName: 'Opus' },
        },
      ]);
    });

    it.each([
      [undefined, { harnessId: 'harness-1' }],
      ['unlisted', { harnessId: 'harness-1', modelId: 'unlisted' }],
    ])('names only what is known of the model an answer ran on (%s)', async (modelId, run) => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const tokens = { input: 10, output: 5, cachedRead: 0, cachedWrite: 0, total: 15 };
      const { chats, runtime } = setup([], { record: (turn) => turns.push(turn) });
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0];
      if (!session) throw new Error('No session.');
      session.controls = { ...session.controls, currentModelId: modelId };

      // Act
      session.finishTurn('end_turn', tokens);
      await settle();

      // Assert
      expect(turns[0]?.run).toEqual(run);
    });

    it('leaves out the tokens of a chat deleted while it answered', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const tokens = { input: 10, output: 5, cachedRead: 0, cachedWrite: 0, total: 15 };
      const counted = setup([], { record: (turn) => turns.push(turn) });
      await counted.chats.start('floor-1', 'Hi');
      const session = counted.runtime.sessions[0]!;

      // Act
      await counted.chats.delete('chat-1');
      session.finishTurn('end_turn', tokens);
      await settle();

      // Assert
      expect(turns).toEqual([]);
    });

    it.each([
      ['max_tokens', ['user', 'warning: office:stop-max-tokens']],
      ['cancelled', ['user', 'info: office:chat-stopped']],
    ] as const)('notes a turn that ended with %s', async (stopReason, expected) => {
      // Arrange
      const { chats, runtime, said } = setup();
      await chats.start('floor-1', 'Hi');

      // Act
      runtime.sessions[0]!.finishTurn(stopReason);
      await settle();

      // Assert
      expect(await said('chat-1')).toEqual(expected);
    });

    it('notes a turn that failed and closes the agent, which opens again with the next message', async () => {
      // Arrange
      const { chats, runtime, said } = setup();
      await chats.start('floor-1', 'Hi');
      runtime.sessions[0]!.failTurn('the agent crashed');
      await settle();

      // Act
      await chats.send('chat-1', 'Again');

      // Assert
      expect({
        said: await said('chat-1'),
        closed: runtime.sessions[0]!.closed,
        resumed: runtime.requests[1]!.resumeSessionId,
      }).toEqual({
        said: ['user', 'error: the agent crashed', 'user'],
        closed: true,
        resumed: 'session-1',
      });
    });

    it('keeps the agent’s mode when it is already in plan mode, or has none', async () => {
      // Arrange
      const { chats, runtime } = setup();
      runtime.controls = { ...runtime.controls, currentModeId: 'plan' };
      await chats.start('floor-1', 'Hi');
      runtime.controls = { ...runtime.controls, modes: [] };

      // Act
      await chats.start('floor-1', 'Hi again');

      // Assert
      expect(runtime.sessions.map((session) => session.modes)).toEqual([[], []]);
    });

    it('refuses an empty message', async () => {
      // Arrange
      const { chats, runtime } = setup();

      // Act
      const [, failure] = await chats.start('floor-1', '   ');

      // Assert
      expect({ failure, opened: runtime.requests.length }).toEqual({
        failure: new InvalidChatMessageFailure('Write something to send.'),
        opened: 0,
      });
    });

    it.each([
      [
        'the floor is gone',
        (s: ReturnType<typeof setup>) => s.repositories.floors.remove('floor-1'),
        new FloorNotFoundFailure('floor-1'),
      ],
      [
        'the floors cannot be read',
        (s: ReturnType<typeof setup>) =>
          s.repositories.floors.failOn('get', new StorageFailure('x')),
        new StorageFailure('x'),
      ],
      [
        'the office harness is gone',
        (s: ReturnType<typeof setup>) => s.repositories.harnesses.remove('harness-1'),
        new HarnessNotFoundFailure('harness-1'),
      ],
      [
        'the harnesses cannot be read',
        (s: ReturnType<typeof setup>) =>
          s.repositories.harnesses.failOn('get', new StorageFailure('x')),
        new StorageFailure('x'),
      ],
      [
        'the staff cannot be read',
        (s: ReturnType<typeof setup>) =>
          s.repositories.staff.failOn('list', new StorageFailure('x')),
        new StorageFailure('x'),
      ],
      [
        'the agent types cannot be read',
        (s: ReturnType<typeof setup>) =>
          s.repositories.agentTypes.failOn('list', new StorageFailure('x')),
        new StorageFailure('x'),
      ],
      [
        'the agent cannot start',
        (s: ReturnType<typeof setup>) => {
          s.runtime.nextFailure = new HarnessUnavailableFailure('harness-1', 'no agent');
        },
        new HarnessUnavailableFailure('harness-1', 'no agent'),
      ],
    ])('leaves nothing behind when %s', async (_, arrange, expected) => {
      // Arrange
      const office = setup();
      await arrange(office);

      // Act
      const [, failure] = await office.chats.start('floor-1', 'Hi');

      // Assert
      expect({
        failure,
        chats: office.chats.list(),
        saved: (await office.repositories.chats.list())[0],
      }).toEqual({
        failure: expected,
        chats: [],
        saved: [],
      });
    });
  });

  describe('markNotFromConsole', () => {
    it('writes a mark into the chat’s conversation, and ignores a chat that is not there', async () => {
      // Arrange
      const { chats, said } = setup();
      await chats.start('floor-1', 'Hi');

      // Act
      chats.markNotFromConsole('chat-1');
      chats.markNotFromConsole('nope');

      // Assert
      expect(await said('chat-1')).toEqual(['user', 'unpaired']);
    });
  });

  describe('send', () => {
    it('sends another message to the open agent', async () => {
      // Arrange
      const { chats, runtime } = setup();
      await chats.start('floor-1', 'Hi');
      runtime.sessions[0]!.finishTurn();
      await settle();

      // Act
      const [, failure] = await chats.send('chat-1', 'And then?');

      // Assert
      expect({
        failure,
        opened: runtime.requests.length,
        prompts: runtime.sessions[0]!.prompts,
      }).toEqual({
        failure: undefined,
        opened: 1,
        prompts: ['Hi', 'And then?'],
      });
    });

    it('opens a saved chat’s agent again, resuming its session', async () => {
      // Arrange
      const { chats, runtime, said } = setup([aChat()]);
      await chats.load();

      // Act
      await chats.send('old', 'Where were we?');

      // Assert
      expect({ resume: runtime.requests[0]!.resumeSessionId, said: await said('old') }).toEqual({
        resume: 'saved-session',
        said: ['user'],
      });
    });

    it('says so when the agent could not resume the chat’s session', async () => {
      // Arrange
      const { chats, runtime, said, repositories } = setup([aChat()]);
      await chats.load();
      runtime.supportsResume = false;

      // Act
      await chats.send('old', 'Where were we?');

      // Assert
      expect({
        said: await said('old'),
        saved: (await repositories.chats.get('old'))[0]?.sessionId,
      }).toEqual({
        said: ['warning: office:chat-not-resumed', 'user'],
        saved: 'session-1',
      });
    });

    it('fails when the agent cannot open again', async () => {
      // Arrange
      const { chats, runtime } = setup([aChat()]);
      await chats.load();
      runtime.nextFailure = new HarnessUnavailableFailure('harness-1', 'no agent');

      // Act
      const [, failure] = await chats.send('old', 'Hi');

      // Assert
      expect(failure).toEqual(new HarnessUnavailableFailure('harness-1', 'no agent'));
    });

    it('steers a chat that answers: the answer ends and the message goes at once', async () => {
      // Arrange
      const { chats, runtime, said } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0]!;

      // Act
      const [, failure] = await chats.send('chat-1', 'Shorter, please');
      await settle();
      const steered = chats.list()[0]?.working;
      session.finishTurn();
      await settle();

      // Assert
      expect({
        failure,
        cancelled: session.cancelled,
        prompts: session.prompts,
        said: await said('chat-1'),
        steered,
        working: chats.list()[0]?.working,
      }).toEqual({
        failure: undefined,
        cancelled: 1,
        prompts: ['Hi', '[Added while you worked] Shorter, please'],
        said: ['user', 'user'],
        steered: true,
        working: false,
      });
    });

    it('notes a steered turn that failed instead of sending the message', async () => {
      // Arrange
      const { chats, runtime, said } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.sessions[0]!;
      session.holdCancel = true;
      await chats.send('chat-1', 'Shorter');

      // Act
      session.failTurn('the agent crashed');
      await settle();

      // Assert
      expect({ said: await said('chat-1'), prompts: session.prompts }).toEqual({
        said: ['user', 'error: the agent crashed'],
        prompts: ['Hi'],
      });
    });

    it('refuses a second message while one already waits to steer, to a chat that is gone, and an empty one', async () => {
      // Arrange
      const { chats, runtime } = setup();
      await chats.start('floor-1', 'Hi');
      runtime.sessions[0]!.holdCancel = true;
      await chats.send('chat-1', 'More');

      // Act
      const failures = [
        (await chats.send('chat-1', 'More'))[1],
        (await chats.send('nope', 'More'))[1],
        (await chats.send('chat-1', ' '))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new FloorChatBusyFailure('chat-1'),
        new FloorChatNotFoundFailure('nope'),
        new InvalidChatMessageFailure('Write something to send.'),
      ]);
    });
  });

  describe('open agents', () => {
    it(`keeps at most ${MAX_OPEN_CHATS_PER_FLOOR} idle agents open per floor, closing the one used longest ago`, async () => {
      // Arrange
      const { chats, runtime } = setup();
      for (const text of ['One', 'Two', 'Three']) {
        await chats.start('floor-1', text);
        runtime.sessions.at(-1)!.finishTurn();
        await settle();
      }
      await chats.send('chat-1', 'One again');
      runtime.sessions[0]!.finishTurn();
      await settle();
      await chats.start('floor-2', 'Elsewhere');

      // Act
      await chats.start('floor-1', 'Four');
      await settle();

      // Assert
      expect(runtime.sessions.map((session) => [session.id, session.closed])).toEqual([
        ['session-1', false],
        ['session-2', true],
        ['session-3', false],
        ['session-4', false],
        ['session-5', false],
      ]);
    });

    it('never closes an agent still answering', async () => {
      // Arrange
      const { chats, runtime } = setup();
      for (const text of ['One', 'Two', 'Three']) await chats.start('floor-1', text);

      // Act
      await chats.start('floor-1', 'Four');
      await settle();

      // Assert
      expect(runtime.sessions.map((session) => session.closed)).toEqual([
        false,
        false,
        false,
        false,
      ]);
    });
  });

  describe('context', () => {
    const record = {
      at: TEST_NOW,
      reason: 'between-turns',
      before: 160_000,
      after: 30_000,
    } as const;

    it('keeps a chat’s context size, compacting mark and compactions, and shows a compaction as the office’s', async () => {
      // Arrange
      const { chats, runtime, events, said } = setup();
      await chats.start('floor-1', 'Hi');
      const session = runtime.lastSession;
      const published = events.ofType('office.changed').length;

      // Act
      session.emit({ type: 'usage', usage: { used: 160_000, size: 200_000 } });
      session.emit({ type: 'compacting', active: true });
      const compacting = chats.list()[0]?.compacting;
      session.emit({ type: 'compaction', record });
      session.emit({ type: 'compacting', active: false });

      // Assert
      const chat = chats.list()[0]!;
      expect({
        compacting,
        context: [chat.usage, 'compacting' in chat, chat.compactions],
        published: events.ofType('office.changed').length - published,
        said: await said('chat-1'),
      }).toEqual({
        compacting: true,
        context: [{ used: 160_000, size: 200_000 }, false, [record]],
        published: 4,
        said: ['user', 'compaction'],
      });
    });

    it('counts the office’s compactions of a chat in the ledger, under the chat and the person asked', async () => {
      // Arrange
      const compactions: Parameters<NonNullable<TokenRecorder['recordCompaction']>>[0][] = [];
      const { chats, runtime, repositories } = setup([], {
        record: () => undefined,
        recordCompaction: (each) => compactions.push(each),
      });
      await repositories.staff.save(aStaffMember({ id: 'tess', name: 'Tess' }));
      await chats.start('floor-1', 'Hi');
      await chats.start('floor-1', 'And you?', 'tess');

      // Act
      runtime.sessions[0]!.emit({ type: 'compaction', record });
      runtime.sessions[1]!.emit({ type: 'compaction', record });

      // Assert
      expect(compactions.map((each) => each.subject)).toEqual([
        { kind: 'chat', id: 'chat-1', title: 'Hi' },
        { kind: 'chat', id: 'chat-2', title: 'And you?', staffId: 'tess' },
      ]);
      expect(compactions[0]).toEqual({ floorId: 'floor-1', subject: expect.anything(), record });
    });

    it('forgets the compacting mark of a chat whose agent closes', async () => {
      // Arrange
      const { chats, runtime } = setup();
      await chats.start('floor-1', 'Hi');
      runtime.lastSession.emit({ type: 'compacting', active: true });

      // Act
      runtime.lastSession.failTurn('The agent failed');
      await settle();

      // Assert
      expect({
        closed: runtime.lastSession.closed,
        compacting: chats.list()[0]?.compacting,
      }).toEqual({
        closed: true,
        compacting: undefined,
      });
    });

    it('ignores what the agent of a deleted chat still reports', async () => {
      // Arrange
      const { chats, runtime, events } = setup();
      await chats.start('floor-1', 'Hi');
      await chats.delete('chat-1');
      const published = events.events.length;

      // Act
      runtime.lastSession.emit({ type: 'compaction', record });
      runtime.lastSession.emit({ type: 'usage', usage: { used: 10, size: 100 } });

      // Assert
      expect({ published: events.events.length - published, list: chats.list() }).toEqual({
        published: 0,
        list: [],
      });
    });

    it('forgets the context size of a chat whose session starts over', async () => {
      // Arrange
      const { chats, runtime } = setup([aChat()]);
      runtime.supportsResume = false;
      await chats.load();
      await chats.send('old', 'Hi');
      runtime.lastSession.emit({ type: 'usage', usage: { used: 10, size: 100 } });
      runtime.lastSession.failTurn('The agent failed');
      await settle();
      const before = chats.list()[0]?.usage;

      // Act
      await chats.send('old', 'Again');

      // Assert
      expect({ before, after: chats.list()[0]?.usage }).toEqual({
        before: { used: 10, size: 100 },
        after: undefined,
      });
    });
  });

  describe('stop, delete and close', () => {
    it('stops the answer being written, and does nothing when there is none', async () => {
      // Arrange
      const { chats, runtime } = setup();
      await chats.start('floor-1', 'Hi');

      // Act
      const results = [
        await chats.stop('chat-1'),
        await chats.stop('chat-1'),
        await chats.stop('nope'),
      ];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        cancelled: runtime.sessions[0]!.cancelled,
      }).toEqual({
        failures: [undefined, undefined, new FloorChatNotFoundFailure('nope')],
        cancelled: 1,
      });
    });

    it('deletes a chat with what was said, even while it answers', async () => {
      // Arrange
      const { chats, runtime, store, repositories, events } = setup();
      await chats.start('floor-1', 'Hi');
      await settle();

      // Act
      const [, failure] = await chats.delete('chat-1');
      runtime.sessions[0]!.finishTurn();
      await settle();

      // Assert
      expect({
        failure,
        chats: chats.list(),
        closed: runtime.sessions[0]!.closed,
        transcript: store.transcripts.has('chat-1'),
        saved: (await repositories.chats.list())[0],
        transcriptRead: (await chats.transcript('chat-1'))[1],
        told: events.ofType('office.changed').length > 0,
        missing: (await chats.delete('chat-1'))[1],
      }).toEqual({
        failure: undefined,
        chats: [],
        closed: true,
        transcript: false,
        saved: [],
        transcriptRead: new FloorChatNotFoundFailure('chat-1'),
        told: true,
        missing: new FloorChatNotFoundFailure('chat-1'),
      });
    });

    it('writes nothing for a chat deleted while its agent was opening', async () => {
      // Arrange
      const { chats, runtime, store } = setup([aChat()]);
      await chats.load();
      let opened!: () => void;
      const gate = new Promise<void>((resolve) => {
        opened = resolve;
      });
      const open = runtime.openSession.bind(runtime);
      vi.spyOn(runtime, 'openSession').mockImplementation(async (request) => {
        await gate;
        return open(request);
      });
      const rejections: unknown[] = [];
      const onRejection = (reason: unknown) => rejections.push(reason);
      process.on('unhandledRejection', onRejection);

      // Act
      const sending = chats.send('old', 'Hello');
      await settle();
      await chats.delete('old');
      opened();
      const [, failure] = await sending;
      await settle();
      process.off('unhandledRejection', onRejection);

      // Assert
      expect({ failure, rejections, written: store.transcripts.size }).toEqual({
        failure: new FloorChatNotFoundFailure('old'),
        rejections: [],
        written: 0,
      });
    });

    it('closes the agent of a chat deleted while it opened, and writes and keeps nothing', async () => {
      // Arrange
      const { chats, runtime, store } = setup([aChat()]);
      await chats.load();
      runtime.supportsResume = false;
      let opened!: () => void;
      const gate = new Promise<void>((resolve) => {
        opened = resolve;
      });
      const open = runtime.openSession.bind(runtime);
      vi.spyOn(runtime, 'openSession').mockImplementation(async (request) => {
        await gate;
        return open(request);
      });

      // Act
      const sending = chats.send('old', 'Hello');
      await settle();
      await chats.delete('old');
      opened();
      const [, failure] = await sending;
      await settle();

      // Assert
      expect({
        failure,
        written: store.transcripts.size,
        closed: runtime.sessions[0]!.closed,
        listed: chats.list().length,
      }).toEqual({
        failure: new FloorChatNotFoundFailure('old'),
        written: 0,
        closed: true,
        listed: 0,
      });
    });

    it('deletes a chat whose agent is already closed', async () => {
      // Arrange
      const { chats } = setup([aChat()]);
      await chats.load();

      // Act
      const [, failure] = await chats.delete('old');

      // Assert
      expect({ failure, chats: chats.list() }).toEqual({ failure: undefined, chats: [] });
    });

    it('deletes a floor’s chats when it closes, and closes every agent on shutdown', async () => {
      // Arrange
      const { chats, runtime } = setup([aChat({ id: 'shop', floorId: 'floor-2' })]);
      await chats.load();
      await chats.start('floor-1', 'Hi');
      await chats.start('floor-2', 'Hello');

      // Act
      await chats.closeFloor('floor-1');
      await chats.shutdown();

      // Assert
      expect({
        left: chats.list().map((chat) => chat.id),
        closed: runtime.sessions.map((session) => session.closed),
      }).toEqual({ left: ['chat-2', 'shop'], closed: [true, true] });
    });
  });
});
