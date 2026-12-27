import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN } from '../../../app/office-configuration.service';
import { RemoteEventSenders } from './RemoteEventSenders';

const senders = (CUBO_HOST: string, CUBO_REMOTE_EVENTS: boolean) =>
  new RemoteEventSenders(
    new ConfigService({ [OFFICE_CONFIG_TOKEN]: { CUBO_HOST, CUBO_REMOTE_EVENTS } }),
  );

describe('RemoteEventSenders', () => {
  describe('happy path', () => {
    it.each([['0.0.0.0'], ['192.168.1.20'], ['::']])(
      'lets other computers in when the office listens on %s and the switch is on',
      (host) => {
        // Arrange & Act
        const { allowed } = senders(host, true);

        // Assert
        expect(allowed).toBe(true);
      },
    );
  });

  describe('error handling', () => {
    it.each([['0.0.0.0'], ['127.0.0.1']])('keeps them out with the switch off on %s', (host) => {
      // Arrange & Act
      const { allowed } = senders(host, false);

      // Assert
      expect(allowed).toBe(false);
    });

    it.each([['127.0.0.1'], ['localhost'], ['::1']])(
      'keeps them out when the office listens only on this computer (%s), whatever the switch says',
      (host) => {
        // Arrange & Act
        const { allowed } = senders(host, true);

        // Assert
        expect(allowed).toBe(false);
      },
    );
  });
});
