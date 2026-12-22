import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Compaction } from '@cubo/contract/kernel/Compaction';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';
import { NEW_HIRE_MS } from './PersonBubble';
import { PersonBubbles } from './PersonBubbles';
import { PersonContexts } from './PersonContexts';
import { TaskTree } from './TaskTree';

const personBubbles = new PersonBubbles(
  new OfficeSelectors(new TaskStates()),
  new TaskTree(new OfficeSelectors(new TaskStates())),
  new PersonContexts(new OfficeSelectors(new TaskStates()), new Compaction()),
);

const NOW = Date.parse('2026-12-12T12:00:00.000Z');

const PLAYBOOK = {
  playbookId: 'bug-fix',
  title: 'Bug fix',
  steps: [
    { title: 'Fix', who: { kind: 'agentType' as const, agentTypeId: 'tester' }, instructions: '' },
  ],
  step: 0,
  sentBack: 0,
  maxSendBacks: 1,
  state: 'running' as const,
  done: [],
  touches: 0,
};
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
            status: 'working',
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
        { tone: 'hand', says: 'needsYou', need: 'approve', title: 'Run npm test' },
      ],
      [
        'has a question',
        [aTask({ status: 'waiting' })],
        { tone: 'hand', says: 'needsYou', need: 'question' },
      ],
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
        { tone: 'hand', says: 'needsYou', need: 'question' },
      ],
      ['failed', [aTask({ status: 'failed' })], { tone: 'failed', says: 'failed' }],
      [
        'needs the user when the turn ended asking something',
        [aTask({ status: 'idle', needsReply: [{ text: 'Which one?', options: [] }] })],
        { tone: 'hand', says: 'needsYou', need: 'question' },
      ],
      [
        'waits for its pull request to merge',
        [aTask({ status: 'idle', following: { since: '2026-12-12T10:00:00.000Z' } })],
        { tone: 'work', says: 'merging' },
      ],
      [
        "shows the director's quiet desk as monitoring",
        [aTask({ status: 'idle', desk: true })],
        { tone: 'work', says: 'monitoring' },
      ],
      [
        "keeps the director's desk mid-turn thinking",
        [aTask({ status: 'working', desk: true })],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'is finishing between its turn and its packet, never needing the user',
        [aTask({ status: 'idle' })],
        { tone: 'work', says: 'finishing' },
      ],
      [
        'needs the user for their playbook step',
        [aTask({ status: 'idle', playbook: { ...PLAYBOOK, state: 'yourStep' } })],
        { tone: 'hand', says: 'needsYou', need: 'step' },
      ],
      [
        'names the playbook step under way while someone else takes it',
        [aTask({ status: 'idle', playbook: PLAYBOOK })],
        { tone: 'work', says: 'step', step: 'Fix' },
      ],
      [
        'thinks while its playbook has no step to name',
        [aTask({ status: 'idle', playbook: { ...PLAYBOOK, step: 3 } })],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'thinks while it waits for a lead the office no longer lists',
        [aTask({ status: 'idle', parentTaskId: 'gone' })],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'thinks while its repeating task has no next round set',
        [
          aTask({
            status: 'idle',
            repeat: { instruction: 'Check', everySeconds: 60, paused: false, runs: 1 },
          }),
        ],
        { tone: 'work', says: 'thinking' },
      ],
      [
        'waits for the colleagues on its sub-tasks',
        [
          aTask({ status: 'idle' }),
          aTask({ id: 'sub', staffId: 'staff-2', parentTaskId: 'task-1', status: 'working' }),
        ],
        { tone: 'work', says: 'with', name: 'Rui', more: 0 },
      ],
      [
        'waits for the colleague who gave out its sub-task',
        [
          aTask({ id: 'lead', staffId: 'staff-2', status: 'working' }),
          aTask({ status: 'idle', parentTaskId: 'lead' }),
        ],
        { tone: 'work', says: 'with', name: 'Rui', more: 0 },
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
        'is ready for review when a round’s work waits for it',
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
        { tone: 'done', says: 'readyForReview' },
      ],
      [
        'is ready for review once its work waits for the user’s review',
        [
          aTask({
            status: 'idle',
            review: { summary: 'Done', since: '2026-12-12T11:00:00.000Z', checks: [] },
          }),
        ],
        { tone: 'done', says: 'readyForReview' },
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
      ['only a starting task', [aTask({ status: 'starting' })]],
      [
        'only a paused automation',
        [
          aTask({
            status: 'idle',
            repeat: { instruction: 'Check', everySeconds: 60, paused: true, runs: 1 },
          }),
        ],
      ],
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
        starting: bubbleWith([aTask({ status: 'starting' })], fresh),
        queued: bubbleWith([aTask({ status: 'queued' })], fresh),
        lead: bubbleWith(
          [
            aTask({ id: 'lead', staffId: 'staff-2', status: 'working' }),
            aTask({ status: 'idle', parentTaskId: 'lead' }),
          ],
          fresh,
        ),
        waiting: bubbleWith([], fresh),
        later: bubbleWith([], older),
      };

      // Assert
      expect(shown).toEqual({
        working: { tone: 'new', says: 'new' },
        starting: { tone: 'new', says: 'new' },
        queued: undefined,
        lead: { tone: 'work', says: 'with', name: 'Rui', more: 0 },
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
