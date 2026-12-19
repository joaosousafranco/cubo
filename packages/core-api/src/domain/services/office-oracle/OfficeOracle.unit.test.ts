import { aFloor, aHarness } from '../../../../test/builders';
import { FakeAgentRuntime } from '../../../../test/FakeAgentRuntime';
import { FakeScratchSpace } from '../../../../test/FakeScratchSpace';
import { FixedSettings } from '../../../../test/FixedSettings';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { flush } from '../../../../test/TestOffice';
import { FakeFolders } from '../../../../test/TestSystem';
import type { Floor } from '../../models/Floor';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { OracleFailure } from '../../models/OracleFailure';
import { StorageFailure } from '../../models/StorageFailure';
import {
  ANSWER_TIMEOUT_MS,
  DIRECTOR_ANSWER_MS,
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
    super(runtime, harnesses, new FixedSettings(), scratch, floors, new FakeFolders(FOLDERS));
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
      )
    : timeoutMs === undefined
      ? new OfficeOracle(
          runtime,
          harnesses,
          new FixedSettings(),
          scratch,
          floors,
          new FakeFolders(FOLDERS),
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
    [
      [{ id: 'never', name: 'Never', kind: 'reject_always' as const }],
      { outcome: 'selected', optionId: 'never' },
    ],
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
      prompts: ['A1'],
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
