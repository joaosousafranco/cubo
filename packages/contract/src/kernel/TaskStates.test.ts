import type { TaskView } from '../contract/OfficeSnapshot';
import { TaskStates } from './TaskStates';

const task = (overrides: Partial<TaskView> = {}): TaskView => ({
  id: 't1',
  floorId: 'f1',
  agentTypeId: 'engineer',
  harnessId: 'h1',
  title: 'Fix the cart',
  prompt: 'Fix the cart',
  runMode: 'manual',
  status: 'idle',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  turns: 1,
  queuedMessages: [],
  plan: [],
  ...overrides,
});

const review = { since: '2026-12-01T10:00:00.000Z', summary: 'Done', checks: [] };

const permission = (question?: true) => ({
  id: 'p1',
  title: 'npm test',
  options: [],
  requestedAt: '2026-12-01T10:00:00.000Z',
  ...(question ? { question } : {}),
});

const playbook = (state: 'running' | 'yourStep' | 'blocked' | 'done') => ({
  playbookId: 'ship',
  title: 'Ship',
  steps: [],
  step: 0,
  sentBack: 0,
  maxSendBacks: 2,
  state,
  done: [],
  touches: 0,
});

describe('TaskStates', () => {
  const states = new TaskStates();
  const none = { tasks: [] };

  describe('displayStateOf', () => {
    it('names each server status that maps on its own', () => {
      // Arrange
      const statuses = ['queued', 'starting', 'working', 'failed', 'stopped'] as const;

      // Act
      const shown = statuses.map((status) => states.displayStateOf(task({ status }), none));

      // Assert
      expect(shown).toEqual([
        { state: 'queued' },
        { state: 'queued', starting: true },
        { state: 'working' },
        { state: 'failed' },
        { state: 'stopped' },
      ]);
    });

    it('says what a waiting task needs: a permission to approve, else a question', () => {
      // Arrange
      const asks = [
        task({ status: 'waiting', pendingPermission: permission() }),
        task({ status: 'waiting', pendingPermission: permission(true) }),
        task({ status: 'waiting' }),
      ];

      // Act
      const shown = asks.map((one) => states.displayStateOf(one, none));

      // Assert
      expect(shown).toEqual([
        { state: 'needsYou', need: 'approve', title: 'npm test' },
        { state: 'needsYou', need: 'question' },
        { state: 'needsYou', need: 'question' },
      ]);
    });

    it('says how much of a cut title was left off the card', () => {
      // Arrange
      const asks = task({
        status: 'waiting',
        pendingPermission: { ...permission(), titleCut: 40 },
      });

      // Act
      const shown = states.displayStateOf(asks, none);

      // Assert
      expect(shown).toEqual({
        state: 'needsYou',
        need: 'approve',
        title: 'npm test',
        titleCut: 40,
      });
    });

    it('reads an idle task by what it holds: a followed pull request, then its questions, then its packet', () => {
      // Arrange
      const open = task({ id: 'lead' });
      const sub = task({ id: 'sub', parentTaskId: 'lead' });
      const snapshot = {
        tasks: [open, sub, task({ id: 'done', parentTaskId: 'x', status: 'closed' })],
      };
      const idle = [
        task({ review }),
        task({ review, following: { since: review.since } }),
        task({ review, needsReply: [{ text: 'Which?', options: [] }] }),
        task({ needsReply: [{ text: 'Which?', options: [] }] }),
        task({ playbook: playbook('yourStep') }),
        task({ playbook: playbook('blocked') }),
        open,
        sub,
        task({ repeat: { instruction: 'Look', everySeconds: 60, paused: false, runs: 1 } }),
        task({ repeat: { instruction: 'Look', everySeconds: 60, paused: true, runs: 1 } }),
        task({ playbook: playbook('running') }),
        task({ playbook: playbook('done'), needsReply: [] }),
      ];

      // Act
      const shown = idle.map((one) => states.displayStateOf(one, snapshot));

      // Assert
      expect(shown).toEqual([
        { state: 'readyForReview' },
        { state: 'working', on: 'merge' },
        { state: 'needsYou', need: 'question' },
        { state: 'needsYou', need: 'question' },
        { state: 'needsYou', need: 'step' },
        { state: 'needsYou', need: 'step' },
        { state: 'working', on: 'colleagues' },
        { state: 'working', on: 'lead' },
        { state: 'working', on: 'nextRound' },
        { state: 'stopped' },
        { state: 'working', on: 'playbook' },
        { state: 'working', on: 'finishing' },
      ]);
    });

    it('reads who still works for a task from each snapshot, never from an earlier one', () => {
      // Arrange
      const lead = task({ id: 'lead' });
      const working = {
        tasks: [lead, task({ id: 'sub', parentTaskId: 'lead', status: 'working' })],
      };
      const reported = {
        tasks: [lead, task({ id: 'sub', parentTaskId: 'lead', status: 'closed' })],
      };

      // Act
      const shown = [
        states.displayStateOf(lead, working),
        states.displayStateOf(lead, working),
        states.displayStateOf(lead, reported),
      ];

      // Assert
      expect(shown).toEqual([
        { state: 'working', on: 'colleagues' },
        { state: 'working', on: 'colleagues' },
        { state: 'working', on: 'finishing' },
      ]);
    });

    it('never names an idle task with nothing pending Needs you: between its turn and its packet it is finishing', () => {
      // Arrange
      const finished = task({ status: 'idle', needsReply: [] });

      // Act
      const shown = states.displayStateOf(finished, none);

      // Assert
      expect(shown).toEqual({ state: 'working', on: 'finishing' });
    });

    it('names a rewound or interrupted task Needs you: it waits for the user to send it a message, never finishing', () => {
      // Arrange
      const lead = task({ id: 'lead', recap: 'The conversation up to there' });
      const snapshot = {
        tasks: [
          lead,
          task({ id: 'part', parentTaskId: 'elsewhere', recap: 'The conversation up to there' }),
          task({ id: 'busy', recap: 'The conversation up to there' }),
          task({ id: 'interrupted', turnInterrupted: true }),
          task({ id: 'sub', parentTaskId: 'busy', status: 'working' }),
        ],
      };

      // Act
      const shown = snapshot.tasks.slice(0, 4).map((one) => states.displayStateOf(one, snapshot));

      // Assert
      expect(shown).toEqual([
        { state: 'needsYou', need: 'message' },
        { state: 'needsYou', need: 'message' },
        { state: 'working', on: 'colleagues' },
        { state: 'needsYou', need: 'message' },
      ]);
    });

    it("names the director's desk Needs you only while it asks the user something, else watching over the floor", () => {
      // Arrange
      const desks = [
        task({ desk: true, status: 'waiting', pendingPermission: permission() }),
        task({ desk: true, status: 'waiting', pendingPermission: permission(true) }),
        task({ desk: true, needsReply: [{ text: 'Which floor?', options: [] }] }),
        task({ desk: true, needsReply: [] }),
        task({ desk: true }),
        task({ desk: true, status: 'working' }),
      ];

      // Act
      const shown = desks.map((one) => states.displayStateOf(one, none));

      // Assert
      expect(shown).toEqual([
        { state: 'needsYou', need: 'approve', title: 'npm test' },
        { state: 'needsYou', need: 'question' },
        { state: 'needsYou', need: 'question' },
        { state: 'working', on: 'watching' },
        { state: 'working', on: 'watching' },
        { state: 'working' },
      ]);
    });

    it('gives closed work the ending its outcome records, and none when it records none', () => {
      // Arrange
      const closed = [
        task({ status: 'closed', outcome: 'delivered' }),
        task({ status: 'closed', outcome: 'kept' }),
        task({ status: 'closed', outcome: 'dropped' }),
        task({ status: 'closed', parentTaskId: 'lead' }),
        task({ status: 'closed' }),
      ];

      // Act
      const shown = closed.map((one) => states.displayStateOf(one, none));

      // Assert
      expect(shown).toEqual([
        { state: 'closed', ending: 'delivered' },
        { state: 'closed', ending: 'kept' },
        { state: 'closed', ending: 'dropped' },
        { state: 'closed' },
        { state: 'closed' },
      ]);
    });
  });

  describe('labelOf', () => {
    it('names an open state by itself, closed work by its ending, and closed work without one as closed', () => {
      // Arrange
      const shown = [
        { state: 'working' },
        { state: 'closed', ending: 'kept' },
        { state: 'closed' },
      ] as const;

      // Act
      const labels = shown.map((one) => states.labelOf(one));

      // Assert
      expect(labels).toEqual(['working', 'kept', 'closed']);
    });
  });
});
