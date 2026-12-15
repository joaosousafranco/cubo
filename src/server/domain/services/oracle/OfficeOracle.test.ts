import { DEFAULT_SETTINGS } from '../../../domain/models/office/OfficeSettings';
import { aHarness } from '../../../test/builders';
import { FakeAgentRuntime } from '../../../test/FakeAgentRuntime';
import { FakeScratchSpace } from '../../../test/FakeScratchSpace';
import { InMemoryRepository } from '../../../test/InMemoryRepository';
import { flush } from '../../../test/TestOffice';
import { HarnessUnavailableFailure } from '../../models/harness/failures/HarnessUnavailableFailure';
import type { Harness } from '../../models/harness/Harness';
import { OracleFailure } from '../../models/oracle/failures/OracleFailure';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { OfficeOracle, ORACLE_INSTRUCTIONS } from './OfficeOracle';

function setup(timeoutMs?: number) {
  const runtime = new FakeAgentRuntime();
  const harnesses = new InMemoryRepository<Harness>([aHarness({ id: 'claude-code' })]);
  const scratch = new FakeScratchSpace();
  const settings = { current: () => DEFAULT_SETTINGS };
  const oracle = new OfficeOracle(runtime, harnesses, settings, scratch, timeoutMs);
  return { runtime, harnesses, scratch, oracle };
}

describe('OfficeOracle', () => {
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
    [[{ id: 'never', name: 'Never', kind: 'reject_always' as const }], { outcome: 'selected', optionId: 'never' }],
    [[{ id: 'yes', name: 'Allow', kind: 'allow_once' as const }], { outcome: 'cancelled' }],
  ])('refuses every tool the agent asks for (%#)', async (options, decision) => {
    // Arrange
    const { runtime, oracle } = setup();
    void oracle.ask({ kind: 'name', instruction: 'Name it' });
    await flush();

    // Act
    const answered = await runtime.lastSession.requestPermission({ id: 'p1', title: 'Run ls', options });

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
    expect({ failure, cancelled: runtime.lastSession.cancelled, closed: runtime.lastSession.closed }).toEqual({
      failure: new OracleFailure('the model did not answer within 1 seconds'),
      cancelled: 1,
      closed: true,
    });
  });

  it('cancels the turn when the question is cancelled', async () => {
    // Arrange
    const { runtime, oracle } = setup();
    const cancel = new AbortController();
    const answering = oracle.ask({ kind: 'triage', instruction: 'Which type?', signal: cancel.signal });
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
    const [, failure] = await oracle.ask({ kind: 'triage', instruction: 'Which type?', signal: cancel.signal });

    // Assert
    expect({ failure, sessions: runtime.sessions.length }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      sessions: 0,
    });
  });

  it('cancels the turn of a question cancelled while its session opened', async () => {
    // Arrange
    const runtime = new FakeAgentRuntime();
    const cancel = new AbortController();
    const scratch = new FakeScratchSpace();
    const cancelling = {
      create: async (kind: string) => {
        cancel.abort();
        return scratch.create(kind);
      },
      remove: (path: string) => scratch.remove(path),
    };
    const oracle = new OfficeOracle(
      runtime,
      new InMemoryRepository<Harness>([aHarness({ id: 'claude-code' })]),
      { current: () => DEFAULT_SETTINGS },
      cancelling,
    );

    // Act
    const [, failure] = await oracle.ask({ kind: 'triage', instruction: 'Which type?', signal: cancel.signal });

    // Assert
    expect({ failure, cancelled: runtime.lastSession.cancelled, closed: runtime.lastSession.closed }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      cancelled: 1,
      closed: true,
    });
  });

  it('on shutdown, cancels the question it is answering and waits until its folder is gone', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    const answering = oracle.askInLine({ kind: 'reply', instruction: 'Does it ask?' });
    await flush();

    // Act
    await oracle.shutdown();
    const removedOnShutdown = [...scratch.removed];

    // Assert
    expect({
      failure: (await answering)[1],
      cancelled: runtime.lastSession.cancelled,
      closed: runtime.lastSession.closed,
      removedOnShutdown,
    }).toEqual({
      failure: new OracleFailure('the question was cancelled'),
      cancelled: 1,
      closed: true,
      removedOnShutdown: ['/scratch/reply-1'],
    });
  });

  it('asks nothing and makes no folder once shut down, nor for a question that was waiting in line', async () => {
    // Arrange
    const { runtime, scratch, oracle } = setup();
    const first = oracle.askInLine({ kind: 'reply', instruction: 'First' });
    const waiting = oracle.askInLine({ kind: 'reply', instruction: 'Second' });
    await flush();

    // Act
    await oracle.shutdown();
    const [, later] = await oracle.ask({ kind: 'name', instruction: 'Name it' });
    await first;
    const [, inLine] = await waiting;

    // Assert
    expect({ later, inLine, sessions: runtime.sessions.length, created: scratch.created }).toEqual({
      later: new OracleFailure('the office is stopping'),
      inLine: new OracleFailure('the office is stopping'),
      sessions: 1,
      created: ['/scratch/reply-1'],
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
});
