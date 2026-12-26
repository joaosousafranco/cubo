import { CustomLogger } from '@jsfsi-core/ts-nestjs';

import { ConsolePairingLog } from './ConsolePairingLog';

describe('ConsolePairingLog', () => {
  describe('#codeReused', () => {
    describe('happy path', () => {
      it('warns that the link was opened twice, without any code or key', () => {
        // Arrange
        const warn = vi.spyOn(CustomLogger.prototype, 'warn').mockImplementation(() => undefined);

        // Act
        new ConsolePairingLog().codeReused();

        // Assert
        expect(warn.mock.calls).toEqual([
          [
            'A console link was opened a second time: the console it paired no longer has access. Open a new link.',
          ],
        ]);
      });
    });
  });
});
