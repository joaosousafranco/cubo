import { aTask } from '../../../test/fixtures';
import { TaskRoom } from './TaskRoom';

const taskRoom = new TaskRoom();

describe('TaskRoom', () => {
  it('lists who works on a task now: its open sub-tasks', () => {
    // Arrange
    const lead = aTask();
    const tasks = [
      lead,
      aTask({ id: 'sub-1', parentTaskId: 'task-1', status: 'working' }),
      aTask({ id: 'sub-2', parentTaskId: 'task-1', status: 'closed' }),
      aTask({ id: 'other', parentTaskId: 'task-9', status: 'working' }),
    ];

    // Act
    const now = taskRoom.onItNow({ tasks }, lead).map((task) => task.id);

    // Assert
    expect(now).toEqual(['sub-1']);
  });
});
