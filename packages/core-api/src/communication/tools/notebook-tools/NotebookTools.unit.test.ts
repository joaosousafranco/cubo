import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { testOffice } from '../../../../test/TestOffice';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { NotebookService } from '../../../domain/services/notebook-service/NotebookService';
import { NotebookTools } from './NotebookTools';

async function setup() {
  const built = testOffice({ tasks: [aTask(), aTask({ id: 'task-2', staffId: undefined })] });
  await built.journal.load();
  const [propose] = new NotebookTools(
    built.notebook,
    built.journal,
    new InMemoryRepository([aStaffMember()]),
  ).tools();
  return { built, propose: propose! };
}

describe('NotebookTools', () => {
  it('proposes an entry from the task, naming its person when it has one', async () => {
    // Arrange
    const { built, propose } = await setup();

    // Act
    const replies = [
      await propose.call(
        { taskId: 'task-1' },
        { kind: 'gotcha', text: 'The clock is fixed in tests.', paths: ['src/clock.ts'] },
      ),
      await propose.call({ taskId: 'task-2' }, { kind: 'link', text: 'Docs live in docs/.' }),
    ];

    // Assert
    expect({ replies, sources: built.notebook.list().map((entry) => entry.source) }).toEqual({
      replies: [
        { text: 'Proposed. The user keeps, edits or drops it with your work.', isError: false },
        { text: 'Proposed. The user keeps, edits or drops it with your work.', isError: false },
      ],
      sources: [
        { kind: 'task', taskId: 'task-1', title: 'Fix the bug', name: 'Rita' },
        { kind: 'task', taskId: 'task-2', title: 'Fix the bug' },
      ],
    });
  });

  it('refuses for a task that is gone, an entry that does not read, or when the office cannot save it', async () => {
    // Arrange
    const { built, propose } = await setup();
    const failing = new NotebookTools(
      mock<NotebookService>({ propose: async () => Fail(new StorageFailure('disk')) }),
      built.journal,
      new InMemoryRepository([aStaffMember()]),
    ).tools()[0]!;

    // Act
    const replies = [
      await propose.call({ taskId: 'gone' }, { kind: 'gotcha', text: 'x' }),
      await propose.call({ taskId: 'task-1' }, { kind: 'gotcha', text: ' ' }),
      await failing.call({ taskId: 'task-1' }, { kind: 'gotcha', text: 'x' }),
    ];

    // Assert
    expect(replies.map((reply) => reply.text)).toEqual([
      'This task is gone.',
      'Not proposed: Say what the floor learned.',
      'Not proposed: The office could not save it.',
    ]);
  });
});
