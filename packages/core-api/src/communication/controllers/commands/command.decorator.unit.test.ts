import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import type { INestApplication } from '@nestjs/common';

import { communicationTestingApp, runCommand } from '../../../../test/CommunicationTesting';
import { Command, CommandInput, CommandsController } from './command.decorator';

@CommandsController()
class EchoController {
  @Command('floors.rename')
  rename(@CommandInput('floors.rename') input: ParsedCommand<'floors.rename'>): CommandResult {
    return { ok: true, value: input };
  }

  @Command('notices.markAllRead')
  markAllRead(
    @CommandInput('notices.markAllRead') input: ParsedCommand<'notices.markAllRead'>,
  ): CommandResult {
    return { ok: true, value: input };
  }
}

describe('command.decorator', () => {
  let app: INestApplication;

  beforeEach(async () => {
    app = await communicationTestingApp({ controllers: [EchoController] });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#CommandInput', () => {
    describe('happy path', () => {
      it('hands the handler the input its schema parsed, answered 200', async () => {
        // Act
        const result = await runCommand(app, 'floors.rename', {
          floorId: 'floor-1',
          name: 'Orders',
          extra: true,
        });

        // Assert
        expect(result).toEqual({ ok: true, value: { floorId: 'floor-1', name: 'Orders' } });
      });

      it('reads a command sent without a body as an empty input', async () => {
        // Act
        const result = await runCommand(app, 'notices.markAllRead');

        // Assert
        expect(result).toEqual({ ok: true, value: {} });
      });
    });

    describe('error handling', () => {
      it('answers 200 with every issue of an input that does not match, field by field', async () => {
        // Act
        const result = await runCommand(app, 'floors.rename', { floorId: 7 });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: {
            name: 'InvalidCommandFailure',
            message:
              'floorId: Invalid input: expected string, received number; name: Invalid input: expected string, received undefined',
          },
        });
      });

      it('names the input itself when the whole body is wrong', async () => {
        // Act
        const result = await runCommand(app, 'floors.rename', ['not', 'an', 'object']);

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: {
            name: 'InvalidCommandFailure',
            message: 'input: Invalid input: expected object, received array',
          },
        });
      });
    });
  });
});
