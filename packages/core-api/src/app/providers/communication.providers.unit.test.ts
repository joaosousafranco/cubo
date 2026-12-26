import { PATH_METADATA } from '@nestjs/common/constants';

import { ConsoleController } from '../../communication/controllers/console/console.controller';
import { UnknownCommandController } from '../../communication/controllers/unknown-command/unknown-command.controller';
import { OfficeEventHub } from '../../communication/gateways/events/OfficeEventHub';
import { OfficeEvents } from '../../domain/ports/OfficeEvents';
import { communicationControllers, communicationProviders } from './communication.providers';

describe('communication.providers', () => {
  describe('#communicationProviders', () => {
    describe('happy path', () => {
      it('binds the office’s events to the hub the event stream reads', () => {
        // Assert
        expect(communicationProviders).toContainEqual({
          provide: OfficeEvents,
          useExisting: OfficeEventHub,
        });
      });
    });
  });

  describe('#communicationControllers', () => {
    describe('happy path', () => {
      it('matches every command controller before the unknown-command fallback, and the console last', () => {
        // Arrange
        const commands = communicationControllers.filter(
          (controller) => Reflect.getMetadata(PATH_METADATA, controller) === 'api/commands',
        );

        // Assert
        expect({
          fallback: commands.at(-1),
          commands: commands.length,
          last: communicationControllers.at(-1),
        }).toEqual({ fallback: UnknownCommandController, commands: 31, last: ConsoleController });
      });
    });
  });
});
