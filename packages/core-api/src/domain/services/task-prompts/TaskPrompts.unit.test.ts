import { aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { CARRY_ON_LEAD } from '../../models/Teamwork';
import { CONTINUE_PROMPT, TaskPrompts } from './TaskPrompts';

const models = new TestModels();

const prompts = new TaskPrompts(models.playbookRules);

describe('TaskPrompts', () => {
  describe('promptFor', () => {
    const task = aTask({ prompt: 'Fix it' });

    it.each([
      [{ kind: 'first' } as const, true, 'Fix it'],
      [{ kind: 'continue' } as const, true, CONTINUE_PROMPT],
      [{ kind: 'continue' } as const, false, 'Fix it'],
      [{ kind: 'continue', colleagues: true } as const, true, CARRY_ON_LEAD],
      [{ kind: 'message', text: 'more' } as const, true, 'more'],
      [{ kind: 'message', text: 'more' } as const, false, 'Fix it\n\nmore'],
    ])('builds the prompt for %o when context kept is %s', (intent, kept, prompt) => {
      expect(prompts.promptFor(task, intent, kept)).toBe(prompt);
    });

    it('adds the brief of the step under way when the task follows a playbook, and only then', () => {
      // Arrange
      const playbook = models.playbookRules.startPlaybook({
        id: 'quick',
        title: 'Quick',
        sendBack: 1,
        steps: [
          {
            title: 'Do',
            who: { kind: 'agentType', agentTypeId: 'software-engineer' },
            instructions: 'Do it.',
          },
        ],
      });

      // Act
      const briefs = [
        prompts.briefOf({ prompt: 'Fix it', playbook }),
        prompts.briefOf({ prompt: 'Fix it', playbook: { ...playbook, state: 'yourStep' } }),
      ];

      // Assert
      expect(briefs).toEqual([`Fix it\n\n${models.playbookRules.stepBrief(playbook)}`, 'Fix it']);
      expect(
        prompts.promptFor(
          aTask({ prompt: 'Fix it', playbook }),
          { kind: 'message', text: models.playbookRules.stepBrief(playbook) },
          false,
        ),
      ).toBe(briefs[0]);
    });
  });

  describe('noticeForStopReason', () => {
    it.each([
      ['max_tokens', 'office:stop-max-tokens'],
      ['max_turn_requests', 'office:stop-max-turn-requests'],
      ['refusal', 'office:stop-refusal'],
      ['end_turn', undefined],
      ['cancelled', undefined],
    ] as const)('maps %s to %s', (reason, notice) => {
      expect(prompts.noticeForStopReason(reason)).toBe(notice);
    });
  });

  describe('describeContextFailure', () => {
    it.each([
      [new FloorNotFoundFailure('f'), 'The floor of this task was removed.'],
      [new StaffNotFoundFailure('s'), 'The person this task was given to has left the office.'],
      [new AgentTypeNotFoundFailure('a'), 'The agent type of this person no longer exists.'],
      [new HarnessNotFoundFailure('h'), 'The harness this task runs on was removed.'],
      [new StorageFailure('disk'), 'The office could not read its records.'],
    ])('describes %o', (failure, text) => {
      expect(prompts.describeContextFailure(failure)).toBe(text);
    });
  });
});
