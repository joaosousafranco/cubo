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

  describe('after an approved install', () => {
    it.each([
      ['1.7', undefined, 'jq 1.7 is installed; use it.'],
      [undefined, undefined, 'jq is installed; use it.'],
      ['1.7', true, 'jq 1.7 is installed; use it. It may work only after the computer restarts.'],
    ])('names version %s and a pending restart %s only when known', (version, restart, said) => {
      // Act
      const text = messages.installed('jq', version, restart);

      // Assert
      expect(text.startsWith(`[From the office] ${said} Do not install`)).toBe(true);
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
