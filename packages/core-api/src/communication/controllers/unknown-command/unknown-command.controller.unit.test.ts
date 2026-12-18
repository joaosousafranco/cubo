import type { INestApplication } from '@nestjs/common';

import { communicationTestingApp, runCommand } from '../../../../test/CommunicationTesting';
import { UnknownCommandController } from './unknown-command.controller';

describe('UnknownCommandController', () => {
  let app: INestApplication;

  beforeEach(async () => {
    app = await communicationTestingApp({ controllers: [UnknownCommandController] });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#unknown', () => {
    describe('error handling', () => {
      it('answers 200 that there is no such command, inside the envelope', async () => {
        // Act
        const result = await runCommand(app, 'floors.fly', { floorId: 'floor-1' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: {
            name: 'UnknownCommandFailure',
            message: 'There is no command called floors.fly.',
          },
        });
      });
    });
  });
});
