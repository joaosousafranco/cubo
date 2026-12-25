import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { testOffice } from '../../../../test/TestOffice';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
import { ScriptTools } from './ScriptTools';

const INPUT = {
  path: '.cubo/scripts/db-report.mjs',
  name: 'db-report',
  description: 'Counts the orders per day.',
  usage: 'node {path} data.db',
};

async function setup(scripts?: KeptScriptsService) {
  const built = testOffice({ tasks: [aTask(), aTask({ id: 'task-2', staffId: undefined })] });
  await built.journal.load();
  const proposals: { taskId: string; name?: string }[] = [];
  const service =
    scripts ??
    mock<KeptScriptsService>({
      propose: async (taskId: string, _input: typeof INPUT, name?: string) => {
        proposals.push({ taskId, ...(name ? { name } : {}) });
        return Ok(built.scripts.list()[0]!);
      },
    });
  const [propose] = new ScriptTools(
    service,
    built.journal,
    new InMemoryRepository([aStaffMember()]),
  ).tools();
  return { built, propose: propose!, proposals };
}

describe('ScriptTools', () => {
  describe('happy path', () => {
    it('proposes a script from the task, naming its person when it has one', async () => {
      // Arrange
      const { propose, proposals } = await setup();

      // Act
      const replies = [
        await propose.call({ taskId: 'task-1' }, INPUT),
        await propose.call({ taskId: 'task-2' }, INPUT),
      ];

      // Assert
      expect({ replies, proposals }).toEqual({
        replies: [
          { text: 'Proposed. The user keeps, edits or drops it with your work.', isError: false },
          { text: 'Proposed. The user keeps, edits or drops it with your work.', isError: false },
        ],
        proposals: [{ taskId: 'task-1', name: 'Rita' }, { taskId: 'task-2' }],
      });
    });
  });

  describe('saves and uses', () => {
    it('passes what the script saves and the tools it uses to the proposal', async () => {
      // Arrange
      const seen: unknown[] = [];
      const { propose, built } = await setup(
        mock<KeptScriptsService>({
          propose: async (_taskId: string, input: unknown) => {
            seen.push(input);
            return Ok(testOffice().scripts.list()[0]!);
          },
        }),
      );
      const input = { ...INPUT, saves: 'Runs in a second.', uses: ['node', 'jq'] };

      // Act
      await propose.call({ taskId: 'task-1' }, input);

      // Assert
      expect({ seen, tasks: built.journal.get('task-1') !== undefined }).toEqual({
        seen: [input],
        tasks: true,
      });
    });

    it('refuses a saves of more than 200 characters at the schema, naming the limit', async () => {
      // Arrange
      const real = await setup();
      const { propose } = await setup(real.built.scripts);

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { ...INPUT, saves: 'a'.repeat(201) });

      // Assert
      expect(reply).toEqual({
        text: expect.stringMatching(/"path": \[\s*"saves"\s*\][\s\S]*<=200 characters/),
        isError: true,
      });
    });
  });

  describe('uses limits', () => {
    it('refuses more than ten tools at the schema, naming the limit', async () => {
      // Arrange
      const real = await setup();
      const { propose } = await setup(real.built.scripts);
      const uses = Array.from({ length: 11 }, (_, index) => `tool${index}`);

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { ...INPUT, uses });

      // Assert
      expect(reply).toEqual({
        text: expect.stringMatching(/"path": \[\s*"uses"\s*\][\s\S]*<=10 items/),
        isError: true,
      });
    });
  });

  describe('error handling', () => {
    it('refuses for a task that is gone, a path out of the scripts folder, or when the office cannot save it', async () => {
      // Arrange
      const real = await setup();
      const { propose: failing } = await setup(
        mock<KeptScriptsService>({ propose: async () => Fail(new StorageFailure('disk')) }),
      );
      const { propose } = await setup(real.built.scripts);

      // Act
      const replies = [
        await propose.call({ taskId: 'gone' }, INPUT),
        await propose.call({ taskId: 'task-1' }, { ...INPUT, path: '.cubo/scripts/../../.env' }),
        await failing.call({ taskId: 'task-1' }, INPUT),
      ];

      // Assert
      expect(replies.map((reply) => reply.text)).toEqual([
        'This task is gone.',
        'Not proposed: Write the script in .cubo/scripts/ in your folder, and give its path from there.',
        'Not proposed: The office could not save it.',
      ]);
    });
  });
});
