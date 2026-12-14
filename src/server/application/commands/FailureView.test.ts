import { Failure } from '@jsfsi-core/ts-crossplatform';
import { HarnessUnavailableFailure } from '../../domain/models/harness/failures/HarnessUnavailableFailure';
import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import { failureView } from './FailureView';

class PlainFailure extends Failure {}

describe('failureView', () => {
  it('keeps the name and fields of a failure', () => {
    // Arrange
    const failure = new HarnessUnavailableFailure('h-1', 'command not found');

    // Act
    const view = failureView(failure);

    // Assert
    expect(view).toEqual({ name: 'HarnessUnavailableFailure', harnessId: 'h-1', message: 'command not found' });
  });

  it('turns a wrapped error into a message', () => {
    // Arrange
    const failure = new StorageFailure(new Error('disk full'));

    // Act
    const view = failureView(failure);

    // Assert
    expect(view).toEqual({ name: 'StorageFailure', message: 'disk full' });
  });

  it('describes a wrapped value that is not an error', () => {
    // Arrange
    const failure = new StorageFailure('EACCES');

    // Act
    const view = failureView(failure);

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
