import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SpecDelta } from '@cubo/contract/kernel/Spec';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail } from '@jsfsi-core/ts-crossplatform';

import { aFloor, aTask } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { GitCommand } from '../../../adapters/git-command/GitCommand';
import { CommitFailure } from '../../models/CommitFailure';
import { CopyBlockedFailure } from '../../models/CopyBlockedFailure';
import { DeskTaskFailure } from '../../models/DeskTaskFailure';
import { MergeConflictFailure } from '../../models/MergeConflictFailure';
import { NoBranchFailure } from '../../models/NoBranchFailure';
import { MAX_CHECK_OUTPUT, MAX_UNCOMMITTED_LISTED } from '../../models/Review';
import type { SpecCapability } from '../../models/SpecCapability';
import type { SpecChange } from '../../models/SpecChange';
import { SpecPicksNeededFailure } from '../../models/SpecPicksNeededFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { UncommittedWorkFailure } from '../../models/UncommittedWorkFailure';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
import { CHECK_TIMEOUT_MS } from './ReviewDesk';

const WORKTREE = {
  repository: '/work/orders-api',
  path: '/work/orders-api.worktrees/ada',
  branch: 'office/ada',
};
const PACKET = { since: '2026-12-11T10:00:00.000Z', summary: 'Done.', checks: [] };

async function office(tasks: Task[], floor = aFloor({ git: { baseBranch: 'main' } })) {
  const built = testOffice({ floors: [floor], tasks });
  await built.journal.load();
  await built.rules.load();
  return built;
}

/** What the user said to a task, in order. */
async function said(built: Awaited<ReturnType<typeof office>>, taskId = 'task-1') {
  await flush();
  const [entries] = await built.journal.transcript(taskId);
  return (entries ?? []).flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []));
}

/** The task's last turn: the user's message and the agent's reply. */
function replied(built: Awaited<ReturnType<typeof office>>, reply: string, taskId = 'task-1') {
  built.journal.addEntry(taskId, { kind: 'user', text: 'Fix it' });
  built.journal.addEntry(taskId, { kind: 'agent', text: reply });
}

describe('ReviewDesk', () => {
  describe('packets', () => {
    it('starts no check a limit refuses, and reports it as failed, saying which limit', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1, worktree: WORKTREE })]);
      await built.rules.add({ kind: 'check', title: 'Release', text: 'npm run publish' });
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      await built.rules.add({
        kind: 'limit',
        limitOn: 'command',
        title: 'No publishing',
        text: 'run publish',
      });
      built.checks.prints('ok');
      replied(built, 'Done.');

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect({
        checks: built.journal.get('task-1')!.review?.checks,
        started: built.checks.calls.map((call) => call.command),
      }).toEqual({
        checks: [
          {
            title: 'Release',
            command: 'npm run publish',
            passed: false,
            output:
              'The office refused this, not the user: the limit “No publishing” stops it. Do not try to get around it.',
            refused: { kind: 'limit', limit: 'No publishing' },
          },
          { title: 'Tests', command: 'npm test', passed: true, output: 'ok' },
        ],
        started: ['npm test'],
      });
    });

    it('turns a finished turn into a packet with the summary and the checks the office ran', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1, worktree: WORKTREE })]);
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });
      await built.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      await built.rules.add({ kind: 'instruction', title: 'Small', text: 'Keep it small.' });
      built.checks.prints('built\n', undefined);
      replied(built, 'I fixed the rounding.');

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect({ review: built.journal.get('task-1')!.review, calls: built.checks.calls }).toEqual({
        review: {
          since: '2026-12-11T10:00:00.000Z',
          summary: 'I fixed the rounding.',
          checks: [
            { title: 'Build', command: 'npm run build', passed: true, output: 'built' },
            {
              title: 'Tests',
              command: 'npm test',
              passed: false,
              output: 'The check did not succeed.',
            },
          ],
        },
        calls: [
          { command: 'npm run build', cwd: WORKTREE.path, timeoutMs: CHECK_TIMEOUT_MS },
          { command: 'npm test', cwd: WORKTREE.path, timeoutMs: CHECK_TIMEOUT_MS },
        ],
      });
    });

    it('runs the checks in the floor’s folder, keeping the end of a long output', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1 })], aFloor());
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });
      built.checks.prints(`start${'x'.repeat(MAX_CHECK_OUTPUT)}`);

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      const [check] = built.journal.get('task-1')!.review!.checks;
      expect({ cwd: built.checks.calls[0]?.cwd, output: check?.output }).toEqual({
        cwd: '/work/orders-api',
        output: `…${'x'.repeat(MAX_CHECK_OUTPUT)}`,
      });
    });

    it('runs no checks when the task’s floor is gone', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1, floorId: 'gone' })]);
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect({
        checks: built.journal.get('task-1')!.review?.checks,
        calls: built.checks.calls,
      }).toEqual({
        checks: [],
        calls: [],
      });
    });

    it('makes no packet for a sub-task, a repeating task, one with colleagues, one under a playbook, one not idle or gone', async () => {
      // Arrange
      const built = await office([
        aTask({ id: 'sub', parentTaskId: 'lead', status: 'idle' }),
        aTask({ id: 'lead', status: 'idle' }),
        aTask({
          id: 'repeating',
          status: 'idle',
          repeat: { instruction: 'Again', everySeconds: 600, runs: 1, paused: false, quietRuns: 0 },
        }),
        aTask({ id: 'working', status: 'working' }),
        aTask({
          id: 'playbook',
          status: 'idle',
          playbook: {
            playbookId: 'quick',
            title: 'Quick',
            steps: [],
            step: 0,
            sentBack: 0,
            maxSendBacks: 1,
            state: 'yourStep',
            done: [],
            touches: 0,
          },
        }),
      ]);

      // Act
      for (const task of built.journal.all()) await built.review.turnEnded(task);
      await built.review.turnEnded(aTask({ id: 'gone' }));

      // Assert
      expect(built.journal.all().filter((task) => task.review)).toEqual([]);
    });

    it('makes a packet without a summary when the conversation cannot be read', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', worktree: WORKTREE })]);
      vi.spyOn(built.journal, 'transcript').mockResolvedValue(
        Fail(new StorageFailure('unreadable')),
      );

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect(built.journal.get('task-1')!.review?.summary).toBe('');
    });

    it('leaves a task that moved on while its checks ran', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1 })]);
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });
      built.checks.hold();
      built.checks.prints('ok');

      // Act
      const ending = built.review.turnEnded(built.journal.get('task-1')!);
      await Promise.resolve();
      built.journal.save({ ...built.journal.get('task-1')!, turns: 2 });
      built.checks.release();
      await ending;

      // Assert
      expect(built.journal.get('task-1')!.review).toBeUndefined();
    });

    it('leaves a task the user rewound while its checks ran waiting for their message', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1 })]);
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });
      built.checks.hold();
      built.checks.prints('ok');

      // Act
      const ending = built.review.turnEnded(built.journal.get('task-1')!);
      await Promise.resolve();
      built.journal.save({
        ...built.journal.get('task-1')!,
        recap: 'The conversation up to there',
      });
      built.checks.release();
      await ending;

      // Assert
      const tasks = built.journal.all();
      expect({
        review: built.journal.get('task-1')!.review,
        shown: new TaskStates().displayStateOf(tasks[0]!, { tasks }),
      }).toEqual({ review: undefined, shown: { state: 'needsYou', need: 'message' } });
    });

    it('follows a pull request a reply names instead of making a packet, and stays on it', async () => {
      // Arrange
      const built = await office([
        aTask({ status: 'idle', worktree: WORKTREE }),
        aTask({
          id: 'asked',
          status: 'idle',
          worktree: WORKTREE,
          following: { since: '2026-12-01T00:00:00.000Z' },
        }),
        aTask({ id: 'folder', status: 'idle' }),
      ]);
      replied(built, 'Opened https://code.example.com/acme/orders/pull/42 for you.');
      replied(built, 'Here: https://code.example.com/acme/orders/-/merge_requests/7', 'asked');
      replied(built, 'See https://code.example.com/acme/orders/pull/9', 'folder');

      // Act
      for (const task of built.journal.all()) await built.review.turnEnded(task);
      replied(built, 'Still working on the pull request.', 'asked');
      await built.review.turnEnded(built.journal.get('asked')!);

      // Assert
      expect(built.journal.all().map((task) => [task.id, task.following, !!task.review])).toEqual([
        [
          'task-1',
          {
            since: '2026-12-11T10:00:00.000Z',
            url: 'https://code.example.com/acme/orders/pull/42',
          },
          false,
        ],
        [
          'asked',
          {
            since: '2026-12-01T00:00:00.000Z',
            url: 'https://code.example.com/acme/orders/-/merge_requests/7',
          },
          false,
        ],
        ['folder', undefined, true],
      ]);
    });
  });

  describe('the floor director’s desk', () => {
    const DESK = { status: 'idle' as const, turns: 1, worktree: WORKTREE, desk: true as const };

    it('makes no packet of the desk and follows no pull request from it: the director routes, never builds', async () => {
      // Arrange
      const built = await office([aTask(DESK), aTask({ ...DESK, id: 'task-2' })]);
      replied(built, 'Done with the routing.');
      replied(built, 'See https://github.com/acme/orders/pull/7', 'task-2');

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);
      await built.review.turnEnded(built.journal.get('task-2')!);

      // Assert
      expect(built.journal.all().map(({ review, following }) => ({ review, following }))).toEqual([
        { review: undefined, following: undefined },
        { review: undefined, following: undefined },
      ]);
    });

    it('never finishes the desk on its own, even with a packet left from before', async () => {
      // Arrange
      const built = await office([
        aTask({ ...DESK, review: { ...PACKET, checks: [] }, finishOnItsOwn: true }),
      ]);

      // Act
      await built.review.finishOnItsOwn(built.journal.get('task-1')!);

      // Assert
      expect({
        status: built.journal.get('task-1')?.status,
        calls: built.branches.calls,
      }).toEqual({ status: 'idle', calls: [] });
    });

    it('refuses to ship, keep, drop, keep as an attempt or follow a pull request of the desk before doing anything', async () => {
      // Arrange
      const built = await office([
        aTask({ ...DESK, review: PACKET, race: { id: 'race-1', attempt: 1, of: 2 } }),
      ]);

      // Act
      const results = [
        await built.review.ship('task-1', 'merge'),
        await built.review.ship('task-1', 'accept'),
        await built.review.ship('task-1', 'pullRequest'),
        await built.review.keep('task-1'),
        await built.review.drop('task-1'),
        await built.review.keepAttempt('task-1'),
        await built.review.report('task-1', { state: 'merged' }),
      ];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        task: built.journal.get('task-1'),
        calls: built.branches.calls,
        said: await said(built),
      }).toEqual({
        failures: Array.from({ length: 7 }, () => new DeskTaskFailure('task-1')),
        task: expect.objectContaining({ status: 'idle', review: PACKET }),
        calls: [],
        said: [],
      });
    });
  });

  describe('outcomes', () => {
    it('merges a packet’s branch into its base and delivers it', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);

      // Act
      const [, failure] = await built.review.ship('task-1', 'merge');

      // Assert
      const task = built.journal.get('task-1')!;
      expect({
        failure,
        status: task.status,
        outcome: task.outcome,
        review: task.review,
        calls: built.branches.calls,
      }).toEqual({
        failure: undefined,
        status: 'closed',
        outcome: 'delivered',
        review: undefined,
        calls: ['merge /work/orders-api office/ada main'],
      });
    });

    describe('work nobody committed', () => {
      const DIRTY = ['src/new.ts', 'README.md'];
      const dirtyOffice = async () => {
        const built = await office([
          aTask({ status: 'idle', title: 'Fix it', worktree: WORKTREE, review: PACKET }),
        ]);
        built.branches.dirty.set(WORKTREE.path, DIRTY);
        return built;
      };

      it('lists the files nobody committed on the packet', async () => {
        // Arrange
        const built = await office([aTask({ status: 'idle', turns: 1, worktree: WORKTREE })]);
        const many = Array.from({ length: MAX_UNCOMMITTED_LISTED + 1 }, (_, i) => `f${i}.ts`);
        built.branches.dirty.set(WORKTREE.path, many);
        const clean = await office([aTask({ status: 'idle', turns: 1, worktree: WORKTREE })]);
        const unread = await office([aTask({ status: 'idle', turns: 1, worktree: WORKTREE })]);
        unread.branches.uncommittedFails = 'not a repository';

        // Act
        for (const one of [built, clean, unread])
          await one.review.turnEnded(one.journal.get('task-1')!);

        // Assert
        expect(
          [built, clean, unread].map((one) => one.journal.get('task-1')?.review?.uncommitted),
        ).toEqual([
          { paths: many.slice(0, MAX_UNCOMMITTED_LISTED), count: MAX_UNCOMMITTED_LISTED + 1 },
          undefined,
          undefined,
        ]);
      });

      it('writes no note onto a packet dropped while a keep read the files nobody committed', async () => {
        // Arrange: the keep's read of git waits while the user drops the packet.
        const built = await dirtyOffice();
        let dropped = (): void => undefined;
        built.branches.pause = new Promise((resume) => {
          dropped = resume;
        });
        const keeping = built.review.keep('task-1');
        await vi.waitFor(() => expect(built.branches.pause).toBeUndefined());

        // Act
        await built.review.drop('task-1');
        dropped();
        const [, failure] = await keeping;

        // Assert
        expect({ failure, task: built.journal.get('task-1') }).toEqual({
          failure: new UncommittedWorkFailure(2),
          task: expect.objectContaining({ outcome: 'dropped' }),
        });
        expect(built.journal.get('task-1')).not.toHaveProperty('review');
      });

      it('lists the files nobody committed again each time Review reads the packet’s files', async () => {
        // Arrange: a packet built while its worktree could not be read, so it noted no files; now it can be read.
        const readable = await dirtyOffice();
        const committed = await office([
          aTask({
            status: 'idle',
            worktree: WORKTREE,
            review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
          }),
        ]);
        const unread = await office([
          aTask({
            status: 'idle',
            worktree: WORKTREE,
            review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
          }),
        ]);
        unread.branches.uncommittedFails = 'not a repository';

        // Act
        const [files, failure] = await readable.review.taskFiles('task-1');
        for (const one of [committed, unread]) await one.review.taskFiles('task-1');

        // Assert: what Review reads is the files service's list; the note follows the worktree, or stays when unread.
        expect({
          files,
          failure,
          notes: [readable, committed, unread].map(
            (one) => one.journal.get('task-1')?.review?.uncommitted,
          ),
        }).toEqual({
          files: (await readable.filesService.taskFiles('task-1'))[0],
          failure: undefined,
          notes: [{ paths: DIRTY, count: 2 }, undefined, { paths: DIRTY, count: 2 }],
        });
      });

      it('keeps what a ship found while Review was reading the packet’s files', async () => {
        // Arrange: each read of the files waits while a ship runs; one ship conflicts, one commits then fails to merge,
        // one delivers.
        const conflicted = await office([
          aTask({ status: 'idle', title: 'Fix it', worktree: WORKTREE, review: PACKET }),
        ]);
        conflicted.branches.conflicts = ['a.ts'];
        const emptied = await dirtyOffice();
        emptied.journal.save({
          ...emptied.journal.get('task-1')!,
          review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
        });
        emptied.branches.mergeFails = 'It conflicts.';
        const delivered = await dirtyOffice();
        const reads = [conflicted, emptied, delivered].map((one) => {
          let shipped = (): void => undefined;
          one.branches.pause = new Promise((resume) => {
            shipped = resume;
          });
          return { read: one.review.taskFiles('task-1'), shipped };
        });
        // Each read has reached git before its ship starts.
        await vi.waitFor(() =>
          expect([conflicted, emptied, delivered].map((one) => one.branches.pause)).toEqual([
            undefined,
            undefined,
            undefined,
          ]),
        );

        // Act
        await conflicted.review.ship('task-1', 'merge');
        await emptied.review.ship('task-1', 'merge', {}, {}, true);
        await delivered.review.ship('task-1', 'merge', {}, {}, true);
        for (const { read, shipped } of reads) {
          shipped();
          await read;
        }

        // Assert: the stale read wrote nothing over the ship's result.
        expect(delivered.journal.get('task-1')?.outcome).toBe('delivered');
        expect([conflicted, emptied, delivered].map((one) => one.journal.get('task-1'))).toEqual([
          expect.objectContaining({
            review: { ...PACKET, mergeConflict: { into: 'main', files: ['a.ts'] } },
          }),
          expect.objectContaining({ review: PACKET }),
          // A delivered task has no packet any more: nothing is written onto it.
          expect.not.objectContaining({ review: expect.anything() }),
        ]);
      });

      it('saves the packet only when the files nobody committed changed', async () => {
        // Arrange
        const listed = await dirtyOffice();
        listed.journal.save({
          ...listed.journal.get('task-1')!,
          review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
        });
        const clean = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);
        const before = [listed, clean].map((one) => one.events.ofType('task.changed').length);

        // Act
        for (const one of [listed, clean]) await one.review.taskFiles('task-1');

        // Assert
        expect(
          [listed, clean].map((one, i) => one.events.ofType('task.changed').length - before[i]!),
        ).toEqual([0, 0]);
      });

      it('reads the files of a task that is not an open packet without touching its note', async () => {
        // Arrange
        const working = await office([aTask({ status: 'working', worktree: WORKTREE })]);
        const ended = await office([
          aTask({ status: 'closed', worktree: WORKTREE, review: PACKET, outcome: 'kept' }),
        ]);
        const plain = await office([aTask({ status: 'idle', review: PACKET })]);
        for (const one of [working, ended, plain]) one.branches.dirty.set(WORKTREE.path, DIRTY);

        // Act
        const [, missing] = await working.review.taskFiles('nope');
        for (const one of [working, ended, plain]) await one.review.taskFiles('task-1');

        // Assert
        expect({
          missing: missing instanceof TaskNotFoundFailure,
          reviews: [working, ended, plain].map((one) => one.journal.get('task-1')?.review),
        }).toEqual({ missing: true, reviews: [undefined, PACKET, PACKET] });
      });

      it('merges, asks for a pull request or keeps nothing while files are not committed, and lists them on the packet', async () => {
        // Arrange
        const built = await dirtyOffice();

        // Act
        const failures = [
          (await built.review.ship('task-1', 'merge'))[1],
          (await built.review.ship('task-1', 'pullRequest'))[1],
          (await built.review.keep('task-1'))[1],
        ];

        // Assert
        expect({
          failures,
          task: built.journal.get('task-1'),
          calls: built.branches.calls,
        }).toEqual({
          failures: Array.from({ length: 3 }, () => new UncommittedWorkFailure(2)),
          // The packet was built clean (or git could not be read then): it now shows the "Commit and …" buttons.
          task: expect.objectContaining({
            status: 'idle',
            review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
          }),
          calls: [],
        });
      });

      it('commits them first when the user asks, then merges, asks for a pull request or keeps', async () => {
        // Arrange
        const merged = await dirtyOffice();
        const asked = await dirtyOffice();
        const kept = await dirtyOffice();
        const commit = `commit ${WORKTREE.path} Uncommitted work from Fix it`;

        // Act
        await merged.review.ship('task-1', 'merge', {}, {}, true);
        await asked.review.ship('task-1', 'pullRequest', {}, {}, true);
        await kept.review.keep('task-1', true);

        // Assert
        expect({
          merged: [merged.branches.calls, merged.journal.get('task-1')?.outcome],
          asked: [asked.branches.calls, asked.journal.get('task-1')?.following !== undefined],
          kept: [kept.branches.calls, kept.journal.get('task-1')?.outcome],
        }).toEqual({
          merged: [[commit, 'merge /work/orders-api office/ada main'], 'delivered'],
          asked: [[commit], true],
          kept: [[commit], 'kept'],
        });
      });

      it('stops listing the files once they are committed, even when the merge after fails', async () => {
        // Arrange: the packet lists the files, as after a refused ship.
        const built = await office([
          aTask({
            status: 'idle',
            title: 'Fix it',
            worktree: WORKTREE,
            review: { ...PACKET, uncommitted: { paths: DIRTY, count: 2 } },
          }),
        ]);
        built.branches.dirty.set(WORKTREE.path, DIRTY);
        built.branches.mergeFails = 'It conflicts.';

        // Act
        const [, failure] = await built.review.ship('task-1', 'merge', {}, {}, true);

        // Assert: the packet shows the plain Merge, pull request and Keep again.
        expect({
          failure: failure instanceof WorkspaceFailure && failure.message,
          task: built.journal.get('task-1'),
        }).toEqual({
          failure: 'It conflicts.',
          task: expect.objectContaining({ status: 'idle', review: PACKET }),
        });
      });

      it('keeps a packet with no worktree without asking git about commits', async () => {
        // Arrange
        const built = await office([aTask({ status: 'idle', review: PACKET })]);

        // Act
        const [, failure] = await built.review.keep('task-1');

        // Assert
        expect({
          failure,
          outcome: built.journal.get('task-1')?.outcome,
          calls: built.branches.calls,
        }).toEqual({ failure: undefined, outcome: 'kept', calls: [] });
      });

      it('ships as before when nothing is left to commit, and stops when the commit or the reading fails', async () => {
        // Arrange
        const clean = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);
        const commitFails = await dirtyOffice();
        commitFails.branches.commitFails = 'no identity';
        const unread = await dirtyOffice();
        unread.branches.uncommittedFails = 'not a repository';

        // Act
        const [, cleanFailure] = await clean.review.ship('task-1', 'merge', {}, {}, true);
        const [, commitFailure] = await commitFails.review.ship('task-1', 'merge', {}, {}, true);
        const [, unreadFailure] = await unread.review.keep('task-1', true);

        // Assert
        expect({
          clean: [cleanFailure, clean.branches.calls],
          commit: [commitFailure, commitFails.journal.get('task-1')?.outcome],
          unread: [unreadFailure, unread.journal.get('task-1')?.outcome],
        }).toEqual({
          clean: [undefined, ['merge /work/orders-api office/ada main']],
          commit: [new CommitFailure('no identity'), undefined],
          unread: [new WorkspaceFailure('not a repository'), undefined],
        });
      });
    });

    it('keeps the packet when its branch does not merge', async () => {
      // Arrange
      const built = await office(
        [aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })],
        aFloor({ git: {} }),
      );
      built.branches.mergeFails = 'It conflicts.';

      // Act
      const [, failure] = await built.review.ship('task-1', 'merge');

      // Assert
      expect({
        failure: failure instanceof WorkspaceFailure && failure.message,
        task: built.journal.get('task-1'),
        calls: built.branches.calls,
      }).toEqual({
        failure: 'It conflicts.',
        task: expect.objectContaining({ status: 'idle', review: PACKET }),
        calls: ['merge /work/orders-api office/ada -'],
      });
    });

    it('keeps the packet with the files that conflict, so the user can send it back to resolve', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);
      built.branches.conflicts = ['CHANGELOG.md'];

      // Act
      const [, failure] = await built.review.ship('task-1', 'merge');

      // Assert
      expect({ failure, task: built.journal.get('task-1') }).toEqual({
        failure: new MergeConflictFailure('main', ['CHANGELOG.md']),
        task: expect.objectContaining({
          status: 'idle',
          review: { ...PACKET, mergeConflict: { into: 'main', files: ['CHANGELOG.md'] } },
        }),
      });
    });

    it('replaces the conflict note at every later merge: a new conflict, another failure, or a merge that goes through', async () => {
      // Arrange
      const noted = { ...PACKET, mergeConflict: { into: 'main', files: ['CHANGELOG.md'] } };
      const reconflicts = await office([
        aTask({ status: 'idle', worktree: WORKTREE, review: noted }),
      ]);
      reconflicts.branches.conflicts = ['src/a.ts'];
      const fails = await office([aTask({ status: 'idle', worktree: WORKTREE, review: noted })]);
      fails.branches.mergeFails = 'main is locked.';
      const merges = await office([aTask({ status: 'idle', worktree: WORKTREE, review: noted })]);

      // Act
      await reconflicts.review.ship('task-1', 'merge');
      await fails.review.ship('task-1', 'merge');
      await merges.review.ship('task-1', 'merge');

      // Assert
      expect({
        reconflicts: reconflicts.journal.get('task-1')?.review?.mergeConflict,
        fails: fails.journal.get('task-1')?.review,
        merges: merges.journal.get('task-1')?.review?.mergeConflict,
      }).toEqual({
        reconflicts: { into: 'main', files: ['src/a.ts'] },
        fails: PACKET,
        merges: undefined,
      });
    });

    it('asks the lead for a pull request and follows it', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);

      // Act
      const [, failure] = await built.review.ship('task-1', 'pullRequest');

      // Assert
      const task = built.journal.get('task-1')!;
      expect({ failure, following: task.following, said: await said(built) }).toEqual({
        failure: undefined,
        following: { since: '2026-12-11T10:00:00.000Z' },
        said: [
          expect.stringContaining(
            '[Review] The user approved this work. Push the branch office/ada and open a pull request into main with the tools you have, then report it with the office tool delivery_report (or reply with its address).',
          ),
        ],
      });
    });

    it('asks for a pull request without naming a base the floor does not know', async () => {
      // Arrange
      const built = await office(
        [aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })],
        aFloor({ git: {} }),
      );

      // Act
      await built.review.ship('task-1', 'pullRequest');

      // Assert
      expect((await said(built))[0]).toContain('open a pull request with the tools you have');
    });

    it('accepts a deliverable, keeps a branch and drops work', async () => {
      // Arrange
      const built = await office([
        aTask({ id: 'report', status: 'idle', review: PACKET }),
        aTask({ id: 'kept', status: 'idle', worktree: WORKTREE, review: PACKET }),
        aTask({ id: 'dropped', status: 'idle', worktree: WORKTREE, review: PACKET }),
        aTask({ id: 'scratch', status: 'idle', review: PACKET }),
      ]);

      // Act
      await built.review.ship('report', 'accept');
      await built.review.keep('kept');
      await built.review.drop('dropped');
      await built.review.drop('scratch');

      // Assert
      expect({
        ended: built.journal.all().map((task) => [task.id, task.status, task.outcome]),
        calls: built.branches.calls,
      }).toEqual({
        ended: [
          ['report', 'closed', 'delivered'],
          ['kept', 'closed', 'kept'],
          ['dropped', 'closed', 'dropped'],
          ['scratch', 'closed', 'dropped'],
        ],
        calls: ['remove /work/orders-api office/ada'],
      });
    });

    it('tells the user the work was kept when a packet whose changes could not be read is dropped', async () => {
      // Arrange: one worktree git cannot read, one it can, and a packet with no worktree.
      const folder = await mkdtemp(join(tmpdir(), 'xp-review-drop-'));
      const git = (...args: string[]) => new GitCommand().run(folder, args);
      await git('init', '-q', '-b', 'main');
      await writeFile(join(folder, 'README.md'), '# Orders\n');
      await git('add', '.');
      await git(
        '-c',
        'user.name=Office',
        '-c',
        'user.email=office@example.com',
        'commit',
        '-q',
        '-m',
        'First',
      );
      const readable = { repository: folder, path: folder, branch: 'main' };
      const built = await office([
        aTask({
          id: 'unread',
          status: 'idle',
          title: 'Fix it',
          worktree: WORKTREE,
          review: PACKET,
        }),
        aTask({ id: 'read', status: 'idle', worktree: readable, review: PACKET }),
        aTask({ id: 'scratch', status: 'idle', review: PACKET }),
      ]);
      const { staffId: _nobody, ...alone } = aTask({
        id: 'alone',
        status: 'idle',
        title: 'Alone',
        worktree: WORKTREE,
        review: PACKET,
      });
      built.journal.save(alone);
      // Git refuses to delete a branch whose worktree is still there.
      built.branches.removeFails = 'checked out at the worktree';

      // Act
      for (const taskId of ['unread', 'read', 'scratch', 'alone']) await built.review.drop(taskId);
      await rm(folder, { recursive: true, force: true });

      // Assert
      expect({
        outcomes: built.journal.all().map((task) => task.outcome),
        notices: built.events
          .ofType('notice')
          .filter((event) => event.notice.kind === 'workKept')
          .map((event) => event.notice),
      }).toEqual({
        outcomes: ['dropped', 'dropped', 'dropped', 'dropped'],
        notices: [
          {
            kind: 'workKept',
            taskId: 'unread',
            title: 'Fix it',
            staffId: expect.any(String),
            branch: WORKTREE.branch,
            folder: WORKTREE.path,
          },
          {
            kind: 'workKept',
            taskId: 'alone',
            title: 'Alone',
            branch: WORKTREE.branch,
            folder: WORKTREE.path,
          },
        ],
      });
    });

    it('says nothing was kept when work whose changes could not be read is removed all the same', async () => {
      // Arrange: the base cannot be found, so the changes cannot be read, but the worktree is clean and goes.
      const built = await office([
        aTask({ status: 'idle', title: 'Fix it', worktree: WORKTREE, review: PACKET }),
      ]);

      // Act
      await built.review.drop('task-1');

      // Assert
      expect({
        outcome: built.journal.get('task-1')?.outcome,
        calls: built.branches.calls,
        kept: built.events.ofType('notice').filter((event) => event.notice.kind === 'workKept'),
      }).toEqual({
        outcome: 'dropped',
        calls: ['remove /work/orders-api office/ada'],
        kept: [],
      });
    });

    it('refuses what is not in review, a task that is gone, and a branch way without a branch', async () => {
      // Arrange
      const built = await office([
        aTask({ status: 'idle' }),
        aTask({ id: 'folder', status: 'idle', review: PACKET }),
        aTask({ id: 'away', floorId: 'gone', status: 'idle', worktree: WORKTREE, review: PACKET }),
      ]);
      built.journal.save({ ...built.journal.get('task-1')! });

      // Act
      const failures = [
        (await built.review.ship('task-1', 'accept'))[1],
        (await built.review.keep('nope'))[1],
        (await built.review.drop('task-1'))[1],
        (await built.review.ship('folder', 'merge'))[1],
        (await built.review.ship('folder', 'pullRequest'))[1],
      ];
      const [, gone] = await built.review.ship('away', 'merge');

      // Assert
      expect({ failures: failures.map((failure) => failure?.constructor.name), gone }).toEqual({
        failures: [
          'InvalidTaskTransitionFailure',
          'TaskNotFoundFailure',
          'InvalidTaskTransitionFailure',
          'InvalidTaskTransitionFailure',
          'InvalidTaskTransitionFailure',
        ],
        gone: undefined,
      });
    });

    it('ships nothing when the floor cannot be read', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })]);
      built.floors.failOn('get', new StorageFailure('unreadable'));

      // Act
      const [, failure] = await built.review.ship('task-1', 'merge');

      // Assert
      expect({ failure: failure?.constructor.name, calls: built.branches.calls }).toEqual({
        failure: 'StorageFailure',
        calls: [],
      });
    });

    it('drops nothing when the task cannot close', async () => {
      // Arrange
      const built = await office([
        aTask({ status: 'working', worktree: WORKTREE, review: PACKET }),
      ]);

      // Act
      const [, failure] = await built.review.drop('task-1');

      // Assert
      expect({ failure: failure?.constructor.name, calls: built.branches.calls }).toEqual({
        failure: 'InvalidTaskTransitionFailure',
        calls: [],
      });
    });
  });

  describe('task copies', () => {
    const COPY = {
      taskId: 'task-1',
      source: '/work/orders-api',
      path: '/office/floors/floor-1/tasks/task-1/copy/files',
    };

    it('runs the checks in the task’s copy', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', turns: 1, copy: COPY })], aFloor());
      await built.rules.add({ kind: 'check', title: 'Build', text: 'npm run build' });

      // Act
      await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect(built.checks.calls[0]?.cwd).toBe(COPY.path);
    });

    it('makes a packet that changed no file and no spec an answer, and one whose changes could not be read not', async () => {
      // Arrange
      const answered = await office([aTask({ status: 'idle', turns: 1, copy: COPY })], aFloor());
      const unread = await office([aTask({ status: 'idle', turns: 1, copy: COPY })], aFloor());
      const changed = await office([aTask({ status: 'idle', turns: 1, copy: COPY })], aFloor());
      unread.copies.failOn('changes', 'The copy could not be read.');
      changed.copies.changed = [{ path: 'README.md', change: 'changed' }];

      // Act
      for (const built of [answered, unread, changed])
        await built.review.turnEnded(built.journal.get('task-1')!);

      // Assert
      expect(
        [answered, unread, changed].map((built) => built.journal.get('task-1')?.review?.answer),
      ).toEqual([true, undefined, undefined]);
    });

    it('writes the copy back to the floor, with the user’s picks, before it delivers the work', async () => {
      // Arrange
      const built = await office([
        aTask({ status: 'idle', copy: COPY, review: PACKET }),
        aTask({
          id: 'task-2',
          status: 'idle',
          copy: { ...COPY, taskId: 'task-2' },
          review: PACKET,
        }),
      ]);

      // Act
      await built.review.ship('task-1', 'accept', { 'README.md': 'task' });
      await built.review.ship('task-2', 'accept');

      // Assert
      expect({
        accepted: built.copies.accepted.map((each) => [each.copy.taskId, each.picks]),
        ended: ['task-1', 'task-2'].map((id) => built.journal.get(id)?.outcome),
      }).toEqual({
        accepted: [
          ['task-1', { 'README.md': 'task' }],
          ['task-2', {}],
        ],
        ended: ['delivered', 'delivered'],
      });
    });

    it('keeps the packet, listing the files to pick and the locked ones, while the copy cannot go back', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', copy: COPY, review: PACKET })]);
      const conflicts = [{ path: 'README.md', kind: 'lines' as const }];
      built.copies.report = { conflicts, locked: ['notes.xlsx'], written: 0 };

      // Act
      const [, failure] = await built.review.ship('task-1', 'accept');

      // Assert
      expect({ failure, task: built.journal.get('task-1') }).toEqual({
        failure: new CopyBlockedFailure('conflicts', 1),
        task: expect.objectContaining({
          status: 'idle',
          review: { ...PACKET, conflicts, locked: ['notes.xlsx'] },
        }),
      });
    });

    it('keeps the packet with the files the account may not write and their fix, in place of the earlier ones', async () => {
      // Arrange
      const earlier = {
        folder: '/work',
        paths: ['/work/old.md'],
        more: 0,
        system: 'linux' as const,
      };
      const refused = {
        folder: '/work',
        paths: ['/work/notes.md'],
        more: 0,
        system: 'linux' as const,
        fix: 'sudo …',
      };
      const built = await office([
        aTask({ status: 'idle', copy: COPY, review: { ...PACKET, refused: earlier } }),
      ]);
      const twice = await office([
        aTask({ status: 'idle', copy: COPY, review: { ...PACKET, refused: earlier } }),
      ]);
      built.copies.report = { conflicts: [], locked: [], refused, written: 0 };
      twice.copies.report = { conflicts: [], locked: ['busy.md'], written: 0 };

      // Act
      const [, failure] = await built.review.ship('task-1', 'accept');
      await twice.review.ship('task-1', 'accept');

      // Assert
      expect({
        failure,
        review: built.journal.get('task-1')?.review,
        after: twice.journal.get('task-1')?.review,
      }).toEqual({
        failure: new CopyBlockedFailure('refused', 1),
        review: { ...PACKET, conflicts: [], locked: [], refused },
        after: { ...PACKET, conflicts: [], locked: ['busy.md'] },
      });
    });

    it('keeps the packet when the copy cannot be read', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle', copy: COPY, review: PACKET })]);
      built.copies.failOn('accept', 'The task’s changes could not be accepted: gone');

      // Act
      const [, failure] = await built.review.ship('task-1', 'accept');

      // Assert
      expect({ failure, outcome: built.journal.get('task-1')?.outcome }).toEqual({
        failure: new WorkspaceFailure('The task’s changes could not be accepted: gone'),
        outcome: undefined,
      });
    });
  });

  describe('finishing on its own', () => {
    const PASSED = { title: 'Build', command: 'npm run build', passed: true, output: 'built' };
    /** A packet whose checks all passed: the only kind that may ship without the user. */
    const CHECKED = { ...PACKET, checks: [PASSED] };

    it('accepts a done packet of a task that finishes on its own, and merges one with a branch', async () => {
      // Arrange
      const built = await office([
        aTask({
          status: 'idle',
          turns: 1,
          finishOnItsOwn: true,
          review: { ...PACKET, checks: [PASSED] },
        }),
        aTask({
          id: 'task-2',
          status: 'idle',
          turns: 1,
          finishOnItsOwn: true,
          worktree: WORKTREE,
          review: CHECKED,
        }),
      ]);

      // Act
      await built.review.finishOnItsOwn(built.journal.get('task-1')!);
      await built.review.finishOnItsOwn(built.journal.get('task-2')!);

      // Assert
      expect({
        ended: ['task-1', 'task-2'].map((id) => [
          built.journal.get(id)?.status,
          built.journal.get(id)?.outcome,
        ]),
        calls: built.branches.calls,
      }).toEqual({
        ended: [
          ['closed', 'delivered'],
          ['closed', 'delivered'],
        ],
        calls: ['merge /work/orders-api office/ada main'],
      });
    });

    it.each([
      ['the user decides', { finishOnItsOwn: undefined }],
      ['no packet was made', { review: undefined }],
      ['the floor has no checks', { review: PACKET }],
      ['a check failed', { review: { ...PACKET, checks: [{ ...PASSED, passed: false }] } }],
      [
        'its person asks the user something',
        { needsReply: [{ text: 'Which database?', options: [] }] },
      ],
      [
        'it waits on a permission',
        {
          pendingPermission: {
            id: 'perm-1',
            title: 'Run',
            detail: 'npm test',
            options: [],
            requestedAt: PACKET.since,
          },
        },
      ],
      ['a pull request is followed', { following: { since: PACKET.since } }],
      ['it is one attempt of a race', { race: { id: 'race-1', attempt: 1, of: 2 } }],
      [
        'files were not committed',
        { review: { ...CHECKED, uncommitted: { paths: ['a.ts'], count: 1 } } },
      ],
      ['it is working again', { status: 'working' as const }],
      ['it moved on to another turn', { turns: 2 }],
    ])('leaves a packet for the user when %s', async (_, changes) => {
      // Arrange
      const built = await office([
        aTask({ status: 'idle', turns: 1, finishOnItsOwn: true, review: CHECKED, ...changes }),
      ]);

      // Act
      await built.review.finishOnItsOwn(aTask({ turns: 1 }));

      // Assert
      expect(built.journal.get('task-1')?.outcome).toBeUndefined();
    });

    it('closes an answer instead of shipping it, and does not count it delivered', async () => {
      // Arrange
      const built = await office([
        aTask({
          status: 'idle',
          turns: 1,
          finishOnItsOwn: true,
          worktree: WORKTREE,
          review: { ...CHECKED, answer: true },
        }),
      ]);

      // Act
      await built.review.finishOnItsOwn(built.journal.get('task-1')!);

      // Assert
      expect({
        status: built.journal.get('task-1')?.status,
        outcome: built.journal.get('task-1')?.outcome,
        calls: built.branches.calls,
      }).toEqual({ status: 'closed', outcome: undefined, calls: [] });
    });

    it('leaves a packet for the user when its branch does not merge, and a task that is gone', async () => {
      // Arrange
      const built = await office([
        aTask({ status: 'idle', finishOnItsOwn: true, worktree: WORKTREE, review: CHECKED }),
      ]);
      built.branches.mergeFails = 'It conflicts.';

      // Act
      await built.review.finishOnItsOwn(built.journal.get('task-1')!);
      await built.review.finishOnItsOwn(aTask({ id: 'gone' }));

      // Assert
      expect(built.journal.get('task-1')).toEqual(
        expect.objectContaining({ status: 'idle', review: CHECKED }),
      );
    });
  });

  describe('races', () => {
    const RACE = { id: 'race-1', of: 3 };

    it('keeps one attempt: the others end dropped, working or not, their branches deleted, and it stays a packet', async () => {
      // Arrange
      const built = await office([
        aTask({
          id: 'one',
          status: 'idle',
          worktree: WORKTREE,
          review: PACKET,
          race: { ...RACE, attempt: 1 },
        }),
        aTask({
          id: 'two',
          status: 'idle',
          worktree: { ...WORKTREE, branch: 'office/rui' },
          review: PACKET,
          race: { ...RACE, attempt: 2 },
        }),
        aTask({ id: 'three', status: 'closed', race: { ...RACE, attempt: 3 } }),
        aTask({ id: 'done', status: 'closed', outcome: 'kept', race: { ...RACE, attempt: 3 } }),
        aTask({ id: 'apart', status: 'idle', race: { id: 'race-2', of: 2, attempt: 1 } }),
      ]);

      // Act
      const [, failure] = await built.review.keepAttempt('one');

      // Assert
      expect({
        failure,
        ended: built.journal
          .all()
          .map((task) => [task.id, task.status, task.outcome, Boolean(task.review)]),
        calls: built.branches.calls,
      }).toEqual({
        failure: undefined,
        ended: [
          ['one', 'idle', undefined, true],
          ['two', 'closed', 'dropped', false],
          ['three', 'closed', 'dropped', false],
          ['done', 'closed', 'kept', false],
          ['apart', 'idle', undefined, false],
        ],
        calls: ['remove /work/orders-api office/rui'],
      });
    });

    it('keeps no attempt that is not a packet of a race, and stops when another cannot close', async () => {
      // Arrange
      const built = await office([
        aTask({ id: 'alone', status: 'idle', review: PACKET }),
        aTask({ id: 'one', status: 'idle', review: PACKET, race: { ...RACE, attempt: 1 } }),
        aTask({ id: 'busy', status: 'working', race: { ...RACE, attempt: 2 } }),
      ]);
      vi.spyOn(built.tasksService, 'close').mockResolvedValueOnce(
        Fail(new TaskNotFoundFailure('busy')),
      );

      // Act
      const failures = [
        (await built.review.keepAttempt('alone'))[1]?.constructor.name,
        (await built.review.keepAttempt('busy'))[1]?.constructor.name,
        (await built.review.keepAttempt('one'))[1],
      ];

      // Assert
      expect({ failures, busy: built.journal.get('busy')?.outcome }).toEqual({
        failures: [
          'InvalidTaskTransitionFailure',
          'InvalidTaskTransitionFailure',
          new TaskNotFoundFailure('busy'),
        ],
        busy: undefined,
      });
    });
  });

  describe('follow', () => {
    it('delivers a followed pull request once its branch reaches the base, closing its task', async () => {
      // Arrange
      const followed = {
        since: '2026-12-01T00:00:00.000Z',
        url: 'https://code.example.com/pull/1',
      };
      const built = await office([
        aTask({ id: 'merged', status: 'idle', worktree: WORKTREE, following: followed }),
        aTask({
          id: 'closed',
          status: 'closed',
          worktree: { ...WORKTREE, branch: 'office/rui' },
          following: followed,
        }),
        aTask({
          id: 'open',
          status: 'idle',
          worktree: { ...WORKTREE, branch: 'office/eva' },
          following: followed,
        }),
        aTask({
          id: 'done',
          status: 'closed',
          worktree: WORKTREE,
          following: followed,
          outcome: 'kept',
        }),
        aTask({
          id: 'away',
          floorId: 'gone',
          status: 'closed',
          worktree: WORKTREE,
          following: followed,
        }),
      ]);
      built.branches.reached.add('office/ada');
      built.branches.reached.add('office/rui');

      // Act
      await built.review.follow();

      // Assert
      expect(
        built.journal.all().map((task) => [task.id, task.status, task.outcome, !!task.following]),
      ).toEqual([
        ['merged', 'closed', 'delivered', false],
        ['closed', 'closed', 'delivered', false],
        ['open', 'idle', undefined, true],
        ['done', 'closed', 'kept', true],
        ['away', 'closed', 'delivered', false],
      ]);
    });

    it('waits for the next run after the merge, and drops a pull request its lead reported closed', async () => {
      // Arrange
      const since = '2026-12-01T00:00:00.000Z';
      const report = (
        state: 'open' | 'merged' | 'closed',
        nextRun?: 'pending' | 'green' | 'red',
      ) => ({
        since,
        report: { state, ...(nextRun ? { nextRun } : {}), reportedAt: since },
      });
      const built = await office([
        aTask({
          id: 'red',
          status: 'idle',
          worktree: WORKTREE,
          following: report('merged', 'red'),
        }),
        aTask({
          id: 'green',
          status: 'idle',
          worktree: WORKTREE,
          following: report('merged', 'green'),
        }),
        aTask({
          id: 'said',
          status: 'idle',
          worktree: { ...WORKTREE, branch: 'x' },
          following: report('merged'),
        }),
        aTask({
          id: 'shut',
          status: 'idle',
          worktree: { ...WORKTREE, branch: 'y' },
          following: report('closed'),
        }),
        aTask({
          id: 'open',
          status: 'idle',
          worktree: { ...WORKTREE, branch: 'z' },
          following: report('open'),
        }),
      ]);
      built.branches.reached.add('office/ada');

      // Act
      await built.review.follow();

      // Assert
      expect(built.journal.all().map((task) => [task.id, task.outcome])).toEqual([
        ['red', undefined],
        ['green', 'delivered'],
        ['said', 'delivered'],
        ['shut', 'dropped'],
        ['open', undefined],
      ]);
    });
  });

  describe('delivery reports', () => {
    it('follows a reported pull request, keeping its address and when it started', async () => {
      // Arrange
      const following = {
        since: '2026-12-01T00:00:00.000Z',
        url: 'https://code.example.com/pull/1',
      };
      const built = await office([
        aTask({ id: 'kept', status: 'idle', worktree: WORKTREE, following }),
        aTask({ id: 'fresh', status: 'idle', worktree: WORKTREE }),
      ]);

      // Act
      const [kept] = await built.review.report('kept', { state: 'open', checks: 'pending' });
      const [fresh] = await built.review.report('fresh', {
        state: 'merged',
        nextRun: 'pending',
        url: 'https://code.example.com/pull/2',
      });
      const [blank] = await built.review.report('fresh', { state: 'open' });

      // Assert
      expect({
        outcomes: [kept, fresh, blank],
        following: ['kept', 'fresh'].map((id) => built.journal.get(id)!.following),
      }).toEqual({
        outcomes: [undefined, undefined, undefined],
        following: [
          {
            ...following,
            report: { state: 'open', checks: 'pending', reportedAt: '2026-12-11T10:00:00.000Z' },
          },
          {
            since: '2026-12-11T10:00:00.000Z',
            url: 'https://code.example.com/pull/2',
            report: { state: 'open', reportedAt: '2026-12-11T10:00:00.000Z' },
          },
        ],
      });
    });

    it('settles a pull request at once when the report says it ended', async () => {
      // Arrange
      const built = await office([
        aTask({ id: 'merged', status: 'idle', worktree: WORKTREE }),
        aTask({ id: 'closed', status: 'closed', worktree: WORKTREE }),
        aTask({ id: 'bare', status: 'idle', worktree: WORKTREE }),
      ]);

      // Act
      const results = [
        await built.review.report('merged', { state: 'merged', nextRun: 'green' }),
        await built.review.report('closed', { state: 'closed' }),
        await built.review.report('bare', { state: 'open' }),
      ];

      // Assert
      expect({
        outcomes: results.map(([outcome]) => outcome),
        tasks: built.journal
          .all()
          .map((task) => [task.id, task.status, task.outcome, !!task.following]),
      }).toEqual({
        outcomes: ['delivered', 'dropped', undefined],
        tasks: [
          ['merged', 'closed', 'delivered', false],
          ['closed', 'closed', 'dropped', false],
          ['bare', 'idle', undefined, true],
        ],
      });
    });

    it('refuses a report for a task that is gone or has no branch', async () => {
      // Arrange
      const built = await office([aTask({ status: 'idle' })]);

      // Act
      const [, gone] = await built.review.report('nope', { state: 'open' });
      const [, folder] = await built.review.report('task-1', { state: 'open' });

      // Assert
      expect({ gone, folder }).toEqual({
        gone: new TaskNotFoundFailure('nope'),
        folder: new NoBranchFailure('task-1'),
      });
    });
  });
  describe('the floor’s spec', () => {
    const PAY = {
      id: 'req-pay',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [{ id: 'scn-pay', when: 'the card is valid', then: 'the order is paid' }],
    };
    const CHECKOUT: SpecCapability = {
      id: 'cap-checkout',
      floorId: 'floor-1',
      name: 'Checkout',
      description: 'Paying for an order.',
      requirements: [PAY],
      kept: true,
      source: { kind: 'you' },
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
    const adding = (title: string): SpecDelta => ({
      id: `dlt-${title}`,
      kind: 'add',
      capability: 'Checkout',
      capabilityId: 'cap-checkout',
      title,
      statement: 'It works.',
      scenarios: [{ id: `scn-${title}`, when: 'asked', then: 'it works' }],
    });
    /** A change to the requirement as it was before someone edited it: the floor's spec moved past it. */
    const OUTDATED: SpecDelta = {
      id: 'dlt-old',
      kind: 'change',
      capabilityId: 'cap-checkout',
      requirementId: 'req-pay',
      title: 'Pay by wallet',
      statement: 'A buyer pays with a wallet.',
      scenarios: PAY.scenarios,
      base: { ...PAY, statement: 'A buyer pays.' },
    };
    const intended = (id: string, deltas: readonly SpecDelta[]): SpecChange => ({
      id,
      floorId: 'floor-1',
      deltas,
      marks: [],
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    });

    async function withSpec(tasks: Task[], changes: SpecChange[]) {
      const built = testOffice({
        floors: [aFloor({ git: { baseBranch: 'main' } })],
        tasks,
        spec: [CHECKOUT],
        specChanges: changes,
      });
      await built.journal.load();
      await built.rules.load();
      await built.spec.load();
      await built.specChanges.load();
      return built;
    }

    const titles = (built: Awaited<ReturnType<typeof withSpec>>) =>
      built.spec
        .kept('floor-1')
        .flatMap((capability) => capability.requirements.map((r) => r.title));
    const specNotices = (built: Awaited<ReturnType<typeof withSpec>>) =>
      built.events.ofType('notice').filter((event) => event.notice.kind === 'specApplied');

    describe('happy path', () => {
      it('merging and accepting write the change into the spec; keeping and dropping let it go', async () => {
        // Arrange
        const built = await withSpec(
          [
            aTask({ id: 'merged', status: 'idle', worktree: WORKTREE, review: PACKET }),
            aTask({ id: 'accepted', status: 'idle', review: PACKET }),
            aTask({ id: 'kept', status: 'idle', worktree: WORKTREE, review: PACKET }),
            aTask({ id: 'dropped', status: 'idle', worktree: WORKTREE, review: PACKET }),
          ],
          ['merged', 'accepted', 'kept', 'dropped'].map((id) => intended(id, [adding(id)])),
        );

        // Act
        await built.review.ship('merged', 'merge');
        await built.review.ship('accepted', 'accept');
        await built.review.keep('kept');
        await built.review.drop('dropped');

        // Assert
        expect({
          titles: titles(built),
          left: built.specChangeRecords.all(),
          notices: specNotices(built),
        }).toEqual({ titles: ['Pay by card', 'merged', 'accepted'], left: [], notices: [] });
      });

      it('a branch the user already merged by hand is delivered with its change, and the user told it is already in', async () => {
        // Arrange
        const built = await withSpec(
          [
            aTask({
              id: 'merged',
              title: 'Pay by card',
              staffId: 'staff-1',
              status: 'idle',
              worktree: WORKTREE,
              review: PACKET,
            }),
          ],
          [intended('merged', [adding('merged')])],
        );
        built.branches.alreadyIn = true;
        const { staffId: _nobody, ...unstaffed } = aTask({
          id: 'unstaffed',
          title: 'Nobody’s',
          status: 'idle',
          worktree: WORKTREE,
          review: PACKET,
        });
        built.journal.save(unstaffed);

        // Act
        const [, failure] = await built.review.ship('merged', 'merge');
        await built.review.ship('unstaffed', 'merge');

        // Assert
        expect({
          failure,
          outcome: built.journal.get('merged')?.outcome,
          titles: titles(built),
          calls: built.branches.calls,
          told: built.events
            .ofType('notice')
            .filter((event) => event.notice.kind === 'alreadyMerged')
            .map((event) => event.notice),
        }).toEqual({
          failure: undefined,
          outcome: 'delivered',
          titles: ['Pay by card', 'merged'],
          calls: [
            'merge /work/orders-api office/ada main',
            'merge /work/orders-api office/ada main',
          ],
          told: [
            {
              kind: 'alreadyMerged',
              taskId: 'merged',
              title: 'Pay by card',
              staffId: 'staff-1',
              into: 'main',
            },
            { kind: 'alreadyMerged', taskId: 'unstaffed', title: 'Nobody’s', into: 'main' },
          ],
        });
      });

      it('a pull request waits, then writes its change once when both the report and a look see it merged', async () => {
        // Arrange
        const built = await withSpec(
          [aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })],
          [intended('task-1', [adding('Receipt')])],
        );
        await built.review.ship('task-1', 'pullRequest');
        const waiting = built.specChanges.of('task-1');
        built.branches.reached.add('office/ada');

        // Act
        await Promise.all([
          built.review.follow(),
          built.review.report('task-1', { state: 'merged', nextRun: 'green' }),
        ]);
        await built.review.report('task-1', { state: 'merged', nextRun: 'green' });

        // Assert
        expect({
          waiting: waiting?.id,
          titles: titles(built),
          left: built.specChangeRecords.all(),
          notices: specNotices(built).length,
          outcome: built.journal.get('task-1')?.outcome,
        }).toEqual({
          waiting: 'task-1',
          titles: ['Pay by card', 'Receipt'],
          left: [],
          notices: 1,
          outcome: 'delivered',
        });
      });

      it('a pull request reported closed lets its change go, and a look after never writes it', async () => {
        // Arrange
        const built = await withSpec(
          [aTask({ status: 'idle', worktree: WORKTREE, following: { since: TEST_NOW } })],
          [intended('task-1', [adding('Receipt')])],
        );
        built.branches.reached.add('office/ada');
        const apply = vi.spyOn(built.specChanges, 'apply');

        // Act
        // The look starts before the report lands, so it still sees the branch merged and tries to write the change.
        await Promise.all([
          built.review.follow(),
          built.review.report('task-1', { state: 'closed' }),
        ]);

        // Assert
        expect({
          tried: apply.mock.calls.map(([task]) => task.id),
          titles: titles(built),
          left: built.specChangeRecords.all(),
          notices: specNotices(built),
          outcome: built.journal.get('task-1')?.outcome,
        }).toEqual({
          tried: ['task-1'],
          titles: ['Pay by card'],
          left: [],
          notices: [],
          outcome: 'dropped',
        });
      });

      it('keeping one attempt lets the others’ changes go, and the kept one’s stays', async () => {
        // Arrange
        const RACE = { id: 'race-1', of: 3 };
        const built = await withSpec(
          [
            aTask({ id: 'one', status: 'idle', review: PACKET, race: { ...RACE, attempt: 1 } }),
            aTask({ id: 'two', status: 'idle', review: PACKET, race: { ...RACE, attempt: 2 } }),
            aTask({
              id: 'three',
              status: 'idle',
              following: { since: TEST_NOW },
              race: { ...RACE, attempt: 3 },
            }),
          ],
          ['one', 'two', 'three'].map((id) => intended(id, [adding(id)])),
        );

        // Act
        await built.review.keepAttempt('one');
        await built.review.ship('one', 'accept');

        // Assert
        expect({ titles: titles(built), left: built.specChangeRecords.all() }).toEqual({
          titles: ['Pay by card', 'one'],
          left: [],
        });
      });

      it('ships an out-of-date delta as picked', async () => {
        // Arrange
        const built = await withSpec(
          [aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })],
          [intended('task-1', [OUTDATED, adding('Receipt')])],
        );

        // Act
        const [, failure] = await built.review.ship('task-1', 'merge', {}, { 'dlt-old': 'apply' });

        // Assert
        expect({ failure, titles: titles(built) }).toEqual({
          failure: undefined,
          titles: ['Pay by wallet', 'Receipt'],
        });
      });

      it('a packet that changed no file but intends a spec change is not an answer', async () => {
        // Arrange
        const copy = {
          taskId: 'task-1',
          source: '/work/orders-api',
          path: '/office/floors/floor-1/tasks/task-1/copy/files',
        };
        const built = await withSpec(
          [aTask({ status: 'idle', turns: 1, copy })],
          [intended('task-1', [adding('Receipt')])],
        );

        // Act
        await built.review.turnEnded(built.journal.get('task-1')!);

        // Assert
        expect(built.journal.get('task-1')?.review).toEqual(
          expect.not.objectContaining({ answer: true }),
        );
      });

      it('finishing on its own writes the change and tells the user', async () => {
        // Arrange
        const built = await withSpec(
          [
            aTask({
              status: 'idle',
              turns: 1,
              finishOnItsOwn: true,
              review: {
                ...PACKET,
                checks: [{ title: 'Build', command: 'npm run build', passed: true, output: '' }],
              },
            }),
          ],
          [intended('task-1', [adding('Receipt')])],
        );

        // Act
        await built.review.finishOnItsOwn(built.journal.get('task-1')!);

        // Assert
        expect({
          titles: titles(built),
          notices: specNotices(built).map((event) => event.notice),
        }).toEqual({
          titles: ['Pay by card', 'Receipt'],
          notices: [
            {
              kind: 'specApplied',
              taskId: 'task-1',
              title: 'Fix the bug',
              floorId: 'floor-1',
              staffId: 'staff-1',
              applied: ['Receipt'],
              skipped: [],
              more: 0,
            },
          ],
        });
      });
    });

    describe('error handling', () => {
      it.each(['merge', 'pullRequest', 'accept'] as const)(
        'refuses to %s while an out-of-date delta has no pick, and the packet stays',
        async (way) => {
          // Arrange
          const built = await withSpec(
            [aTask({ status: 'idle', worktree: WORKTREE, review: PACKET })],
            [intended('task-1', [OUTDATED])],
          );

          // Act
          const [, failure] = await built.review.ship('task-1', way);

          // Assert
          expect({
            failure,
            task: built.journal.get('task-1'),
            calls: built.branches.calls,
            change: built.specChanges.of('task-1')?.id,
          }).toEqual({
            failure: new SpecPicksNeededFailure('task-1', 1),
            task: expect.objectContaining({ status: 'idle', review: PACKET }),
            calls: [],
            change: 'task-1',
          });
        },
      );

      it('finishing on its own leaves a packet for the user while an out-of-date delta has no pick', async () => {
        // Arrange
        const checked = {
          ...PACKET,
          checks: [{ title: 'Build', command: 'npm run build', passed: true, output: '' }],
        };
        const built = await withSpec(
          [aTask({ status: 'idle', turns: 1, finishOnItsOwn: true, review: checked })],
          [intended('task-1', [OUTDATED])],
        );

        // Act
        await built.review.finishOnItsOwn(built.journal.get('task-1')!);

        // Assert
        expect({
          task: built.journal.get('task-1'),
          titles: titles(built),
          change: built.specChanges.of('task-1')?.id,
          notices: specNotices(built),
        }).toEqual({
          task: expect.objectContaining({ status: 'idle', review: checked }),
          titles: ['Pay by card'],
          change: 'task-1',
          notices: [],
        });
      });
    });
  });
});
