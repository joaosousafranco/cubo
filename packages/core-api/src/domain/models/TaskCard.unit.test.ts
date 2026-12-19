import type { PlanItem } from '@cubo/contract/kernel/AgentActivity';
import { aTask } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import type { TaskCard } from './TaskCard';

const models = new TestModels();
const extras = { person: 'Ada', type: 'Software engineer', files: [] };

function item(content: string, status: PlanItem['status']): PlanItem {
  return { content, status, priority: 'medium' };
}

describe('TaskCards', () => {
  describe('of', () => {
    describe('happy path', () => {
      it('cuts the goal to the first line, at most 160 characters', () => {
        // Arrange
        const task = aTask({ prompt: `${'g'.repeat(200)}\nsecond line` });

        // Act
        const card = models.taskCards.of(task, extras);

        // Assert
        expect(card.goal).toBe(`${'g'.repeat(159)}…`);
      });

      it('keeps a short goal as it is', () => {
        // Act
        const card = models.taskCards.of(aTask({ prompt: '  Fix it\nmore' }), extras);

        // Assert
        expect(card.goal).toBe('Fix it');
      });

      it('points the direction at the item in progress, then the next pending one', () => {
        // Arrange
        const task = aTask({
          plan: [
            item('done', 'completed'),
            item('doing', 'in_progress'),
            item('x'.repeat(100), 'pending'),
            item('later', 'pending'),
          ],
        });

        // Act
        const card = models.taskCards.of(task, extras);

        // Assert
        expect(card.direction).toEqual(['doing', `${'x'.repeat(79)}…`]);
      });

      it('has no direction without an open plan item', () => {
        // Act
        const card = models.taskCards.of(aTask({ plan: [item('done', 'completed')] }), extras);

        // Assert
        expect(card.direction).toEqual([]);
      });

      it('keeps every file on the card, and describes at most 20', () => {
        // Arrange
        const files = Array.from({ length: 30 }, (_, i) => `f${i}.ts`);

        // Act
        const card = models.taskCards.of(aTask(), { ...extras, files });

        // Assert
        expect({
          files: card.files,
          described: models.taskCards.describe(card).split('\n').at(-1),
        }).toEqual({ files, described: `Files: ${files.slice(0, 20).join(', ')}` });
      });

      it('roots a top-level task at itself and a sub-task at its parent', () => {
        // Act
        const top = models.taskCards.of(aTask({ id: 'a' }), extras);
        const sub = models.taskCards.of(aTask({ id: 'b', parentTaskId: 'a' }), extras);

        // Assert
        expect({ top: top.rootTaskId, sub: sub.rootTaskId, parent: sub.parentTaskId }).toEqual({
          top: 'a',
          sub: 'a',
          parent: 'a',
        });
      });

      it('leaves the person out when there is none', () => {
        // Act
        const card = models.taskCards.of(aTask(), { type: 'engineer', files: [] });

        // Assert
        expect('person' in card).toBe(false);
      });
    });
  });

  describe('describe', () => {
    describe('happy path', () => {
      it('writes the title, status and who, the goal, the direction and the files', () => {
        // Arrange
        const card: TaskCard = {
          taskId: 't1',
          title: 'Fix login',
          status: 'working',
          rootTaskId: 't1',
          runMode: 'manual',
          person: 'Ada',
          type: 'Software engineer',
          goal: 'Fix the login redirect',
          direction: ['write the test', 'change the guard'],
          files: ['a.ts', 'b.ts'],
        };

        // Act
        const text = models.taskCards.describe(card);

        // Assert
        expect(text).toBe(
          [
            'Fix login [working] (Ada, Software engineer)',
            'Goal: Fix the login redirect',
            'Direction: write the test; change the guard',
            'Files: a.ts, b.ts',
          ].join('\n'),
        );
      });

      it('leaves out the direction and files when there are none, and the person when unknown', () => {
        // Arrange
        const card: TaskCard = {
          taskId: 't1',
          title: 'Fix login',
          status: 'queued',
          rootTaskId: 't1',
          runMode: 'manual',
          type: 'engineer',
          goal: 'Fix it',
          direction: [],
          files: [],
        };

        // Act
        const text = models.taskCards.describe(card);

        // Assert
        expect(text).toBe('Fix login [queued] (engineer)\nGoal: Fix it');
      });
    });
  });
});
