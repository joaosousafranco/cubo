import { join } from 'node:path';

import { ACPErrors } from '../acp-errors/ACPErrors';
import { ACPTranslation } from '../acp-translation/ACPTranslation';
import { ACPConnector } from './ACPConnector';

const FIXTURE = join(__dirname, '../../../test/fixtures/fake-acp-agent.mts');

describe('ACPConnector', () => {
  it('gives up at once on an agent when its signal has already aborted', async () => {
    // Arrange
    const connector = new ACPConnector(new ACPErrors(), new ACPTranslation());
    const launch = { command: process.execPath, args: [FIXTURE], env: { FAKE_ACP_SILENT: '1' } };

    // Act
    const [connection, failure] = await connector.open(launch, AbortSignal.abort());

    // Assert
    expect({ connection, failure: String(failure?.error) }).toEqual({
      connection: undefined,
      failure: 'Error: Given up.',
    });
  });
});
