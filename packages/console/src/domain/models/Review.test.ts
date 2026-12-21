import type { ScenarioMark } from '@cubo/contract/kernel/Spec';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { aSpecChange, aTask } from '../../../test/fixtures';
import { Review } from './Review';

const reviewModel = new Review(new TaskStates());

const PACKET = (since: string) => ({ since, summary: 'Done.', checks: [] });

describe('Review', () => {
  it('lists the packets waiting for the user, the oldest first, leaving out the ones not ready', () => {
    // Arrange
    const tasks = [
      aTask({ id: 'newer', status: 'idle', review: PACKET('2026-12-11T10:00:00.000Z') }),
      aTask({ id: 'older', status: 'idle', review: PACKET('2026-12-10T10:00:00.000Z') }),
      aTask({ id: 'working', status: 'working', review: PACKET('2026-12-10T10:00:00.000Z') }),
      aTask({
        id: 'sub',
        status: 'idle',
        parentTaskId: 'older',
        review: PACKET('2026-12-10T10:00:00.000Z'),
      }),
      aTask({
        id: 'asking',
        status: 'idle',
        needsReply: [{ text: '?', options: [] }],
        review: PACKET('2026'),
      }),
      aTask({
        id: 'followed',
        status: 'idle',
        following: { since: '2026' },
        review: PACKET('2026'),
      }),
      aTask({ id: 'plain', status: 'idle' }),
    ];

    // Act
    const waiting = reviewModel.waitingPackets({ tasks }).map((task) => task.id);

    // Assert
    expect(waiting).toEqual(['older', 'newer']);
  });

  it('lists the pull requests followed, the newest first, until they are delivered', () => {
    // Arrange
    const tasks = [
      aTask({ id: 'old', following: { since: '2026-12-01T00:00:00.000Z' } }),
      aTask({
        id: 'new',
        following: { since: '2026-12-10T00:00:00.000Z', url: 'https://code.example.com/pull/1' },
      }),
      aTask({ id: 'done', following: { since: '2026-12-10T00:00:00.000Z' }, outcome: 'delivered' }),
    ];

    // Act
    const followed = reviewModel.followedPullRequests({ tasks }).map((task) => task.id);

    // Assert
    expect(followed).toEqual(['new', 'old']);
  });

  it('counts how the last seven days of work ended', () => {
    // Arrange
    const now = Date.parse('2026-12-11T10:00:00.000Z');
    const tasks = [
      aTask({
        id: 'a',
        status: 'closed',
        outcome: 'delivered',
        closedAt: '2026-12-10T10:00:00.000Z',
      }),
      aTask({
        id: 'b',
        status: 'closed',
        outcome: 'delivered',
        closedAt: '2026-12-05T10:00:00.000Z',
      }),
      aTask({ id: 'c', status: 'closed', outcome: 'kept', closedAt: '2026-12-11T09:00:00.000Z' }),
      aTask({
        id: 'd',
        status: 'closed',
        outcome: 'dropped',
        closedAt: '2026-12-01T10:00:00.000Z',
      }),
      aTask({ id: 'e', status: 'closed', closedAt: '2026-12-11T09:00:00.000Z' }),
      aTask({ id: 'f', status: 'idle', outcome: 'delivered' }),
    ];

    // Act
    const week = reviewModel.thisWeek({ tasks }, now);

    // Assert
    expect(week).toEqual({ delivered: 2, kept: 1, dropped: 0 });
  });

  it('puts line comments in one message, file by file in line order, after the note', () => {
    // Arrange
    const comments = [
      { path: 'src/b.ts', line: 3, text: ' Rename this ' },
      { path: 'src/a.ts', line: 9, text: 'Why?' },
      { path: 'src/a.ts', line: 2, text: 'Test it' },
    ];

    // Act
    const [message, bare] = [
      reviewModel.commentsMessage(comments, ' Close, a few things. '),
      reviewModel.commentsMessage([], '  '),
    ];

    // Assert
    expect({ message, bare, key: reviewModel.commentKey('src/a.ts', 2) }).toEqual({
      message: [
        '[Review] Changes requested.',
        'Close, a few things.',
        '- src/a.ts, line 2: Test it',
        '- src/a.ts, line 9: Why?',
        '- src/b.ts, line 3: Rename this',
      ].join('\n'),
      bare: '[Review] Changes requested.',
      key: 'src/a.ts:2',
    });
  });

  it('asks the person to merge the base into their branch and resolve the files that conflict', () => {
    // Act
    const message = reviewModel.resolveConflictMessage('cubo/vat', 'main', [
      'CHANGELOG.md',
      'src/a.ts',
    ]);

    // Assert
    expect(message).toBe(
      [
        '[Review] Merging cubo/vat into main conflicts in:',
        '- CHANGELOG.md',
        '- src/a.ts',
        'Merge main into your branch, resolve the conflicts, commit the result, and tell me when it is done.',
      ].join('\n'),
    );
  });

  it('lists a race’s attempts in order, with where each stands as every view names it', () => {
    // Arrange
    const race = (attempt: number) => ({ id: 'race-1', attempt, of: 4 });
    const review = { since: '2026-12-12T10:00:00.000Z', summary: '', checks: [] };
    const tasks = [
      aTask({ id: 'c', race: race(3), status: 'closed', outcome: 'dropped' }),
      aTask({ id: 'a', race: race(1), status: 'idle', review }),
      aTask({ id: 'd', race: race(4), status: 'working', review }),
      aTask({ id: 'b', race: race(2), status: 'working' }),
      aTask({ id: 'e', race: race(5), status: 'failed' }),
      aTask({ id: 'other', race: { id: 'race-2', attempt: 1, of: 2 } }),
      aTask({ id: 'alone' }),
    ];

    // Act
    const attempts = reviewModel.raceAttempts({ tasks }, 'race-1');

    // Assert
    expect(attempts.map(({ task, state }) => [task.id, state])).toEqual([
      ['a', 'readyForReview'],
      ['b', 'working'],
      ['c', 'dropped'],
      ['d', 'working'],
      ['e', 'failed'],
    ]);
  });

  describe('scenario tally', () => {
    const mark = (
      scenarioId: string,
      outcome: ScenarioMark['outcome'],
      at: string,
    ): ScenarioMark => ({
      scenarioId,
      outcome,
      evidence: `${scenarioId} ${outcome}`,
      by: 'Ada',
      taskId: 'task-1',
      at,
    });
    const base = { id: 'req-9', title: 'Old', statement: 'Was so.', scenarios: [] };

    describe('happy path', () => {
      it('counts the scenarios of added and changed requirements, verified by their latest mark', () => {
        // Arrange
        const change = aSpecChange({
          deltas: [
            ...aSpecChange().deltas,
            {
              id: 'delta-2',
              kind: 'change',
              capabilityId: 'capability-1',
              requirementId: 'req-2',
              title: 'Refunds',
              statement: 'A refund returns the money.',
              scenarios: [{ id: 'scenario-3', when: 'a refund is asked', then: 'it is paid' }],
              base,
            },
            {
              id: 'delta-3',
              kind: 'remove',
              capabilityId: 'capability-1',
              requirementId: 'req-9',
              why: 'Nobody uses it.',
              base: { ...base, scenarios: [{ id: 'scenario-9', when: 'a', then: 'b' }] },
            },
          ],
          marks: [
            mark('scenario-2', 'verified', '2026-12-11T10:00:00.000Z'),
            mark('scenario-1', 'failed', '2026-12-11T11:00:00.000Z'),
            mark('scenario-1', 'verified', '2026-12-11T09:00:00.000Z'),
            mark('scenario-3', 'failed', '2026-12-11T09:00:00.000Z'),
            mark('scenario-3', 'verified', '2026-12-11T12:00:00.000Z'),
            mark('scenario-9', 'verified', '2026-12-11T12:00:00.000Z'),
            mark('gone', 'verified', '2026-12-11T12:00:00.000Z'),
          ],
        });

        // Act
        const tally = reviewModel.scenarioTally(change);

        // Assert
        expect({
          tally,
          latest: reviewModel.scenarioMark(change, 'scenario-1')?.outcome,
          none: reviewModel.scenarioMark(aSpecChange(), 'scenario-1'),
        }).toEqual({ tally: { verified: 2, total: 3 }, latest: 'failed', none: undefined });
      });
    });

    describe('error handling', () => {
      it('counts nothing for a change with no deltas', () => {
        // Act
        const tally = reviewModel.scenarioTally(aSpecChange({ deltas: [] }));

        // Assert
        expect(tally).toEqual({ verified: 0, total: 0 });
      });
    });
  });

  describe('#outdatedPicks', () => {
    describe('happy path', () => {
      it('keeps only the picks of deltas the spec still moved past', () => {
        // Arrange
        const change = aSpecChange({ outdated: ['delta-2'] });

        // Act
        const picks = reviewModel.outdatedPicks(change, { 'delta-1': 'skip', 'delta-2': 'apply' });

        // Assert
        expect(picks).toEqual({ 'delta-2': 'apply' });
      });
    });

    describe('error handling', () => {
      it('keeps no pick when the task has no change', () => {
        // Act
        const picks = reviewModel.outdatedPicks(undefined, { 'delta-1': 'skip' });

        // Assert
        expect(picks).toEqual({});
      });
    });
  });

  it('merges in one click only a packet whose checks all passed with nothing to read or pick first, no out-of-date spec delta either', () => {
    // Arrange
    const worktree = { repository: '/r', path: '/w', branch: 'task/x' };
    const passed = { title: 'Tests', command: 'npm test', passed: true, output: '' };
    const failed = { ...passed, passed: false };
    const packet = (extra: object = {}) => ({
      ...PACKET('2026-12-10T10:00:00.000Z'),
      checks: [passed],
      ...extra,
    });
    const tasks = [
      aTask({ id: 'ready', worktree, review: packet() }),
      aTask({ id: 'no-review', worktree }),
      aTask({ id: 'no-branch', review: packet() }),
      aTask({ id: 'no-checks', worktree, review: packet({ checks: [] }) }),
      aTask({ id: 'failed', worktree, review: packet({ checks: [passed, failed] }) }),
      aTask({ id: 'answer', worktree, review: packet({ answer: true }) }),
      aTask({
        id: 'uncommitted',
        worktree,
        review: packet({ uncommitted: { paths: ['a'], count: 1 } }),
      }),
      aTask({
        id: 'conflict',
        worktree,
        review: packet({ mergeConflict: { into: 'main', files: ['a'] } }),
      }),
      aTask({
        id: 'conflicts',
        worktree,
        review: packet({ conflicts: [{ path: 'a', kind: 'lines' }] }),
      }),
      aTask({ id: 'locked', worktree, review: packet({ locked: ['a'] }) }),
      aTask({ id: 'spec-current', worktree, review: packet() }),
      aTask({ id: 'spec-outdated', worktree, review: packet() }),
    ];
    const change = (taskId: string, outdated: readonly string[]) => ({
      taskId,
      floorId: 'floor-1',
      deltas: [],
      marks: [],
      outdated,
      updatedAt: '2026-12-10T10:00:00.000Z',
    });
    const changes: Readonly<Record<string, ReturnType<typeof change>>> = {
      'spec-current': change('spec-current', []),
      'spec-outdated': change('spec-outdated', ['delta-1']),
    };

    // Act
    const quick = tasks
      .filter((task) => reviewModel.mergesInOneClick(task, changes[task.id]))
      .map((task) => task.id);

    // Assert
    expect(quick).toEqual(['ready', 'spec-current']);
  });
});
