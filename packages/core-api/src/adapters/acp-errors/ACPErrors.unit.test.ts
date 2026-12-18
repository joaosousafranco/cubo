import { ACPErrors } from './ACPErrors';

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
  });
});
