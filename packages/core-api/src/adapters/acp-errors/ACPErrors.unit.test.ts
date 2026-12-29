import { ACPErrors } from './ACPErrors';

const REFUSAL = 'You cannot use --strict-mcp-config when an enterprise MCP config is present';
const EXITED = 'Claude Code process exited with code 1. stderr: ';

class QuickErrors extends ACPErrors {
  protected override readonly graceMs = 1;
}

describe('ACPErrors', () => {
  const errors = new ACPErrors();

  describe('happy path', () => {
    it('recognises the authentication-required error', () => {
      // Arrange
      const cases = [
        { code: -32000, message: 'Authentication required' },
        { code: -32603 },
        new Error('ENOENT'),
      ];

      // Act
      const actual = cases.map((error) => errors.isAuthRequired(error));

      // Assert
      expect(actual).toEqual([true, false, false]);
    });

    it('reads a message from anything thrown', () => {
      // Arrange
      const cases = [new Error('boom'), 'plain', { message: 42 }];

      // Act
      const actual = cases.map((error) => errors.messageOf(error));

      // Assert
      expect(actual).toEqual(['boom', 'plain', '[object Object]']);
    });

    it('keeps protocol errors as they are', async () => {
      // Arrange
      const error = { code: -32603, message: 'Internal error' };

      // Act
      const explained = await errors.explainFailure(error, new Promise(() => undefined));

      // Assert
      expect(explained).toBe(error);
    });

    it('explains a lost connection by how the agent process ended', async () => {
      // Arrange
      const exited = Promise.resolve({ code: 9, stderr: 'oops' });

      // Act
      const explained = await errors.explainFailure(new Error('ACP connection closed'), exited);

      // Assert
      expect(explained).toEqual(new Error('The agent stopped (exit code 9).\noops'));
    });

    it('keeps the error when the agent process is still running', async () => {
      // Arrange
      const error = new Error('ACP connection closed');

      // Act
      const explained = await new QuickErrors().explainFailure(error, new Promise(() => undefined));

      // Assert
      expect(explained).toBe(error);
    });

    it('describes an exit by its error, or its code, with the end of its error output', () => {
      // Arrange
      const exits = [
        { code: 3, stderr: 'boom' },
        { code: null, error: 'spawn gemini ENOENT', stderr: '' },
      ];

      // Act
      const actual = exits.map((exit) => errors.describeExit(exit));

      // Assert
      expect(actual).toEqual(['The agent stopped (exit code 3).\nboom', 'spawn gemini ENOENT']);
    });

    it.each([
      ['alone on its error output', `${EXITED}Error: ${REFUSAL}`],
      ['after warnings, without the prefix', `${EXITED}a warning\n${REFUSAL}`],
    ])('recognises the managed settings refusal %s', (_case, details) => {
      // Arrange
      const error = { code: -32603, message: 'Internal error', data: { details } };

      // Act
      const actual = errors.isToollessRefusal(error);

      // Assert
      expect(actual).toBe(true);
    });

    it('recognises the refusal with terminal colour codes around it', () => {
      // Arrange
      const details = `${EXITED}\u001b[0m\u001b[31m\u001b[31m${REFUSAL}\u001b[39m\u001b[0m`;

      // Act
      const actual = errors.isToollessRefusal({ data: { details } });

      // Assert
      expect(actual).toBe(true);
    });
  });

  describe('a refusal text that is not Claude Code refusing', () => {
    it.each([
      [
        'a settings key named so',
        { message: `skipped settings.json (${REFUSAL}: Expected array)`, data: {} },
      ],
      [
        'a folder named so',
        { message: `skipped /work/${REFUSAL}/.claude/settings.json`, data: {} },
      ],
      ['the message being exactly the exit', { message: `${EXITED}Error: ${REFUSAL}` }],
      ['a path in another error’s details', { data: { details: `ENOENT, open '/w/${REFUSAL}'` } }],
      ['a path ending a line of another error', { data: { details: `ENOENT '/w/\n${REFUSAL}` } }],
      ['more error output after it', { data: { details: `${EXITED}${REFUSAL}\nsomething else` } }],
      ['text before it on its line', { data: { details: `${EXITED}hook said ${REFUSAL}` } }],
      [
        'another exit code',
        { data: { details: `Claude Code process exited with code 2. stderr: ${REFUSAL}` } },
      ],
      [
        'only part of the sentence',
        { data: { details: `${EXITED}when an enterprise MCP config is present` } },
      ],
      [
        'coloured output with more after it',
        { data: { details: `${EXITED}\u001b[31m${REFUSAL}\u001b[39m\nsomething else` } },
      ],
      ['details that are no text', { data: { details: [REFUSAL] } }],
      ['nothing', undefined],
    ])('is not taken from %s', (_case, error) => {
      // Arrange
      const failure = error;

      // Act
      const actual = errors.isToollessRefusal(failure);

      // Assert
      expect(actual).toBe(false);
    });
  });
});
