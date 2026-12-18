import { Fail, Failure, Ok } from '@jsfsi-core/ts-crossplatform';

import { HarnessUnavailableFailure } from '../../../domain/models/HarnessUnavailableFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { commandResult, failureView, settled } from './commands.mappers';

class PlainFailure extends Failure {}

describe('commands.mappers', () => {
  describe('#failureView', () => {
    describe('happy path', () => {
      it('keeps the name and fields of a failure', () => {
        // Arrange
        const failure = new HarnessUnavailableFailure('h-1', 'command not found');

        // Act
        const view = failureView(failure);

        // Assert
        expect(view).toEqual({
          name: 'HarnessUnavailableFailure',
          harnessId: 'h-1',
          message: 'command not found',
        });
      });

      it('turns a wrapped error into a message', () => {
        // Act
        const view = failureView(new StorageFailure(new Error('disk full')));

        // Assert
        expect(view).toEqual({ name: 'StorageFailure', message: 'disk full' });
      });

      it('describes a wrapped value that is not an error', () => {
        // Act
        const view = failureView(new StorageFailure('EACCES'));

        // Assert
        expect(view).toEqual({ name: 'StorageFailure', message: 'EACCES' });
      });

      it('describes a failure with no fields by its name', () => {
        // Act
        const view = failureView(new PlainFailure());

        // Assert
        expect(view).toEqual({ name: 'PlainFailure' });
      });
    });
  });

  describe('#commandResult', () => {
    describe('happy path', () => {
      it('answers with the value', () => {
        // Act
        const result = commandResult(Ok({ id: 'floor-1' }));

        // Assert
        expect(result).toEqual({ ok: true, value: { id: 'floor-1' } });
      });

      it('answers null when the command has no value', () => {
        // Act
        const result = commandResult(Ok(undefined));

        // Assert
        expect(result).toEqual({ ok: true, value: null });
      });
    });

    describe('error handling', () => {
      it('answers with the view of the failure', () => {
        // Act
        const result = commandResult(Fail(new StorageFailure('disk')));

        // Assert
        expect(result).toEqual({ ok: false, failure: { name: 'StorageFailure', message: 'disk' } });
      });
    });
  });

  describe('#settled', () => {
    describe('happy path', () => {
      it('drops the value of a command that did it', () => {
        // Act
        const result = settled(Ok({ id: 'rule-1' }));

        // Assert
        expect(result).toEqual([undefined, undefined]);
      });
    });

    describe('error handling', () => {
      it('keeps the failure', () => {
        // Arrange
        const failure = new StorageFailure('disk');

        // Act
        const result = settled(Fail(failure));

        // Assert
        expect(result).toEqual([undefined, failure]);
      });
    });
  });
});
