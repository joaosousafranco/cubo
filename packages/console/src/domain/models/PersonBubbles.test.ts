import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Compaction } from '@cubo/contract/kernel/Compaction';

import { aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';
import { NEW_HIRE_MS } from './PersonBubble';
import { PersonBubbles } from './PersonBubbles';
import { PersonContexts } from './PersonContexts';
import { TaskTree } from './TaskTree';

const personBubbles = new PersonBubbles(
  new OfficeSelectors(),
  new TaskTree(new OfficeSelectors()),
  new PersonContexts(new OfficeSelectors(), new Compaction()),
);

const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const ADA = aPerson({ hiredAt: '2026-12-01T00:00:00.000Z' });

const bubbleWith = (tasks: TaskView[], person = ADA) =>
  personBubbles.personBubble(
    aSnapshot({ staff: [person, aPerson({ id: 'staff-2', name: 'Rui' })], tasks }),
    person,
    NOW,
  );

describe('PersonBubbles', () => {
  describe('personBubble', () => {
    it.each([
      [
        'thinks while it works without a plan',
        [aTask({ status: 'working' })],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'says it compacts, ahead of what it is doing',
        [aTask({ status: 'working', compacting: true, operation: 'Edit app.ts', doing: 'typing' })],
        { tone: 'work', says: 'compacting' },
      ],
      [
        'shows the plan step under way',
        [
          aTask({
            status: 'starting',
            plan: [
              { content: 'Read', status: 'completed', priority: 'medium' },
              { content: 'Write the fix', status: 'in_progress', priority: 'medium' },
            ],
          }),
        ],
        { tone: 'work', says: 'step', step: 'Write the fix' },
      ],
      [
        'asks to approve a permission',
        [
          aTask({
            status: 'waiting',
            pendingPermission: {
              id: 'p',
              title: 'Run npm test',
              options: [],
              requestedAt: '2026-12-12T11:00:00.000Z',
            },
          }),
        ],
        { tone: 'hand', says: 'approve', title: 'Run npm test' },
      ],
      ['has a question', [aTask({ status: 'waiting' })], { tone: 'hand', says: 'question' }],
      [
        'asks you to choose',
        [
          aTask({
            status: 'waiting',
            pendingPermission: {
              id: 'q',
              title: 'Which?',
              question: true,
              options: [],
              requestedAt: '2026-12-12T11:00:00.000Z',
            },
          }),
        ],
        { tone: 'hand', says: 'question' },
      ],
      ['failed', [aTask({ status: 'failed' })], { tone: 'failed', says: 'failed' }],
      [
        'needs the user when the turn ended asking something',
        [aTask({ status: 'idle', needsReply: [{ text: 'Which one?', options: [] }] })],
        { tone: 'hand', says: 'needsYou' },
      ],
      [
        'waits for the colleagues on its sub-tasks',
        [
          aTask({ status: 'idle' }),
          aTask({ id: 'sub', staffId: 'staff-2', parentTaskId: 'task-1', status: 'working' }),
        ],
        { tone: 'work', says: 'waitingFor', who: 'Rui' },
      ],
      [
        'waits for the colleague who gave out its sub-task',
        [
          aTask({ id: 'lead', staffId: 'staff-2', status: 'working' }),
          aTask({ status: 'idle', parentTaskId: 'lead' }),
        ],
        { tone: 'work', says: 'waitingFor', who: 'Rui' },
      ],
      [
        'names the operation it is on, without the harness’s code marks',
        [aTask({ status: 'working', doing: 'typing', operation: 'Edit `src/cart.ts`' })],
        { tone: 'work', says: 'operation', operation: 'Edit src/cart.ts' },
      ],
      [
        'thinks between operations',
        [aTask({ status: 'working', doing: 'thinking', operation: 'Edit src/cart.ts' })],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'says when its repeating task runs next',
        [
          aTask({
            status: 'idle',
            repeat: {
              instruction: 'Check',
              everySeconds: 60,
              paused: false,
              runs: 1,
              nextRunAt: '2026-12-12T12:01:30.000Z',
            },
          }),
        ],
        { tone: 'work', says: 'nextRound', at: '2026-12-12T12:01:30.000Z' },
      ],
      [
        'is done while its paused repeat waits',
        [
          aTask({
            status: 'idle',
            repeat: {
              ...{
                instruction: 'Check',
                everySeconds: 60,
                paused: false,
                runs: 1,
                nextRunAt: '2026-12-12T12:01:30.000Z',
              },
              paused: true,
            },
          }),
        ],
        { tone: 'done', says: 'done' },
      ],
      [
        'is done when a round’s work waits for review',
        [
          aTask({
            status: 'idle',
            repeat: {
              instruction: 'Check',
              everySeconds: 60,
              paused: false,
              runs: 1,
              nextRunAt: '2026-12-12T12:01:30.000Z',
            },
            review: { summary: 'Done', since: '2026-12-12T11:00:00.000Z', checks: [] },
          }),
        ],
        { tone: 'done', says: 'done' },
      ],
      [
        'is done once its work waits for the user’s review',
        [aTask({ status: 'idle' })],
        { tone: 'done', says: 'done' },
      ],
    ] as const)('%s', (_case, tasks, bubble) => {
      // Act
      const shown = bubbleWith([...tasks]);

      // Assert
      expect(shown).toEqual(bubble);
    });

    it.each([
      ['only queued work', [aTask({ status: 'queued' })]],
      ['only stopped work', [aTask({ status: 'stopped' })]],
      ['no work', []],
    ] as const)('shows nothing for someone with %s', (_case, tasks) => {
      // Act
      const shown = bubbleWith([...tasks]);

      // Assert
      expect(shown).toBeUndefined();
    });

    it('says the office just hired someone, while they start and while they wait for work, for ten minutes', () => {
      // Arrange
      const fresh = aPerson({
        autoHired: true,
        hiredAt: new Date(NOW - NEW_HIRE_MS + 1000).toISOString(),
      });
      const older = aPerson({
        autoHired: true,
        hiredAt: new Date(NOW - NEW_HIRE_MS).toISOString(),
      });

      // Act
      const shown = {
        working: bubbleWith([aTask({ status: 'working' })], fresh),
        waiting: bubbleWith([], fresh),
        later: bubbleWith([], older),
      };

      // Assert
      expect(shown).toEqual({
        working: { tone: 'new', says: 'new' },
        waiting: { tone: 'new', says: 'new' },
        later: undefined,
      });
    });

    it('says a person compacts while their latest floor chat does, when they have no open task', () => {
      // Arrange
      const snapshot = aSnapshot({
        staff: [ADA],
        floorChats: [
          {
            id: 'chat-1',
            floorId: 'floor-1',
            title: 'Ideas',
            staffId: ADA.id,
            startedAt: '2026-12-12T11:00:00.000Z',
            updatedAt: '2026-12-12T11:00:00.000Z',
            working: true,
            compacting: true,
          },
        ],
      });

      // Act
      const bubble = personBubbles.personBubble(snapshot, ADA, NOW);

      // Assert
      expect(bubble).toEqual({ tone: 'work', says: 'compacting' });
    });
  });

  describe('newHireEndsAt', () => {
    const hiredAgo = (id: string, ms: number, autoHired = true) =>
      aPerson({ id, autoHired, hiredAt: new Date(NOW - ms).toISOString() });

    it('says when the first of the people just hired stops being new', () => {
      // Arrange
      const people = [
        hiredAgo('staff-1', 2 * 60_000),
        hiredAgo('staff-2', 7 * 60_000),
        hiredAgo('staff-3', 20 * 60_000),
      ];

      // Act
      const endsAt = personBubbles.newHireEndsAt(people, NOW);

      // Assert
      expect(endsAt).toBe(NOW - 7 * 60_000 + NEW_HIRE_MS);
    });

    it.each([
      ['nobody', []],
      ['only people hired more than ten minutes ago', [hiredAgo('staff-1', NEW_HIRE_MS)]],
      ['only people hired by hand', [hiredAgo('staff-1', 60_000, false)]],
    ])('says nothing for %s', (_, people) => {
      // Act
      const endsAt = personBubbles.newHireEndsAt(people, NOW);

      // Assert
      expect(endsAt).toBeUndefined();
    });
  });
});
