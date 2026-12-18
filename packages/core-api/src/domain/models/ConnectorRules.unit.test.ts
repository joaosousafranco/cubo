import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';

import type { ConnectorInput } from './Connector';
import { ConnectorCallFailure } from './ConnectorCallFailure';
import { InvalidConnectorFailure } from './InvalidConnectorFailure';

const models = new TestModels();

const NOW = '2026-12-12T10:00:00.000Z';
const API: ConnectorInput = {
  name: ' Issues ',
  kind: 'openapi',
  address: ' https://api.example.com/openapi.json ',
  signIn: { kind: 'bearer' },
  writes: 'off',
};
const READ = { name: 'list', description: 'Lists', write: false };
const WRITE = { name: 'create', description: 'Creates', write: true };

describe('ConnectorRules', () => {
  it('keeps a connection with its name and address trimmed, for every type unless some are named', () => {
    // Act
    const [everyone] = models.connectorRules.createConnector({ ...API, id: 'c1', now: NOW });
    const [some] = models.connectorRules.createConnector({
      ...API,
      id: 'c2',
      now: NOW,
      agentTypeIds: ['dev', 'dev', 'qa'],
    });
    const [none] = models.connectorRules.createConnector({
      ...API,
      id: 'c3',
      now: NOW,
      agentTypeIds: [],
    });

    // Assert
    expect({ everyone, some: some?.agentTypeIds, none: none?.agentTypeIds }).toEqual({
      everyone: {
        id: 'c1',
        name: 'Issues',
        kind: 'openapi',
        address: 'https://api.example.com/openapi.json',
        signIn: { kind: 'bearer' },
        writes: 'off',
        operations: [],
        createdAt: NOW,
      },
      some: ['dev', 'qa'],
      none: undefined,
    });
  });

  it.each([
    [{ name: ' ' }, "A connection's name has 1 to 60 characters."],
    [{ name: 'x'.repeat(61) }, "A connection's name has 1 to 60 characters."],
    [{ address: '' }, 'A connection needs a command or an address.'],
    [{ address: 'ftp://files' }, 'Give the address as an http or https URL.'],
    [
      { signIn: { kind: 'env', variable: 'TOKEN' } },
      'Only a server the office starts reads its sign-in from a variable.',
    ],
    [
      { kind: 'mcpStdio', address: 'npx server', signIn: { kind: 'bearer' } },
      'A server the office starts signs in through a variable it reads.',
    ],
    [
      { signIn: { kind: 'header', header: 'X Key' } },
      'Name the header with letters, digits and dashes.',
    ],
    [
      { kind: 'mcpStdio', address: 'npx server', signIn: { kind: 'env', variable: '1TOKEN' } },
      'Name the variable with letters, digits and underscores.',
    ],
  ] as const)('refuses %o', (changes, message) => {
    // Act
    const [, failure] = models.connectorRules.createConnector({
      ...API,
      ...changes,
      id: 'c1',
      now: NOW,
    });

    // Assert
    expect(failure).toEqual(new InvalidConnectorFailure(message));
  });

  it('keeps a server the office starts, signed in through a variable or not at all', () => {
    // Act
    const results = [
      models.connectorRules.createConnector({
        ...API,
        kind: 'mcpStdio',
        address: 'npx srv',
        signIn: { kind: 'env', variable: 'GH_TOKEN' },
        id: 'a',
        now: NOW,
      }),
      models.connectorRules.createConnector({
        ...API,
        kind: 'mcpStdio',
        address: 'npx srv',
        signIn: { kind: 'none' },
        id: 'b',
        now: NOW,
      }),
      models.connectorRules.createConnector({
        ...API,
        kind: 'graphql',
        signIn: { kind: 'header', header: 'X-Api-Key' },
        id: 'c',
        now: NOW,
      }),
    ];

    // Assert
    expect(results.map(([, failure]) => failure)).toEqual([undefined, undefined, undefined]);
  });

  describe('changeConnector', () => {
    const [connector] = models.connectorRules.createConnector({
      ...API,
      id: 'c1',
      now: NOW,
      agentTypeIds: ['dev'],
    });
    const used = { ...connector!, operations: [READ], lastUsedAt: NOW, problem: 'old' };

    it('changes what the user changed and keeps what the office found while the address stays', () => {
      // Act
      const [changed] = models.connectorRules.changeConnector(used, {
        writes: 'ask',
        name: 'Tracker',
      });

      // Assert
      expect(changed).toEqual({
        ...connector,
        name: 'Tracker',
        writes: 'ask',
        operations: [READ],
        lastUsedAt: NOW,
      });
    });

    it('forgets what it can do once it moves, opens it to every type, and refuses what is invalid', () => {
      // Arrange
      const { lastUsedAt: _used, ...unused } = used;

      // Act
      const [moved] = models.connectorRules.changeConnector(unused, {});
      const [elsewhere] = models.connectorRules.changeConnector(connector!, {
        address: 'https://other.example.com/spec.json',
        agentTypeIds: undefined,
      });
      const [kind] = models.connectorRules.changeConnector(
        { ...connector!, operations: [READ] },
        { kind: 'graphql' },
      );
      const [, failure] = models.connectorRules.changeConnector(connector!, { name: '' });

      // Assert
      expect({
        moved: moved?.lastUsedAt,
        elsewhere: { operations: elsewhere?.operations, types: elsewhere?.agentTypeIds },
        kind: kind?.operations,
        failure: failure?.message,
      }).toEqual({
        moved: undefined,
        elsewhere: { operations: [], types: undefined },
        kind: [],
        failure: "A connection's name has 1 to 60 characters.",
      });
    });
  });

  it('lists what it can do reading first, or keeps why it could not find out', () => {
    // Arrange
    const [connector] = models.connectorRules.createConnector({ ...API, id: 'c1', now: NOW });

    // Act
    const found = models.connectorRules.described(
      { ...connector!, problem: 'old' },
      Ok([WRITE, READ]),
    );
    const lost = models.connectorRules.described(
      found,
      Fail(new ConnectorCallFailure('unreachable')),
    );

    // Assert
    expect({
      found: [found.operations, found.problem],
      lost: [lost.operations, lost.problem],
    }).toEqual({
      found: [[READ, WRITE], undefined],
      lost: [[READ, WRITE], 'unreachable'],
    });
  });

  it('lets every type use a connection open to all, and only the named types otherwise', () => {
    // Arrange
    const [open] = models.connectorRules.createConnector({ ...API, id: 'c1', now: NOW });
    const [named] = models.connectorRules.createConnector({
      ...API,
      id: 'c2',
      now: NOW,
      agentTypeIds: ['dev'],
    });

    // Act
    const uses = [
      models.connectorRules.mayUse(open!, 'qa'),
      models.connectorRules.mayUse(named!, 'dev'),
      models.connectorRules.mayUse(named!, 'qa'),
    ];

    // Assert
    expect(uses).toEqual([true, true, false]);
  });

  it('splits a command line into words, keeping quoted words whole', () => {
    // Act
    const words = models.connectorRules.splitCommand(`npx -y "my server" --dir '/a b'  --flag`);

    // Assert
    expect(words).toEqual(['npx', '-y', 'my server', '--dir', '/a b', '--flag']);
  });
});
