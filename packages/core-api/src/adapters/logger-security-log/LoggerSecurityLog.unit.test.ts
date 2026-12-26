import { CustomLogger } from '@jsfsi-core/ts-nestjs';

import { LoggerSecurityLog } from './LoggerSecurityLog';

describe('LoggerSecurityLog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('#approval', () => {
    it('logs an allowed request with who made it, and nothing else', () => {
      // Arrange
      const log = vi.spyOn(CustomLogger.prototype, 'log').mockImplementation(() => undefined);

      // Act
      new LoggerSecurityLog().approval({
        command: 'rules.add',
        verdict: 'allowed',
        by: 'console-session',
      });

      // Assert
      expect(log.mock.calls).toEqual([['Approval command rules.add: allowed (console-session)']]);
    });

    it('warns about a refused request', () => {
      // Arrange
      const warn = vi.spyOn(CustomLogger.prototype, 'warn').mockImplementation(() => undefined);

      // Act
      new LoggerSecurityLog().approval({
        command: 'rules.add',
        verdict: 'refused',
        by: 'token-only',
      });

      // Assert
      expect(warn.mock.calls).toEqual([['Approval command rules.add: refused (token-only)']]);
    });
  });
});
