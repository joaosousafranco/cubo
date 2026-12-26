import { mock } from '@jsfsi-core/ts-crossplatform';
import { InMemoryRepository } from '../../../test/InMemoryRepository';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { ConnectorSecret } from '../../domain/services/connectors-service/ConnectorsService';
import type { AccessTokenFile } from '../access-token-file/AccessTokenFile';
import { OfficeSecretList } from './OfficeSecretList';

function list(secrets: InMemoryRepository<ConnectorSecret>) {
  return new OfficeSecretList(
    mock<AccessTokenFile>({ token: async () => 'office-token' }),
    secrets,
  );
}

describe('OfficeSecretList', () => {
  it('lists the office’s token and what its connections are signed in with', async () => {
    // Arrange
    const secrets = new InMemoryRepository<ConnectorSecret>([
      { id: 'c-1', value: 'sign-in-one' },
      { id: 'c-2', value: 'sign-in-two' },
    ]);

    // Act
    const [found] = await list(secrets).list();

    // Assert
    expect(found).toEqual(['office-token', 'sign-in-one', 'sign-in-two']);
  });

  it('fails when the sign-ins cannot be read', async () => {
    // Arrange
    const secrets = new InMemoryRepository<ConnectorSecret>();
    secrets.failOn('list', new StorageFailure('disk'));

    // Act
    const [found, failure] = await list(secrets).list();

    // Assert
    expect({ found, failure }).toEqual({ found: undefined, failure: new StorageFailure('disk') });
  });
});
