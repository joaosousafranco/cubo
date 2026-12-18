import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ACPConnector } from '../acp-connector/ACPConnector';
import { ACPErrors } from '../acp-errors/ACPErrors';
import { ACPTranslation } from '../acp-translation/ACPTranslation';
import type { ACPConnection } from './ACPConnection';

const FIXTURE = join(__dirname, '../../../test/fixtures/fake-acp-agent.mts');
const TSX = pathToFileURL(require.resolve('tsx')).href;

const connections: ACPConnection[] = [];

async function connected(): Promise<ACPConnection> {
  const [connection, failure] = await new ACPConnector(new ACPErrors(), new ACPTranslation()).open({
    command: process.execPath,
    args: ['--import', TSX, FIXTURE],
    env: {},
  });
  if (!connection)
    throw new Error('Could not connect to the fake agent', { cause: failure?.error });
  connections.push(connection);
  return connection;
}

afterEach(() => {
  for (const connection of connections.splice(0)) connection.stop();
});

describe('ACPConnection', () => {
  describe('holdForOpening', () => {
    it('counts a session being opened as using the connection until it is released', async () => {
      // Arrange
      const connection = await connected();

      // Act
      const release = connection.holdForOpening();
      const whileHeld = connection.idle;
      release();

      // Assert
      expect({ whileHeld, afterRelease: connection.idle }).toEqual({
        whileHeld: false,
        afterRelease: true,
      });
    });

    it('changes nothing when a release runs again while another opening still holds the connection', async () => {
      // Arrange
      const connection = await connected();
      const first = connection.holdForOpening();
      connection.holdForOpening();
      first();

      // Act
      first();

      // Assert
      expect(connection.idle).toBe(false);
    });
  });
});
