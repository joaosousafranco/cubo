import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { InMemoryRepository } from '../../../test/InMemoryRepository';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { ProposalKey } from '../../domain/ports/ProposalKey';
import type { ConnectorSecret } from '../../domain/services/connectors-service/ConnectorsService';
import type { AccessTokenFile } from '../access-token-file/AccessTokenFile';
import { OfficeSecretList } from './OfficeSecretList';

function list(
  secrets: InMemoryRepository<ConnectorSecret>,
  key: Result<string, StorageFailure> = Ok('proposal-key'),
) {
  return new OfficeSecretList(
    mock<AccessTokenFile>({ token: async () => 'office-token' }),
    secrets,
    mock<ProposalKey>({ key: () => key }),
  );
}

describe('OfficeSecretList', () => {
  it('lists the office’s token, the key of its tool proposals and what its connections are signed in with', async () => {
    // Arrange
    const secrets = new InMemoryRepository<ConnectorSecret>([
      { id: 'c-1', value: 'sign-in-one' },
      { id: 'c-2', value: 'sign-in-two' },
    ]);

    // Act
    const [found] = await list(secrets).list();

    // Assert
    expect(found).toEqual(['office-token', 'proposal-key', 'sign-in-one', 'sign-in-two']);
  });

  it('lists the other secrets when there is no key of the tool proposals, so they stay hidden', async () => {
    // Arrange
    const secrets = new InMemoryRepository<ConnectorSecret>([{ id: 'c-1', value: 'sign-in-one' }]);

    // Act
    const [found, failure] = await list(secrets, Fail(new StorageFailure('no key'))).list();

    // Assert
    expect({ found, failure }).toEqual({
      found: ['office-token', 'sign-in-one'],
      failure: undefined,
    });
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
