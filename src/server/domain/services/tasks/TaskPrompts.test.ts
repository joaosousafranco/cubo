import { aTask } from '../../../test/builders';
import { AgentTypeNotFoundFailure } from '../../models/agent-type/failures/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/harness/failures/HarnessNotFoundFailure';
import { startPlaybook, stepBrief } from '../../models/playbook/Playbook';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import { CARRY_ON_LEAD } from '../../models/teamwork/Teamwork';
import { briefOf, CONTINUE_PROMPT, describeContextFailure, noticeForStopReason, promptFor } from './TaskPrompts';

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
      expect(promptFor(task, intent, kept)).toBe(prompt);
    });

    it('adds the brief of the step under way when the task follows a playbook, and only then', () => {
      // Arrange
      const playbook = startPlaybook({
        id: 'quick',
        title: 'Quick',
        sendBack: 1,
        steps: [{ title: 'Do', who: { kind: 'agentType', agentTypeId: 'software-engineer' }, instructions: 'Do it.' }],
      });

      // Act
      const briefs = [
        briefOf({ prompt: 'Fix it', playbook }),
        briefOf({ prompt: 'Fix it', playbook: { ...playbook, state: 'yourStep' } }),
      ];

      // Assert
      expect(briefs).toEqual([`Fix it\n\n${stepBrief(playbook)}`, 'Fix it']);
      expect(
        promptFor(aTask({ prompt: 'Fix it', playbook }), { kind: 'message', text: stepBrief(playbook) }, false),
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
      expect(noticeForStopReason(reason)).toBe(notice);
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
      expect(describeContextFailure(failure)).toBe(text);
    });
  });
});
