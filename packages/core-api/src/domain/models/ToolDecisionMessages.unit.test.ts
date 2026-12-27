import { ToolDecisionMessages } from './ToolDecisionMessages';

const messages = new ToolDecisionMessages();

describe('ToolDecisionMessages', () => {
  describe('happy path', () => {
    it('tells the agent to check for a skipped tool, which the person may have installed themselves', () => {
      // Act
      const text = messages.skipped('jq');

      // Assert
      expect(text).toBe(
        '[From the office] The user answered "use what’s installed" for jq. It may be on this computer now, so check for it before using it, and if it is not there carry on with what you said you would do instead, or without it. You may propose jq again in a later task.',
      );
    });

    it('tells the agent a declined tool is not to be proposed on this floor again', () => {
      // Act
      const text = messages.declined('jq');

      // Assert
      expect(text).toBe(
        '[From the office] The user declined jq on this floor. Do not propose it again here. Carry on with what you said you would do instead, or without it.',
      );
    });
  });

  describe('what the message holds', () => {
    it('never repeats the agent’s own words, which another task may read', () => {
      // Act
      const text = messages.declined('jq');

      // Assert
      expect(text).not.toMatch(/why|evidence/i);
    });
  });
});
