import { aTask } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { TEST_NOW } from '../../../test/TestSystem';
import { QUIET_MS } from './LeadWatch';

const models = new TestModels();

const ago = (ms: number) => new Date(Date.parse(TEST_NOW) - ms).toISOString();
const watch = { floorId: 'floor-1', directorId: 'staff-9', now: TEST_NOW };

describe('LeadWatch', () => {
  it('flags a failed lead, an interrupted one, a quiet one and one whose part failed', () => {
    // Arrange
    const tasks = [
      aTask({ id: 'failed', status: 'failed', updatedAt: ago(1000) }),
      aTask({
        id: 'interrupted',
        status: 'stopped',
        interruptedAt: ago(2000),
        updatedAt: ago(3000),
      }),
      aTask({ id: 'quiet', status: 'working', updatedAt: ago(QUIET_MS) }),
      aTask({ id: 'waiting-on-part', status: 'idle' }),
      aTask({
        id: 'part',
        parentTaskId: 'waiting-on-part',
        status: 'failed',
        updatedAt: ago(4000),
      }),
    ];

    // Act
    const blocked = models.leadWatch.blockedLeads(tasks, watch);

    // Assert
    expect(blocked).toEqual([
      { taskId: 'failed', reason: 'failed', since: ago(1000) },
      { taskId: 'interrupted', reason: 'interrupted', since: ago(2000) },
      { taskId: 'quiet', reason: 'quiet', since: ago(QUIET_MS) },
      { taskId: 'waiting-on-part', reason: 'partFailed', since: ago(4000) },
    ]);
  });

  it('leaves out sub-tasks, the director’s own tasks, other floors, questions, permissions, recent work and stops', () => {
    // Arrange
    const tasks = [
      aTask({ id: 'lead', status: 'idle' }),
      aTask({ id: 'part', parentTaskId: 'lead', status: 'stopped', interruptedAt: ago(1000) }),
      aTask({ id: 'closed-part', parentTaskId: 'lead', status: 'closed' }),
      aTask({ id: 'director', staffId: 'staff-9', status: 'failed' }),
      aTask({ id: 'elsewhere', floorId: 'floor-2', status: 'failed' }),
      aTask({ id: 'asks', status: 'idle', needsReply: [{ text: 'Which one?', options: [] }] }),
      aTask({ id: 'permission', status: 'waiting', updatedAt: ago(QUIET_MS * 2) }),
      aTask({ id: 'recent', status: 'working', updatedAt: ago(QUIET_MS - 1) }),
      aTask({ id: 'stopped', status: 'stopped' }),
      aTask({ id: 'closed', status: 'closed' }),
    ];

    // Act
    const blocked = models.leadWatch.blockedLeads(tasks, watch);

    // Assert
    expect(blocked).toEqual([]);
  });
});
