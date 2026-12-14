import { explainFailure, isAuthRequired, messageOf } from './ACPErrors';

describe('ACPErrors', () => {
  it('recognises the authentication-required error', () => {
    expect(isAuthRequired({ code: -32000, message: 'Authentication required' })).toBe(true);
    expect(isAuthRequired({ code: -32603 })).toBe(false);
    expect(isAuthRequired(new Error('ENOENT'))).toBe(false);
  });

  it('reads a message from anything thrown', () => {
    expect(messageOf(new Error('boom'))).toBe('boom');
    expect(messageOf('plain')).toBe('plain');
    expect(messageOf({ message: 42 })).toBe('[object Object]');
  });

  it('keeps protocol errors as they are', async () => {
    const error = { code: -32603, message: 'Internal error' };

    expect(await explainFailure(error, new Promise(() => undefined))).toBe(error);
  });

  it('explains a lost connection by how the agent process ended', async () => {
    const explained = await explainFailure(
      new Error('ACP connection closed'),
      Promise.resolve({ code: 9, stderr: 'oops' }),
    );

    expect(explained).toEqual(new Error('The agent stopped (exit code 9).\noops'));
  });

  it('keeps the error when the agent process is still running', async () => {
    const error = new Error('ACP connection closed');

    expect(await explainFailure(error, new Promise(() => undefined), 1)).toBe(error);
  });
});
