import { aTask } from '../../../../test/builders';
import { TaskNotices } from './TaskNotices';

describe('TaskNotices', () => {
  describe('happy path', () => {
    it('tells how a task found its person, with who took it when the office knows', () => {
      // Arrange
      const notices = new TaskNotices();

      // Act
      const hired = notices.outcome(aTask(), 'hired', 'Rita');
      const queued = notices.outcome(aTask({ staffId: undefined }), 'queued');

      // Assert
      expect({ hired, queued }).toEqual({
        hired: {
          kind: 'taskOutcome',
          taskId: 'task-1',
          title: 'Fix the bug',
          outcome: 'hired',
          agentTypeId: aTask().agentTypeId,
          staffId: 'staff-1',
          name: 'Rita',
        },
        queued: {
          kind: 'taskOutcome',
          taskId: 'task-1',
          title: 'Fix the bug',
          outcome: 'queued',
          agentTypeId: aTask().agentTypeId,
        },
      });
    });
  });
});
