import { startedTaskId } from './Started';

describe('startedTaskId', () => {
  it('reads the task a command started, and nothing from an answer that names none', () => {
    // Act
    const read = [startedTaskId({ taskId: 'task-1' }), startedTaskId(null), startedTaskId({ taskId: '' })];

    // Assert
    expect(read).toEqual(['task-1', undefined, undefined]);
  });
});
