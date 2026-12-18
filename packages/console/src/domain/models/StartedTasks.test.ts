import { StartedTasks } from './StartedTasks';

describe('StartedTasks', () => {
  const startedTasks = new StartedTasks();

  describe('startedTaskId', () => {
    it('reads the task a command started, and nothing from an answer that names none', () => {
      // Act
      const read = [
        startedTasks.startedTaskId({ taskId: 'task-1' }),
        startedTasks.startedTaskId(null),
        startedTasks.startedTaskId({ taskId: '' }),
      ];

      // Assert
      expect(read).toEqual(['task-1', undefined, undefined]);
    });
  });
});
