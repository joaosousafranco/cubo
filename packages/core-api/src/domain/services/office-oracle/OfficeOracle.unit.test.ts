import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aHarness } from '../../../../test/builders';
import { FakeAgentRuntime, type FakeAgentSession } from '../../../../test/FakeAgentRuntime';
import { FakeScratchSpace } from '../../../../test/FakeScratchSpace';
import { FixedSettings } from '../../../../test/FixedSettings';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import { FakeFolders, FixedClock } from '../../../../test/TestSystem';
import { AgentRequestFailure } from '../../models/AgentRequestFailure';
import type { Floor } from '../../models/Floor';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { OracleFailure } from '../../models/OracleFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { ToollessRefusedFailure } from '../../models/ToollessRefusedFailure';
import type { SessionRequest } from '../../ports/AgentRuntime';
import type { SecurityLog } from '../../ports/SecurityLog';
import {
  ANSWER_TIMEOUT_MS,
  CLOSE_LIMIT_MS,
  DIRECTOR_ANSWER_MS,
  MODE_LIMIT_MS,
  OfficeOracle,
  ORACLE_INSTRUCTIONS,
} from './OfficeOracle';

/** An oracle whose model has `timeoutMs` to answer. */
class TimedOracle extends OfficeOracle {
  constructor(
    runtime: FakeAgentRuntime,
    harnesses: InMemoryRepository<Harness>,
    scratch: FakeScratchSpace,
    floors: InMemoryRepository<Floor>,
    protected override readonly timeoutMs: number,
  ) {
    super(
      runtime,
      harnesses,
      new FixedSettings(),
      scratch,
      floors,
      new FakeFolders(FOLDERS),
      new FixedClock(),
      new TestModels().harnessRules,
      aLog(),
    );
  }
}

/** An oracle whose director has `directorMs` to answer. */
class QuickDirectorOracle extends OfficeOracle {
  protected override readonly directorMs = 30;
}

/** The folders on disk: the second floor's folder is gone. */
const FOLDERS = ['/work/orders-api', '/work/orders-api.worktrees/fix'];

function setup(timeoutMs?: number, quickDirector = false) {
  const runtime = new FakeAgentRuntime();
  const harnesses = new InMemoryRepository<Harness>([aHarness({ id: 'claude-code' })]);
  const scratch = new FakeScratchSpace();
  const floors = new InMemoryRepository<Floor>([
    aFloor({ id: 'floor-1', path: '/work/orders-api' }),
    aFloor({ id: 'floor-2', path: '/work/gone' }),
  ]);
  const oracle = quickDirector
    ? new QuickDirectorOracle(
        runtime,
        harnesses,
        new FixedSettings(),
        scratch,
        floors,
        new FakeFolders(FOLDERS),
        new FixedClock(),
        new TestModels().harnessRules,
        aLog(),
      )
    : timeoutMs === undefined
      ? new OfficeOracle(
          runtime,
          harnesses,
          new FixedSettings(),
          scratch,
          floors,
          new FakeFolders(FOLDERS),
          new FixedClock(),
          new TestModels().harnessRules,
          aLog(),
        )
      : new TimedOracle(runtime, harnesses, scratch, floors, timeoutMs);
  return { runtime, harnesses, scratch, floors, oracle };
}

describe('OfficeOracle', () => {
  describe('happy path', () => {
    it("opens a question about a floor in the floor's folder and makes no scratch folder", async () => {
      // Arrange
      const { runtime, scratch, oracle } = setup();

      // Act
      const answering = oracle.ask({ kind: 'triage', instruction: 'Which?', floorId: 'floor-1' });
      await flush();
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
      runtime.lastSession.finishTurn();
      const [answer] = await answering;

      // Assert
      expect({
        answer,
        cwd: runtime.requests[0]?.cwd,
        created: scratch.created,
        removed: scratch.removed,
      }).toEqual({ answer: 'ok', cwd: '/work/orders-api', created: [], removed: [] });
    });
  });

  describe('happy path, a task folder', () => {
    it.each([
      ['the task’s folder', '/work/orders-api.worktrees/fix', '/work/orders-api.worktrees/fix'],
      [
        'the floor’s folder when the task’s is gone from disk',
        '/work/gone-task',
        '/work/orders-api',
      ],
    ])('opens in %s', async (_name, folder, expected) => {
      // Arrange
      const { runtime, scratch, oracle } = setup();

      // Act
      const answering = oracle.ask({
        kind: 'lead',
        instruction: 'Which?',
        floorId: 'floor-1',
        folder,
      });
      await flush();
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
      runtime.lastSession.finishTurn();
      await answering;

      // Assert
      expect({ cwd: runtime.requests[0]?.cwd, created: scratch.created }).toEqual({
        cwd: expected,
        created: [],
      });
    });
  });

  describe('error handling', () => {
    it('falls back to a scratch folder, removed after, when the task’s folder and the floor’s are both gone', async () => {
      // Arrange
      const { runtime, scratch, oracle } = setup();

      // Act
      const answering = oracle.ask({
        kind: 'lead',
        instruction: 'Which?',
        floorId: 'floor-2',
        folder: '/work/gone-task',
      });
      await flush();
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
      runtime.lastSession.finishTurn();
      await answering;

      // Assert
      expect({ cwd: runtime.requests[0]?.cwd, removed: scratch.removed }).toEqual({
        cwd: '/scratch/lead-1',
        removed: ['/scratch/lead-1'],
      });
    });

    it.each([
      ['the floor is gone', 'floor-9', false],
      ['the floors cannot be read', 'floor-1', true],
      ['the floor’s folder is gone from disk', 'floor-2', false],
    ])('falls back to a scratch folder when %s', async (_name, floorId, unreadable) => {
      // Arrange
      const { runtime, scratch, floors, oracle } = setup();
      if (unreadable) floors.failOn('get', new StorageFailure(new Error('disk')));

      // Act
      const answering = oracle.ask({ kind: 'triage', instruction: 'Which?', floorId });
      await flush();
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
      runtime.lastSession.finishTurn();
      await answering;

      // Assert
      expect({ cwd: runtime.requests[0]?.cwd, removed: scratch.removed }).toEqual({
        cwd: '/scratch/triage-1',
        removed: ['/scratch/triage-1'],
      });
    });
  });

  it('asks the office harness in a scratch folder and returns the agent reply', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();

    // Act
    const answering = oracle.ask({ kind: 'triage', instruction: 'Which type?' });
    await flush();
    const session = runtime.lastSession;
    session.emit({ type: 'message', role: 'thought', text: 'Hmm' });
    session.emit({ type: 'message', role: 'agent', text: 'type: ' });
    session.emit({ type: 'message', role: 'agent', text: 'developer\n' });
    session.finishTurn();
    const [answer] = await answering;

    // Assert
    expect({
      answer,
      cwd: runtime.requests[0]?.cwd,
      harness: runtime.requests[0]?.harness.id,
      instructions: runtime.requests[0]?.instructions,
      prompts: session.prompts,
      closed: session.closed,
      removed: scratch.removed,
    }).toEqual({
      answer: 'type: developer',
      cwd: '/scratch/triage-1',
      harness: 'claude-code',
      instructions: ORACLE_INSTRUCTIONS,
      prompts: ['Which type?'],
      closed: true,
      removed: ['/scratch/triage-1'],
    });
  });

  it.each([
    [
      [
        { id: 'yes', name: 'Allow', kind: 'allow_once' as const },
        { id: 'no', name: 'Reject', kind: 'reject_once' as const },
      ],
      { outcome: 'selected', optionId: 'no' },
    ],
    [[{ id: 'never', name: 'Never', kind: 'reject_always' as const }], { outcome: 'cancelled' }],
    [[{ id: 'yes', name: 'Allow', kind: 'allow_once' as const }], { outcome: 'cancelled' }],
  ])('refuses every tool the agent asks for (%#)', async (options, decision) => {
    // Arrange
    const { runtime, oracle } = setup();
    void oracle.ask({ kind: 'name', instruction: 'Name it' });
    await flush();

    // Act
    const answered = await runtime.lastSession.requestPermission({
      id: 'p1',
      title: 'Run ls',
      options,
    });

    // Assert
    expect(answered).toEqual(decision);
  });

  it('fails when the agent gives no answer', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const answering = oracle.ask({ kind: 'name', instruction: 'Name it' });
    await flush();

    // Act
    runtime.lastSession.finishTurn();
    const [, failure] = await answering;

    // Assert
    expect(failure).toEqual(new OracleFailure('the model gave no answer'));
  });

  it('fails when the turn fails', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const answering = oracle.ask({ kind: 'name', instruction: 'Name it' });
    await flush();

    // Act
    runtime.lastSession.failTurn('rate limited');
    const [, failure] = await answering;

    // Assert
    expect(failure).toEqual(new OracleFailure('rate limited'));
  });

  it('tells that the harness needs a sign-in when its sign-in ran out and the question asks for one', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const answering = oracle.ask({ kind: 'interview', instruction: 'What is in the folder?' });
    await flush();

    // Act
    runtime.lastSession.failTurn(
      new HarnessAuthenticationFailure('claude-code', 'Authentication required'),
    );
    const [, failure] = await answering;

    // Assert
    expect(failure).toEqual(
      new HarnessAuthenticationFailure('claude-code', 'Authentication required'),
    );
  });

  it('fails when the harness cannot start', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    runtime.nextFailure = new HarnessUnavailableFailure('claude-code', 'not installed');

    // Act
    const [, failure] = await oracle.ask({ kind: 'name', instruction: 'Name it' });

    // Assert
    expect({ failure, removed: scratch.removed }).toEqual({
      failure: new OracleFailure('not installed'),
      removed: ['/scratch/name-1'],
    });
  });

  it('tells that the harness needs a sign-in, so the person can sign in, instead of a bare message', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    runtime.nextFailure = new HarnessAuthenticationFailure(
      'claude-code',
      'Authentication required',
    );

    // Act
    const [, failure] = await oracle.ask({
      kind: 'interview',
      instruction: 'What is in the folder?',
    });

    // Assert
    expect(failure).toEqual(
      new HarnessAuthenticationFailure('claude-code', 'Authentication required'),
    );
  });

  it('fails when the office harness is not registered', async () => {
    // Arrange
    const { harnesses, oracle } = setup();
    await harnesses.remove('claude-code');

    // Act
    const [, failure] = await oracle.ask({ kind: 'name', instruction: 'Name it' });

    // Assert
    expect(failure).toEqual(new OracleFailure('the harness "claude-code" is not registered'));
  });

  it('fails when the harnesses cannot be read', async () => {
    // Arrange
    const { harnesses, oracle } = setup();
    harnesses.failOn('get', new StorageFailure(new Error('disk')));

    // Act
    const [, failure] = await oracle.ask({ kind: 'name', instruction: 'Name it' });

    // Assert
    expect(failure).toEqual(new OracleFailure('the office could not read its harnesses'));
  });

  it('cancels the turn when the model takes too long', async () => {
    // Arrange
    vi.useFakeTimers();
    const { runtime, oracle } = setup(1000);
    const answering = oracle.ask({ kind: 'triage', instruction: 'Which type?' });
    await vi.advanceTimersByTimeAsync(0);

    // Act
    await vi.advanceTimersByTimeAsync(1000);
    const [, failure] = await answering;
    vi.useRealTimers();

    // Assert
    expect({
      failure,
      cancelled: runtime.lastSession.cancelled,
      closed: runtime.lastSession.closed,
    }).toEqual({
      failure: new OracleFailure('the model did not answer within 1 seconds'),
      cancelled: 1,
      closed: true,
    });
  });

  it('cancels the turn when the question is cancelled', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const cancel = new AbortController();
    const answering = oracle.ask({
      kind: 'triage',
      instruction: 'Which type?',
      signal: cancel.signal,
    });
    await flush();

    // Act
    cancel.abort();
    const [, failure] = await answering;

    // Assert
    expect({ failure, cancelled: runtime.lastSession.cancelled }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      cancelled: 1,
    });
  });

  it('asks nothing when the question was cancelled before it started', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const cancel = new AbortController();
    cancel.abort();

    // Act
    const [, failure] = await oracle.ask({
      kind: 'triage',
      instruction: 'Which type?',
      signal: cancel.signal,
    });

    // Assert
    expect({ failure, sessions: runtime.sessions.length }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      sessions: 0,
    });
  });

  it('asks background questions one at a time', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const first = oracle.askInLine({ kind: 'name', instruction: 'First' });
    const second = oracle.askInLine({ kind: 'name', instruction: 'Second' });
    await flush();
    const sessionsWhileFirstRuns = runtime.sessions.length;

    // Act
    runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'One' });
    runtime.lastSession.finishTurn();
    await first;
    await flush();
    runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'Two' });
    runtime.lastSession.finishTurn();

    // Assert
    expect({ sessionsWhileFirstRuns, first: (await first)[0], second: (await second)[0] }).toEqual({
      sessionsWhileFirstRuns: 1,
      first: 'One',
      second: 'Two',
    });
  });

  it('asks a floor’s questions one at a time, while another floor and the office line go on', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const first = oracle.askInFloorLine({ kind: 'lead', instruction: 'A1', floorId: 'floor-1' });
    const second = oracle.askInFloorLine({ kind: 'lead', instruction: 'A2', floorId: 'floor-1' });
    const other = oracle.askInFloorLine({ kind: 'lead', instruction: 'B1', floorId: 'floor-2' });
    const background = oracle.askInLine({ kind: 'name', instruction: 'N1' });
    await flush();
    const prompts = () => runtime.sessions.map((session) => session.prompts[0]).sort();
    const whileFirstRuns = prompts();

    // Act
    const firstSession = runtime.sessions.find((session) => session.prompts[0] === 'A1');
    firstSession?.emit({ type: 'message', role: 'agent', text: 'one' });
    firstSession?.finishTurn();
    await first;
    await flush();
    const afterFirst = prompts();
    const secondSession = runtime.sessions.find((session) => session.prompts[0] === 'A2');
    secondSession?.emit({ type: 'message', role: 'agent', text: 'two' });
    secondSession?.finishTurn();

    // Assert
    expect({
      whileFirstRuns,
      afterFirst,
      first: (await first)[0],
      second: (await second)[0],
    }).toEqual({
      whileFirstRuns: ['A1', 'B1', 'N1'],
      afterFirst: ['A1', 'A2', 'B1', 'N1'],
      first: 'one',
      second: 'two',
    });
    await oracle.shutdown();
    await Promise.all([other, background]);
  });

  it('gives a director its own time to answer, not the office’s', async () => {
    // Arrange
    vi.useFakeTimers();
    const { runtime, oracle } = setup();
    const answering = oracle.askInFloorLine({
      kind: 'lead',
      instruction: 'A1',
      floorId: 'floor-1',
    });
    await vi.advanceTimersByTimeAsync(0);

    // Act
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS + 1000);
    const stillAsking = runtime.lastSession.cancelled === 0;
    await vi.advanceTimersByTimeAsync(DIRECTOR_ANSWER_MS - ANSWER_TIMEOUT_MS);
    const [, failure] = await answering;
    vi.useRealTimers();

    // Assert
    expect({ stillAsking, failure }).toEqual({
      stillAsking: true,
      failure: new OracleFailure('the model did not answer within 120 seconds'),
    });
  });

  it('never opens a director’s question whose time ran out waiting in line', async () => {
    // Arrange
    const { runtime, oracle } = setup(undefined, true);
    const original = runtime.openSession.bind(runtime);
    vi.spyOn(runtime, 'openSession').mockImplementationOnce(async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return original(request);
    });
    const first = oracle.askInFloorLine({ kind: 'lead', instruction: 'A1', floorId: 'floor-1' });
    const second = oracle.askInFloorLine({ kind: 'lead', instruction: 'A2', floorId: 'floor-1' });

    // Act
    const [, firstFailure] = await first;
    const [, secondFailure] = await second;

    // Assert
    expect({
      firstFailure,
      secondFailure,
      prompts: runtime.sessions.map((session) => session.prompts[0]),
    }).toEqual({
      firstFailure: new OracleFailure('the question was cancelled'),
      secondFailure: new OracleFailure('the question was cancelled'),
      // The first had its time run out while its session opened, so nothing was sent to it either.
      prompts: [undefined],
    });
  });

  it('writes a director’s instruction when its turn in the line comes', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    let written = 0;
    const answering = oracle.askInFloorLine({
      kind: 'lead',
      floorId: 'floor-1',
      instruction: async () => {
        written += 1;
        return 'Written late';
      },
    });
    const writtenAtOnce = written;

    // Act
    await flush();
    runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
    runtime.lastSession.finishTurn();

    // Assert
    expect({
      writtenAtOnce,
      written,
      prompt: runtime.lastSession.prompts[0],
      answer: (await answering)[0],
    }).toEqual({ writtenAtOnce: 0, written: 1, prompt: 'Written late', answer: 'ok' });
  });

  describe('error handling, a briefing that throws', () => {
    it('answers that question with a failure, and the floor’s next question still runs', async () => {
      // Arrange
      const { runtime, oracle } = setup();
      const broken = oracle.askInFloorLine({
        kind: 'lead',
        floorId: 'floor-1',
        instruction: async () => {
          throw new Error('the cards could not be read');
        },
      });
      const next = oracle.askInFloorLine({ kind: 'lead', floorId: 'floor-1', instruction: 'A2' });

      // Act
      const [, failure] = await broken;
      await flush();
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
      runtime.lastSession.finishTurn();

      // Assert
      expect({ failure, next: (await next)[0], prompts: runtime.sessions.length }).toEqual({
        failure: new OracleFailure('the question could not be written'),
        next: 'ok',
        prompts: 1,
      });
      await expect(oracle.shutdown()).resolves.toBeUndefined();
    });
  });

  it('stops a director’s question when the one asking cancels it, and waits for the floor’s line on shutdown', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const cancel = new AbortController();
    const asking = oracle.askInFloorLine({
      kind: 'lead',
      instruction: 'A1',
      floorId: 'floor-1',
      signal: cancel.signal,
    });
    const queued = oracle.askInFloorLine({ kind: 'lead', instruction: 'A2', floorId: 'floor-1' });
    await flush();

    // Act
    cancel.abort();
    const [, cancelled] = await asking;
    await oracle.shutdown();

    // Assert
    expect({
      cancelled,
      queued: (await queued)[1],
      sessions: runtime.sessions.map((session) => session.closed),
    }).toEqual({
      cancelled: new OracleFailure('the question was cancelled'),
      queued: new OracleFailure('the question was cancelled'),
      sessions: [true, true],
    });
  });

  it('cancels what it is asking on shutdown, and waits until its scratch folder is gone and the line is empty', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    const asking = oracle.ask({ kind: 'triage', instruction: 'Which type?' });
    const naming = oracle.askInLine({ kind: 'name', instruction: 'First' });
    const queued = oracle.askInLine({ kind: 'name', instruction: 'Second' });
    await flush();

    // Act
    const removedOnShutdown = await oracle.shutdown().then(() => [...scratch.removed]);

    // Assert
    expect({
      removedOnShutdown,
      sessions: runtime.sessions.map((session) => ({
        cancelled: session.cancelled,
        closed: session.closed,
      })),
      asking: (await asking)[1],
      naming: (await naming)[1],
      queued: (await queued)[1],
      created: scratch.created,
    }).toEqual({
      removedOnShutdown: ['/scratch/triage-1', '/scratch/name-2'],
      sessions: [
        { cancelled: 1, closed: true },
        { cancelled: 1, closed: true },
      ],
      asking: new OracleFailure('the question was cancelled'),
      naming: new OracleFailure('the question was cancelled'),
      queued: new OracleFailure('the office is closing'),
      created: ['/scratch/triage-1', '/scratch/name-2'],
    });
  });

  it('asks nothing once shut down', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    await oracle.shutdown();

    // Act
    const [, failure] = await oracle.ask({ kind: 'triage', instruction: 'Which type?' });

    // Assert
    expect({ failure, sessions: runtime.sessions.length, created: scratch.created }).toEqual({
      failure: new OracleFailure('the office is closing'),
      sessions: 0,
      created: [],
    });
  });

  it('cancels on shutdown a question still opening its session', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    const asking = oracle.ask({ kind: 'triage', instruction: 'Which type?' });

    // Act
    await oracle.shutdown();

    // Assert
    expect({
      failure: (await asking)[1],
      cancelled: runtime.lastSession.cancelled,
      closed: runtime.lastSession.closed,
      removed: scratch.removed,
    }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      cancelled: 1,
      closed: true,
      removed: ['/scratch/triage-1'],
    });
  });
});

/** A runtime whose sessions open only when the test says so. */
class SlowRuntime extends FakeAgentRuntime {
  open: () => void = () => undefined;
  private readonly opened = new Promise<void>((resolve) => {
    this.open = resolve;
  });

  override async openSession(request: SessionRequest) {
    await this.opened;
    return super.openSession(request);
  }
}

/** A runtime whose sessions refuse a change of model. */
class RefusingModelRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.requestFailure = new AgentRequestFailure('unknown model');
    return opened;
  }
}

/** A runtime whose sessions never answer a change of model. */
class StuckModelRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.setModel = () => new Promise(() => undefined);
    return opened;
  }
}

const LIMIT_MS = 30_000;
const TOKENS: TurnTokens = { input: 1500, output: 40, cachedRead: 0, cachedWrite: 0, total: 1540 };
const MEASURED = { kind: 'rule-review', instruction: 'Which rules?', timeoutMs: LIMIT_MS };

const aLog = () => mock<SecurityLog>({ toollessRefused: vi.fn() });

function measuring(runtime = new FakeAgentRuntime(), harness: Partial<Harness> = {}, log = aLog()) {
  const scratch = new FakeScratchSpace();
  const clock = new FixedClock('2026-12-27T10:00:00.000Z');
  const oracle = new OfficeOracle(
    runtime,
    new InMemoryRepository<Harness>([aHarness({ id: 'claude-code', ...harness })]),
    new FixedSettings(),
    scratch,
    new InMemoryRepository<Floor>([aFloor({ id: 'floor-1', path: '/work/orders-api' })]),
    new FakeFolders(FOLDERS),
    clock,
    new TestModels().harnessRules,
    log,
  );
  return { runtime, scratch, clock, oracle };
}

function reply(runtime: FakeAgentRuntime, tokens?: TurnTokens): void {
  runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'ok' });
  runtime.lastSession.finishTurn('end_turn', tokens);
}

describe('OfficeOracle, a measured question in a folder of its own', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('happy path', () => {
    it('opens in a scratch folder, removed after, whatever folder and floor the question names', async () => {
      // Arrange
      const { runtime, scratch, oracle } = measuring();

      // Act
      const answering = oracle.ask({
        kind: 'rule-review',
        instruction: 'Which rules?',
        scratchOnly: true,
        floorId: 'floor-1',
        folder: '/work/orders-api.worktrees/fix',
      });
      await flush();
      reply(runtime);
      await answering;

      // Assert
      expect({ cwd: runtime.requests[0]?.cwd, removed: scratch.removed }).toEqual({
        cwd: '/scratch/rule-review-1',
        removed: ['/scratch/rule-review-1'],
      });
    });

    it('answers with the text, the tokens, the tier’s model and how long it took', async () => {
      // Arrange
      const { runtime, clock, oracle } = measuring(new FakeAgentRuntime(), {
        tierMap: { standard: 'sonnet' },
      });

      // Act
      const answering = oracle.askMeasured({ ...MEASURED, tier: 'standard' });
      await flush();
      clock.set('2026-12-27T10:00:02.400Z');
      reply(runtime, TOKENS);
      const [answer] = await answering;

      // Assert
      expect({ answer, models: runtime.lastSession.models }).toEqual({
        answer: { text: 'ok', tokens: TOKENS, modelId: 'sonnet', ms: 2400 },
        models: ['sonnet'],
      });
    });

    it.each([
      ['the harness maps no model to the tier', { pro: 'opus' }, []],
      ['the harness refuses the tier’s model', { standard: 'gone' }, ['gone']],
    ])('runs the harness’s default model when %s', async (_case, tierMap, models) => {
      // Arrange
      const { runtime, oracle } = measuring(new RefusingModelRuntime(), { tierMap });

      // Act
      const answering = oracle.askMeasured({ ...MEASURED, tier: 'standard' });
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect({ answer, models: runtime.lastSession.models }).toEqual({
        answer: { text: 'ok', ms: 0 },
        models,
      });
    });

    it('gives an unmeasured question the whole of its time for the turn, after its session opened', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = new SlowRuntime();
      const { oracle } = measuring(runtime);
      const answering = oracle.ask(MEASURED);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      runtime.open();
      await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect(answer).toBe('ok');
    });
  });

  describe('error handling', () => {
    it('is still waiting just before its limit, and stops at it', async () => {
      // Arrange
      vi.useFakeTimers();
      const { runtime, oracle } = measuring();
      let settled = false;
      const answering = oracle.askMeasured(MEASURED).finally(() => {
        settled = true;
      });

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
      const early = settled;
      await vi.advanceTimersByTimeAsync(1);
      const [, failure] = await answering;

      // Assert
      expect({ early, failure, cancelled: runtime.lastSession.cancelled }).toEqual({
        early: false,
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        cancelled: 1,
      });
    });

    it('counts the time its session takes to open, and closes the session that opens too late', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = new SlowRuntime();
      const { scratch, oracle } = measuring(runtime);
      const answering = oracle.askMeasured(MEASURED);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;
      runtime.open();
      await vi.advanceTimersByTimeAsync(0);

      // Assert
      expect({
        failure,
        closed: runtime.lastSession.closed,
        prompts: runtime.lastSession.prompts,
        removed: scratch.removed,
      }).toEqual({
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        closed: true,
        prompts: [],
        removed: ['/scratch/rule-review-1'],
      });
    });

    it('sends nothing when the model cannot be changed in time', async () => {
      // Arrange
      vi.useFakeTimers();
      const { runtime, oracle } = measuring(new StuckModelRuntime(), {
        tierMap: { standard: 'sonnet' },
      });
      const answering = oracle.askMeasured({ ...MEASURED, tier: 'standard' });

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;

      // Assert
      expect({
        failure,
        prompts: runtime.lastSession.prompts,
        closed: runtime.lastSession.closed,
      }).toEqual({
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        prompts: [],
        closed: true,
      });
    });

    it('stops when it is cancelled', async () => {
      // Arrange
      const { oracle } = measuring(new SlowRuntime());
      const cancel = new AbortController();
      const answering = oracle.askMeasured({ ...MEASURED, signal: cancel.signal });
      await flush();

      // Act
      cancel.abort();
      const [, failure] = await answering;

      // Assert
      expect(failure).toEqual(new OracleFailure('the question was cancelled', 'cancelled'));
    });

    it('passes on why there is no answer', async () => {
      // Arrange
      const runtime = new FakeAgentRuntime();
      runtime.nextFailure = new HarnessAuthenticationFailure('claude-code', 'sign in');
      const { oracle } = measuring(runtime);

      // Act
      const [, failure] = await oracle.askMeasured(MEASURED);

      // Assert
      expect(failure).toBeInstanceOf(HarnessAuthenticationFailure);
    });

    it('removes its scratch folder when the question fails by throwing', async () => {
      // Arrange
      const runtime = new FakeAgentRuntime();
      runtime.openSession = () => Promise.reject(new Error('broken'));
      const { scratch, oracle } = measuring(runtime);

      // Act
      const asking = oracle.ask({ kind: 'rule-review', instruction: 'Which rules?' });

      // Assert
      await expect(asking).rejects.toThrow('broken');
      expect(scratch.removed).toEqual(['/scratch/rule-review-1']);
    });
  });
});

/** A runtime whose sessions never answer a close or a cancel. */
class HungRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.close = () => new Promise(() => undefined);
    this.lastSession.cancel = () => new Promise(() => undefined);
    return opened;
  }
}

/** A runtime whose sessions close only when the test says so. */
class HeldCloseRuntime extends FakeAgentRuntime {
  release: () => void = () => undefined;

  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    const session = this.lastSession;
    session.close = () =>
      new Promise<void>((resolve) => {
        this.release = () => {
          session.closed = true;
          resolve();
        };
      });
    return opened;
  }
}

/** A runtime whose session fails to open, late. */
class BrokenSlowRuntime extends SlowRuntime {
  override async openSession(request: SessionRequest): ReturnType<SlowRuntime['openSession']> {
    await super.openSession(request);
    throw new Error('the harness crashed');
  }
}

describe('OfficeOracle, a measured question whose session misbehaves', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('happy path', () => {
    it('answers without waiting for the close, and removes its folder once the close is given up on', async () => {
      // Arrange
      vi.useFakeTimers();
      const { runtime, scratch, oracle } = measuring(new HungRuntime());
      const answering = oracle.askMeasured(MEASURED);
      await vi.advanceTimersByTimeAsync(0);

      // Act
      reply(runtime);
      const [answer] = await answering;
      const before = [...scratch.removed];
      await vi.advanceTimersByTimeAsync(CLOSE_LIMIT_MS);

      // Assert
      expect({ text: answer?.text, before, after: scratch.removed }).toEqual({
        text: 'ok',
        before: [],
        after: ['/scratch/rule-review-1'],
      });
    });

    it('waits on shutdown for a close still under way', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = new HeldCloseRuntime();
      const { scratch, oracle } = measuring(runtime);
      const answering = oracle.askMeasured(MEASURED);
      await vi.advanceTimersByTimeAsync(0);
      reply(runtime);
      await answering;
      let stopped = false;

      // Act
      const stopping = oracle.shutdown().then(() => {
        stopped = true;
      });
      await vi.advanceTimersByTimeAsync(CLOSE_LIMIT_MS - 1);
      const early = stopped;
      runtime.release();
      await stopping;

      // Assert
      expect({ early, closed: runtime.lastSession.closed, removed: scratch.removed }).toEqual({
        early: false,
        closed: true,
        removed: ['/scratch/rule-review-1'],
      });
    });
  });

  describe('error handling', () => {
    it('fails at its limit when the cancel and the close never answer', async () => {
      // Arrange
      vi.useFakeTimers();
      const { oracle } = measuring(new HungRuntime());
      const answering = oracle.askMeasured(MEASURED);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;

      // Assert
      expect(failure).toEqual(
        new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
      );
    });

    it.each(['max_tokens', 'max_turn_requests', 'refusal', 'cancelled'] as const)(
      'takes no answer from a turn that ended with %s',
      async (stopReason) => {
        // Arrange
        const { runtime, oracle } = measuring();
        const answering = oracle.askMeasured(MEASURED);
        await flush();
        runtime.lastSession.emit({ type: 'message', role: 'agent', text: '{"rules": []' });

        // Act
        runtime.lastSession.finishTurn(stopReason);
        const [, failure] = await answering;

        // Assert
        expect(failure).toEqual(
          new OracleFailure(`the model did not finish its answer (${stopReason})`),
        );
      },
    );

    it('cancels and closes the session when the question is aborted during its turn', async () => {
      // Arrange
      const { runtime, oracle } = measuring();
      const cancel = new AbortController();
      const answering = oracle.askMeasured({ ...MEASURED, signal: cancel.signal });
      await flush();

      // Act
      cancel.abort();
      const [, failure] = await answering;
      await flush();

      // Assert
      expect({
        failure,
        cancelled: runtime.lastSession.cancelled,
        closed: runtime.lastSession.closed,
      }).toEqual({
        failure: new OracleFailure('the question was cancelled', 'cancelled'),
        cancelled: 1,
        closed: true,
      });
    });

    it('sends no prompt when the question is stopped while the model is changed', async () => {
      // Arrange
      const cancel = new AbortController();
      const runtime = new FakeAgentRuntime();
      const open = runtime.openSession.bind(runtime);
      runtime.openSession = async (request) => {
        const opened = await open(request);
        runtime.lastSession.setModel = async () => {
          cancel.abort();
          return Ok(undefined);
        };
        return opened;
      };
      const { oracle } = measuring(runtime, { tierMap: { standard: 'sonnet' } });

      // Act
      const [, failure] = await oracle.askMeasured({
        ...MEASURED,
        tier: 'standard',
        signal: cancel.signal,
      });

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the question was cancelled', 'cancelled'),
        prompts: [],
      });
    });

    it('keeps its answer, and lets shutdown end, when its folder cannot be removed', async () => {
      // Arrange
      const { runtime, scratch, oracle } = measuring();
      scratch.remove = async () => {
        throw new Error('busy');
      };
      const answering = oracle.askMeasured(MEASURED);
      await flush();

      // Act
      reply(runtime);
      const [answer] = await answering;
      await oracle.shutdown();

      // Assert
      expect(answer?.text).toBe('ok');
    });

    it('closes a session that opens too late, and waits for that on shutdown', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = new SlowRuntime();
      const { oracle } = measuring(runtime);
      const answering = oracle.askMeasured(MEASURED);
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      await answering;

      // Act
      const stopping = oracle.shutdown();
      runtime.open();
      await stopping;

      // Assert
      expect(runtime.lastSession.closed).toBe(true);
    });

    it('swallows a session that fails to open too late, and does not hold shutdown for ever', async () => {
      // Arrange
      vi.useFakeTimers();
      const broken = new BrokenSlowRuntime();
      const never = new SlowRuntime();
      const failing = measuring(broken);
      const hanging = measuring(never);
      const asked = [failing, hanging].map(({ oracle }) => oracle.askMeasured(MEASURED));
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      await Promise.all(asked);

      // Act
      broken.open();
      const stopping = Promise.all([failing.oracle.shutdown(), hanging.oracle.shutdown()]);
      await vi.advanceTimersByTimeAsync(CLOSE_LIMIT_MS);

      // Assert
      await expect(stopping).resolves.toHaveLength(2);
    });
  });
});

/** A runtime whose sessions never answer a cancel. */
class HungCancelRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.cancel = () => new Promise(() => undefined);
    return opened;
  }
}

/** A runtime whose sessions fail to close. */
class FailingCloseRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.close = async () => {
      throw new Error('no close');
    };
    return opened;
  }
}

describe('OfficeOracle, ending a session', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('happy path', () => {
    it('returns an unmeasured question only once its session is closed', async () => {
      // Arrange
      const runtime = new HeldCloseRuntime();
      const { scratch, oracle } = measuring(runtime);
      let returned = false;
      const answering = oracle.ask({ kind: 'name', instruction: 'Name it' }).finally(() => {
        returned = true;
      });
      await flush();

      // Act
      reply(runtime);
      await flush();
      const early = returned;
      runtime.release();
      await answering;

      // Assert
      expect({ early, removed: scratch.removed }).toEqual({
        early: false,
        removed: ['/scratch/name-1'],
      });
    });

    it('takes an unmeasured answer the model did not finish', async () => {
      // Arrange
      const { runtime, oracle } = measuring();
      const answering = oracle.ask({ kind: 'name', instruction: 'Name it' });
      await flush();

      // Act
      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'Half a name' });
      runtime.lastSession.finishTurn('max_tokens');
      const [answer] = await answering;

      // Assert
      expect(answer).toBe('Half a name');
    });
  });

  describe('error handling', () => {
    it.each([
      ['an unmeasured', 'ask' as const],
      ['a measured', 'askMeasured' as const],
    ])('closes the session of %s question whose cancel never answers', async (_case, asking) => {
      // Arrange
      vi.useFakeTimers();
      const runtime = new HungCancelRuntime();
      const { scratch, oracle } = measuring(runtime);
      const answering = oracle[asking](MEASURED);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      await vi.advanceTimersByTimeAsync(CLOSE_LIMIT_MS);
      await answering;

      // Assert
      expect({ closed: runtime.lastSession.closed, removed: scratch.removed }).toEqual({
        closed: true,
        removed: ['/scratch/rule-review-1'],
      });
    });

    it('removes its scratch folder when the session fails to close', async () => {
      // Arrange
      const runtime = new FailingCloseRuntime();
      const { scratch, oracle } = measuring(runtime);
      const answering = oracle.ask({ kind: 'name', instruction: 'Name it' });
      const failed = expect(answering).rejects.toThrow('no close');
      await flush();

      // Act
      reply(runtime);

      // Assert
      await failed;
      expect(scratch.removed).toEqual(['/scratch/name-1']);
    });
  });
});

/** A session in a mode that does not ask, on a harness with the modes given. */
function inMode(currentModeId: string, ids: readonly string[], runtime = new FakeAgentRuntime()) {
  runtime.controls = {
    ...runtime.controls,
    modes: ids.map((id) => ({ id, name: id })),
    currentModeId,
  };
  return runtime;
}

/** A runtime whose sessions refuse a change of mode. */
class RefusingModeRuntime extends FakeAgentRuntime {
  override async openSession(request: SessionRequest) {
    const opened = await super.openSession(request);
    this.lastSession.setMode = async () => Fail(new AgentRequestFailure('no'));
    return opened;
  }
}

/** A runtime whose sessions never answer a change of mode. */
function unanswering(runtime: FakeAgentRuntime) {
  const open = runtime.openSession.bind(runtime);
  runtime.openSession = async (request) => {
    const opened = await open(request);
    runtime.lastSession.setMode = () => new Promise(() => undefined);
    return opened;
  };
  return runtime;
}

const ASKING = { ...MEASURED, askingMode: true as const };

/** A runtime whose sessions report these modes while the change of mode is under way, and then make it. */
function reportingWhileSet(runtime: FakeAgentRuntime, reports: readonly string[]) {
  const open = runtime.openSession.bind(runtime);
  runtime.openSession = async (request) => {
    const opened = await open(request);
    const session = runtime.lastSession;
    const set = session.setMode.bind(session);
    session.setMode = async (modeId) => {
      for (const currentModeId of reports)
        session.emit({ type: 'controls', controls: { currentModeId } });
      return set(modeId);
    };
    return opened;
  };
  return runtime;
}

describe('OfficeOracle, a question asked in the mode that asks', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('happy path', () => {
    it.each([
      [
        'the harness’s asking mode',
        { manual: 'default', plan: 'plan' },
        ['default', 'plan', 'auto'],
        ['default'],
      ],
      [
        'its plan mode when it maps no asking mode',
        { plan: 'read-only', yolo: 'full' },
        ['read-only', 'auto', 'full'],
        ['read-only'],
      ],
    ])('sets %s before the prompt', async (_case, modeMap, offered, set) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', offered), { modeMap });

      // Act
      const answering = oracle.askMeasured(ASKING);
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect({ text: answer?.text, modes: runtime.lastSession.modes }).toEqual({
        text: 'ok',
        modes: set,
      });
    });

    it('sets the mode of a session that says it is already in it', async () => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('default', ['default', 'auto']));

      // Act
      const answering = oracle.askMeasured(ASKING);
      await flush();
      reply(runtime);
      await answering;

      // Assert
      expect(runtime.lastSession.modes).toEqual(['default']);
    });

    it.each([
      ['sets the asking mode where the harness has one', ['default', 'auto'], ['default']],
      ['sets nothing on a harness that has none, and asks all the same', ['auto'], []],
    ])('%s for the office’s other questions', async (_case, offered, set) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', offered));

      // Act
      const answering = oracle.ask({ kind: 'triage', instruction: 'Which?' });
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect({ answer, modes: runtime.lastSession.modes }).toEqual({ answer: 'ok', modes: set });
    });

    it('asks another question all the same when the harness will not be set to its asking mode', async () => {
      // Arrange
      const { runtime, oracle } = measuring(
        inMode('auto', ['default', 'auto'], new RefusingModeRuntime()),
      );

      // Act
      const answering = oracle.ask({ kind: 'triage', instruction: 'Which?' });
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect(answer).toBe('ok');
    });

    it.each([
      ['uses a tool', { type: 'tool', toolCallId: 'call-1', title: 'ls' } as const],
      ['changes mode', { type: 'controls', controls: { currentModeId: 'auto' } } as const],
    ])('keeps the answer of another question whose agent %s', async (_case, activity) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['default', 'auto']));

      // Act
      const answering = oracle.ask({ kind: 'lead', instruction: 'Which?' });
      await flush();
      runtime.lastSession.emit(activity);
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect({ answer, cancelled: runtime.lastSession.cancelled }).toEqual({
        answer: 'ok',
        cancelled: 0,
      });
    });

    it.each([
      [
        'an unmeasured',
        (oracle: OfficeOracle) => oracle.ask({ kind: 'triage', instruction: 'Which?' }),
      ],
      ['a measured', (oracle: OfficeOracle) => oracle.askMeasured(MEASURED)],
    ])(
      'sends %s question without the asking mode when the change of mode is never answered',
      async (_case, ask) => {
        // Arrange
        vi.useFakeTimers();
        const { runtime, oracle } = measuring(unanswering(inMode('auto', ['default', 'auto'])));
        const answering = ask(oracle);
        await vi.advanceTimersByTimeAsync(MODE_LIMIT_MS - 1);
        const before = runtime.lastSession.prompts.length;

        // Act
        await vi.advanceTimersByTimeAsync(1);
        reply(runtime);
        const [answer, failure] = await answering;

        // Assert
        expect({
          before,
          after: runtime.lastSession.prompts.length,
          answered: Boolean(answer),
          failure,
        }).toEqual({ before: 0, after: 1, answered: true, failure: undefined });
      },
    );

    it('asks for a session without tools for every question of its own', async () => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['default', 'auto']));

      // Act
      for (const ask of [
        () => oracle.askMeasured(ASKING),
        () => oracle.askMeasured(MEASURED),
        () => oracle.ask({ kind: 'triage', instruction: 'Which?' }),
      ]) {
        const answering = ask();
        await flush();
        reply(runtime);
        await answering;
      }

      // Assert
      expect(runtime.requests.map((request) => request.toolless)).toEqual([true, true, true]);
    });

    it.each([
      ['its mode once more', { type: 'controls', controls: { currentModeId: 'default' } } as const],
      ['its model', { type: 'controls', controls: { currentModelId: 'sonnet' } } as const],
      ['a plan of its work', { type: 'plan', items: [] } as const],
    ])('takes the answer of a session that reports %s', async (_case, activity) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['default', 'auto']));

      // Act
      const answering = oracle.askMeasured(ASKING);
      await flush();
      runtime.lastSession.emit(activity);
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect(answer?.text).toBe('ok');
    });
  });

  describe('happy path, a mode reported before the prompt', () => {
    it('takes the answer when the last mode reported while it is set is the one asked for', async () => {
      // Arrange
      const runtime = reportingWhileSet(inMode('auto', ['default', 'auto']), ['auto', 'default']);
      const { oracle } = measuring(runtime);

      // Act
      const answering = oracle.askMeasured(ASKING);
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect(answer?.text).toBe('ok');
    });

    it('takes the answer of a session that reported its mode as it opened', async () => {
      // Arrange
      const runtime = inMode('auto', ['default', 'auto']);
      const open = runtime.openSession.bind(runtime);
      runtime.openSession = async (request) => {
        const opened = await open(request);
        runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'auto' } });
        return opened;
      };
      const { oracle } = measuring(runtime);

      // Act
      const answering = oracle.askMeasured(ASKING);
      await flush();
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect(answer?.text).toBe('ok');
    });
  });

  describe('error handling', () => {
    it('sends nothing when the harness reports another mode while the asking mode is set', async () => {
      // Arrange
      const runtime = reportingWhileSet(inMode('auto', ['default', 'auto']), ['auto']);
      const { oracle } = measuring(runtime);

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the model tried to use a tool or change its mode'),
        prompts: [],
      });
    });

    it.each([
      ['maps no such mode', {}],
      ['does not offer the mode it maps', { manual: 'default' }],
    ])('sends nothing to a harness that %s', async (_case, modeMap) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['auto']), { modeMap });

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the harness has no mode in which it asks before it uses tools'),
        prompts: [],
      });
    });

    it('sends nothing when the mode cannot be set in time', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = unanswering(inMode('auto', ['default', 'auto']));
      const { oracle } = measuring(runtime);
      const answering = oracle.askMeasured(ASKING);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        prompts: [],
      });
    });

    it('asks nothing when the harness says it kept another mode', async () => {
      // Arrange
      const runtime = inMode('auto', ['default', 'auto']);
      const open = runtime.openSession.bind(runtime);
      runtime.openSession = async (request) => {
        const opened = await open(request);
        runtime.lastSession.setMode = async () => Ok(undefined);
        return opened;
      };
      const { oracle } = measuring(runtime);

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the harness would not be set to ask before it uses tools'),
        prompts: [],
      });
    });

    it('asks nothing when the harness will not be set to its asking mode', async () => {
      // Arrange
      const { runtime, oracle } = measuring(
        inMode('auto', ['default', 'auto'], new RefusingModeRuntime()),
      );

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: new OracleFailure('the harness would not be set to ask before it uses tools'),
        prompts: [],
      });
    });
  });

  describe('error handling, a session that reaches for a tool', () => {
    const refusal = new OracleFailure('the model tried to use a tool or change its mode');

    it.each<[string, (session: FakeAgentSession) => unknown]>([
      ['uses a tool', (session) => session.emit({ type: 'tool', toolCallId: 'call-1' })],
      ['reaches for one in a way no activity shows', (session) => session.reach()],
      [
        'changes its mode',
        (session) => session.emit({ type: 'controls', controls: { currentModeId: 'auto' } }),
      ],
      [
        'asks for a permission',
        (session) => session.requestPermission({ id: 'call-1', title: 'ls', options: [] }),
      ],
    ])('cancels and fails a session that %s, whatever it answers', async (_case, act) => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['default', 'auto']));
      const answering = oracle.askMeasured(ASKING);
      await flush();

      // Act
      act(runtime.lastSession);
      reply(runtime);
      const [answer, failure] = await answering;

      // Assert
      expect({
        answer,
        failure,
        cancelled: runtime.lastSession.cancelled,
        closed: runtime.lastSession.closed,
      }).toEqual({ answer: undefined, failure: refusal, cancelled: 1, closed: true });
    });

    it('cancels at once a turn that goes on after the tool', async () => {
      // Arrange
      const { runtime, oracle } = measuring(inMode('auto', ['default', 'auto']));
      const answering = oracle.askMeasured(ASKING);
      await flush();

      // Act
      runtime.lastSession.emit({ type: 'tool', toolCallId: 'call-1' });
      const [, failure] = await answering;

      // Assert
      expect({ failure, cancelled: runtime.lastSession.cancelled }).toEqual({
        failure: refusal,
        cancelled: 1,
      });
    });

    it('sends no prompt to a session that used a tool while it was opening', async () => {
      // Arrange
      const runtime = inMode('auto', ['default', 'auto']);
      const open = runtime.openSession.bind(runtime);
      runtime.openSession = async (request) => {
        const opened = await open(request);
        runtime.lastSession.emit({ type: 'tool', toolCallId: 'call-1' });
        return opened;
      };
      const { oracle } = measuring(runtime);

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect({ failure, prompts: runtime.lastSession.prompts }).toEqual({
        failure: refusal,
        prompts: [],
      });
    });
  });
});

describe('OfficeOracle, a measured question’s time', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('error handling', () => {
    it('runs from the question, the reading of its harness included', async () => {
      // Arrange
      vi.useFakeTimers();
      const harnesses = new InMemoryRepository<Harness>([aHarness({ id: 'claude-code' })]);
      harnesses.get = () => new Promise(() => undefined);
      const runtime = new FakeAgentRuntime();
      const oracle = new OfficeOracle(
        runtime,
        harnesses,
        new FixedSettings(),
        new FakeScratchSpace(),
        new InMemoryRepository<Floor>([]),
        new FakeFolders(FOLDERS),
        new FixedClock(),
        new TestModels().harnessRules,
        aLog(),
      );
      const answering = oracle.askMeasured(MEASURED);

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;

      // Assert
      expect({ failure, sessions: runtime.sessions.length }).toEqual({
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        sessions: 0,
      });
    });

    it('includes the making of its scratch folder, which is removed once it is there', async () => {
      // Arrange
      vi.useFakeTimers();
      const { runtime, scratch, oracle } = measuring();
      let made: (path: string) => void = () => undefined;
      scratch.create = () =>
        new Promise((resolve) => {
          made = resolve;
        });
      const answering = oracle.askMeasured({ ...MEASURED, scratchOnly: true });

      // Act
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;
      made('/scratch/late');
      await oracle.shutdown();

      // Assert
      expect({ failure, sessions: runtime.sessions.length, removed: scratch.removed }).toEqual({
        failure: new OracleFailure('the model did not answer within 30 seconds', 'timeout'),
        sessions: 0,
        removed: ['/scratch/late'],
      });
    });
  });
});

/** A runtime on a computer whose managed settings refuse a session without tools. */
function managed(runtime = new FakeAgentRuntime()) {
  const open = runtime.openSession.bind(runtime);
  runtime.openSession = async (request) => {
    if (request.toolless) runtime.nextFailure = new ToollessRefusedFailure('claude-code');
    return open(request);
  };
  return runtime;
}

const TRIAGE = { kind: 'triage', instruction: 'Which?' };

describe('OfficeOracle, on a computer whose managed settings refuse a session without tools', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const asked = async (runtime: FakeAgentRuntime, oracle: OfficeOracle) => {
    const answering = oracle.ask(TRIAGE);
    await flush();
    reply(runtime);
    return answering;
  };

  const toolless = (runtime: FakeAgentRuntime) =>
    runtime.requests.map((request) => request.toolless);

  describe('happy path', () => {
    it('answers an ordinary question in a session that asks first and declines what it asks for', async () => {
      // Arrange
      const { runtime, oracle } = measuring(managed(inMode('auto', ['default', 'auto'])));
      const answering = oracle.ask(TRIAGE);
      await flush();

      // Act
      const decision = await runtime.lastSession.requestPermission({
        id: 'call-1',
        title: 'ls',
        options: [{ id: 'no', name: 'Reject', kind: 'reject_once' }],
      });
      reply(runtime);
      const [answer] = await answering;

      // Assert
      expect({
        answer,
        decision,
        toolless: toolless(runtime),
        modes: runtime.lastSession.modes,
      }).toEqual({
        answer: 'ok',
        decision: { outcome: 'selected', optionId: 'no' },
        toolless: [true, undefined],
        modes: ['default'],
      });
    });

    it('opens both sessions with the person’s own settings alone', async () => {
      // Arrange
      const { runtime, oracle } = measuring(managed());
      await asked(runtime, oracle);

      // Act
      await asked(runtime, oracle);

      // Assert
      expect(runtime.requests.map((request) => request.ownSettingsOnly)).toEqual([
        true,
        true,
        true,
      ]);
    });

    it('does not try a session without tools again, and logs it once', async () => {
      // Arrange
      const log = aLog();
      const { runtime, oracle } = measuring(managed(), {}, log);
      await asked(runtime, oracle);

      // Act
      await asked(runtime, oracle);

      // Assert
      expect(toolless(runtime)).toEqual([true, undefined, undefined]);
      expect(log.toollessRefused).toHaveBeenCalledTimes(1);
    });

    it('logs it once when two questions find out at the same time', async () => {
      // Arrange
      const log = aLog();
      const { runtime, oracle } = measuring(managed(), {}, log);

      // Act
      const answering = Promise.all([oracle.ask(TRIAGE), oracle.ask(TRIAGE)]);
      await flush();
      for (const session of runtime.sessions) {
        session.emit({ type: 'message', role: 'agent', text: 'ok' });
        session.finishTurn('end_turn');
      }
      await answering;

      // Assert
      expect(log.toollessRefused).toHaveBeenCalledTimes(1);
    });
  });

  describe('error handling', () => {
    it.each([
      ['before the office knows', false],
      ['after it knows', true],
    ])('leaves a rule check to the user, %s', async (_case, known) => {
      // Arrange
      const { runtime, oracle } = measuring(managed());
      if (known) await asked(runtime, oracle);
      const before = runtime.requests.length;

      // Act
      const [, failure] = await oracle.askMeasured(ASKING);

      // Assert
      expect(failure).toEqual(
        new OracleFailure('the managed settings of this computer refuse a session without tools'),
      );
      expect(toolless(runtime).slice(before)).toEqual([true]);
    });

    it('does not fall back when a session fails to open for another reason', async () => {
      // Arrange
      const log = aLog();
      const { runtime, oracle } = measuring(new FakeAgentRuntime(), {}, log);
      runtime.nextFailure = new HarnessUnavailableFailure('claude-code', 'Internal error');

      // Act
      const [, failure] = await oracle.ask(TRIAGE);

      // Assert
      expect(failure).toEqual(new OracleFailure('Internal error'));
      expect(toolless(runtime)).toEqual([true]);
      expect(log.toollessRefused).not.toHaveBeenCalled();
    });

    it('gives the failure of the fallback session when that fails too', async () => {
      // Arrange
      const runtime = new FakeAgentRuntime();
      const open = runtime.openSession.bind(runtime);
      runtime.openSession = async (request) => {
        runtime.nextFailure = request.toolless
          ? new ToollessRefusedFailure('claude-code')
          : new HarnessAuthenticationFailure('claude-code', 'Authentication required');
        return open(request);
      };
      const { oracle } = measuring(runtime);

      // Act
      const [, failure] = await oracle.ask(TRIAGE);

      // Assert
      expect(failure).toEqual(
        new HarnessAuthenticationFailure('claude-code', 'Authentication required'),
      );
    });

    it('closes a fallback session that opens after the question’s time ran out', async () => {
      // Arrange
      vi.useFakeTimers();
      const runtime = managed();
      const refusing = runtime.openSession.bind(runtime);
      let release = (): void => undefined;
      runtime.openSession = async (request) => {
        if (!request.toolless)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return refusing(request);
      };
      const { oracle } = measuring(runtime);
      const answering = oracle.askMeasured(MEASURED);
      await vi.advanceTimersByTimeAsync(LIMIT_MS);
      const [, failure] = await answering;

      // Act
      release();
      await vi.advanceTimersByTimeAsync(0);

      // Assert
      expect({ reason: failure?.message, closed: runtime.lastSession.closed }).toEqual({
        reason: `the model did not answer within ${Math.round(LIMIT_MS / 1000)} seconds`,
        closed: true,
      });
    });
  });
});
