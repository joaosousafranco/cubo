import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { ProposalRefusal } from '../../../domain/models/ProposalRefusal';
import { ResolveFailure } from '../../../domain/models/ResolveFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { ToolProposalsService } from '../../../domain/services/tool-proposals-service/ToolProposalsService';
import { ToolProposalTools } from './ToolProposalTools';

const models = new TestModels();

async function setup(service?: ToolProposalsService) {
  const built = testOffice({
    tasks: [aTask(), aTask({ id: 'task-2', staffId: undefined }), aTask({ id: 'task-3' })],
  });
  await built.journal.load();
  const [propose] = new ToolProposalTools(
    service ?? built.toolProposals,
    built.journal,
    new InMemoryRepository([aStaffMember()]),
  ).tools();
  return { built, propose: propose! };
}

describe('ToolProposalTools', () => {
  describe('happy path', () => {
    it('is one tool, tools_propose, whose description stays short', async () => {
      // Act
      const { propose } = await setup();

      // Assert
      expect(propose.name).toBe('tools_propose');
      expect(propose.description.length).toBeLessThanOrEqual(150);
    });

    it('proposes a tool, says nothing is installed and that Homebrew does not pin a version', async () => {
      // Arrange
      const { built, propose } = await setup();

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'To read JSON.' });

      // Assert
      expect(reply).toEqual({
        text: 'Proposed jq: the user decides, and nothing is installed yet. Do not run an install yourself; carry on without it. Homebrew installs the formula’s current version: the command does not pin one.',
        isError: false,
      });
      expect(built.toolProposals.list()).toHaveLength(1);
    });

    it('does not add the Homebrew note for an install that names its version', async () => {
      // Arrange
      const { built, propose } = await setup();
      const [apt] = models.installPlans.build({
        method: 'apt',
        packageId: 'jq',
        version: '1.7.1-3',
      });
      built.installer.answers.set('jq', {
        plan: apt!,
        scope: 'machine',
        elevation: 'you-run-it',
        command: `sudo ${apt!.display}`,
      });

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'To read JSON.' });

      // Assert
      expect(reply.text).toBe(
        'Proposed jq: the user decides, and nothing is installed yet. Do not run an install yourself; carry on without it.',
      );
    });

    it('answers a second task that joins the pending proposal', async () => {
      // Arrange
      const { propose } = await setup();
      await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'x' });

      // Act
      const reply = await propose.call({ taskId: 'task-3' }, { tool: 'jq', why: 'y' });

      // Assert
      expect(reply).toEqual({
        text: 'Joined the pending proposal for jq. It waits for the user.',
        isError: false,
      });
    });

    it('answers a tool the system cannot install with why, and that the user sees the package ids', async () => {
      // Arrange
      const { built, propose } = await setup();
      built.installer.answers.set('jq', new ResolveFailure('manager-missing', 'brew is missing.'));

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'x' });

      // Assert
      expect(reply).toEqual({
        text: 'Proposed jq, but the office cannot install it on this system: brew is missing. The user sees the package ids.',
        isError: false,
      });
    });

    it('answers a second task that joins a tool the system cannot install', async () => {
      // Arrange
      const { built, propose } = await setup();
      built.installer.answers.set('jq', new ResolveFailure('manager-missing', 'brew is missing.'));
      await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'x' });

      // Act
      const reply = await propose.call({ taskId: 'task-3' }, { tool: 'jq', why: 'y' });

      // Assert
      expect(reply).toEqual({
        text: 'Joined the proposal for jq, which the office cannot install on this system. The user sees the package ids.',
        isError: false,
      });
    });

    it('names the task’s person when it has one', async () => {
      // Arrange
      const calls: (string | undefined)[] = [];
      const service = mock<ToolProposalsService>({
        propose: async (_task: string, _input: unknown, name?: string) => {
          calls.push(name);
          return Fail(new ProposalRefusal('limit', 'No.'));
        },
      });
      const { propose } = await setup(service);

      // Act
      await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'x' });
      await propose.call({ taskId: 'task-2' }, { tool: 'jq', why: 'x' });

      // Assert
      expect(calls).toEqual(['Rita', undefined]);
    });
  });

  describe('what it refuses', () => {
    it('answers a refusal with its reason, and the names near it', async () => {
      // Arrange
      const { built, propose } = await setup();
      built.installer.answers.set(
        'jqq',
        new ResolveFailure('not-found', 'No such package.', ['jq-x']),
      );

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { tool: 'jqq', why: 'x' });

      // Assert
      expect(reply).toEqual({
        text: 'Not proposed: No such package. Near names: jq-x.',
        isError: true,
      });
    });

    it('refuses jq with the Windows id evil.jq (AC-S2)', async () => {
      // Arrange
      const { built, propose } = await setup();

      // Act
      const reply = await propose.call(
        { taskId: 'task-1' },
        { tool: 'jq', why: 'x', packages: { winget: 'evil.jq' } },
      );

      // Assert
      expect(reply).toMatchObject({
        isError: true,
        text: expect.stringContaining('own winget package id'),
      });
      expect(built.toolProposals.list()).toEqual([]);
    });

    it('says the office could not save it when it could not', async () => {
      // Arrange
      const service = mock<ToolProposalsService>({
        propose: async () => Fail(new StorageFailure('disk')),
      });
      const { propose } = await setup(service);

      // Act
      const reply = await propose.call({ taskId: 'task-1' }, { tool: 'jq', why: 'x' });

      // Assert
      expect(reply).toEqual({ text: 'Not proposed: the office could not save it.', isError: true });
    });

    it('refuses a task that is gone', async () => {
      // Arrange
      const { propose } = await setup();

      // Act
      const reply = await propose.call({ taskId: 'nobody' }, { tool: 'jq', why: 'x' });

      // Assert
      expect(reply).toEqual({ text: 'This task is gone.', isError: true });
    });

    it.each([
      ['a tool that is a number', { tool: 5, why: 'x' }],
      ['a tool that is a list', { tool: ['jq'], why: 'x' }],
      ['a why that is an object', { tool: 'jq', why: {} }],
      ['a package that is a number', { tool: 'foo', why: 'x', packages: { brew: 5 } }],
      ['a package that is a list', { tool: 'foo', why: 'x', packages: { brew: ['a'] } }],
      ['a package for a manager there is not', { tool: 'foo', why: 'x', packages: { npm: 'a' } }],
      ['a command', { tool: 'jq', why: 'x', command: 'brew install jq' }],
      ['a why of 301 characters', { tool: 'jq', why: 'a'.repeat(301) }],
      ['an instead of 201 characters', { tool: 'jq', why: 'x', instead: 'a'.repeat(201) }],
      ['an evidence of 501 characters', { tool: 'jq', why: 'x', evidence: 'a'.repeat(501) }],
    ])('rejects %s before the service is asked', async (_name, input) => {
      // Arrange
      const propose = vi.fn();
      const { propose: tool } = await setup(mock<ToolProposalsService>({ propose }));

      // Act
      const reply = await tool.call({ taskId: 'task-1' }, input);

      // Assert
      expect(reply).toMatchObject({
        isError: true,
        text: expect.stringContaining('Invalid input'),
      });
      expect(propose).not.toHaveBeenCalled();
    });

    it('takes the longest text each field allows', async () => {
      // Arrange
      const propose = vi.fn(async () => Fail(new ProposalRefusal('limit', 'No.')));
      const { propose: tool } = await setup(mock<ToolProposalsService>({ propose }));

      // Act
      const reply = await tool.call(
        { taskId: 'task-1' },
        {
          tool: 'jq',
          why: 'a'.repeat(300),
          instead: 'b'.repeat(200),
          evidence: 'c'.repeat(500),
          packages: { winget: 'Some.Package' },
        },
      );

      // Assert
      expect(reply.text).toBe('Not proposed: No.');
      expect(propose).toHaveBeenCalledTimes(1);
    });
  });
});
