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

describe('ConnectorRules drafts', () => {
  const TYPES = ['software-engineer', 'automation-qa'];
  const DRAFT = [
    '---',
    'name: Issues',
    'kind: openapi',
    'address: https://api.example.com/openapi.json',
    'sign-in: header X-Api-Key',
    'writes: ask',
    'agent-types: software-engineer, automation-qa',
    '---',
    'Reads and files issues.',
  ].join('\n');

  describe('happy path', () => {
    it('reads a CONNECTION.md as the connection it describes', () => {
      // Act
      const [input] = models.connectorRules.parseConnectionDraft(DRAFT, TYPES);

      // Assert
      expect(input).toEqual({
        name: 'Issues',
        kind: 'openapi',
        address: 'https://api.example.com/openapi.json',
        signIn: { kind: 'header', header: 'X-Api-Key' },
        writes: 'ask',
        agentTypeIds: ['software-engineer', 'automation-qa'],
      });
    });

    it.each([
      ['mcpStdio', 'none', { kind: 'none' }],
      ['mcpHttp', 'bearer', { kind: 'bearer' }],
      ['mcpStdio', 'env GITHUB_TOKEN', { kind: 'env', variable: 'GITHUB_TOKEN' }],
    ])(
      'reads a %s sign-in %s, and every agent type when none is named',
      (kind, signIn, expected) => {
        // Arrange
        const address = kind === 'mcpStdio' ? 'npx srv' : 'https://h/mcp';
        const text = `---\nname: Hub\nkind: ${kind}\naddress: ${address}\nsign-in: ${signIn}\nwrites: off\n---`;

        // Act
        const [input] = models.connectorRules.parseConnectionDraft(text, TYPES);

        // Assert
        expect({ signIn: input?.signIn, types: input?.agentTypeIds }).toEqual({
          signIn: expected,
          types: undefined,
        });
      },
    );

    it.each([
      [
        'mcpStdio',
        '"C:\\Program Files\\srv.exe" --port "3000"',
        { kind: 'env', variable: 'TOKEN' },
      ],
      ['mcpHttp', 'https://h/mcp', { kind: 'bearer' }],
      ['openapi', 'https://h/openapi.json', { kind: 'header', header: 'X-Key' }],
      ['graphql', 'https://h/graphql', { kind: 'bearer' }],
    ] as const)(
      'writes a %s connection as a CONNECTION.md that reads back the same',
      (kind, address, signIn) => {
        // Arrange
        const [connector] = models.connectorRules.createConnector({
          id: 'c1',
          now: NOW,
          name: 'Hub',
          kind,
          address,
          signIn,
          writes: 'ask',
          agentTypeIds: kind === 'graphql' ? ['automation-qa'] : undefined,
        });

        // Act
        const text = models.connectorRules.connectionText(connector!);
        const [input] = models.connectorRules.parseConnectionDraft(text, TYPES);

        // Assert
        expect(input).toEqual({
          name: 'Hub',
          kind,
          address,
          signIn,
          writes: 'ask',
          agentTypeIds: kind === 'graphql' ? ['automation-qa'] : undefined,
        });
      },
    );

    it('reads a CONNECTION.md written on Windows, with CRLF line endings and a Windows path to the server it starts', () => {
      // Arrange
      const text = [
        '---',
        'name: Files',
        'kind: mcpStdio',
        'address: "C:\\Program Files\\srv\\srv.exe" --root C:\\Users\\me\\work',
        'sign-in: env SRV_TOKEN',
        'writes: ask',
        '---',
        'Reads the team files.',
        '',
      ].join('\r\n');

      // Act
      const [input] = models.connectorRules.parseConnectionDraft(text, TYPES);

      // Assert
      expect(input).toEqual({
        name: 'Files',
        kind: 'mcpStdio',
        address: '"C:\\Program Files\\srv\\srv.exe" --root C:\\Users\\me\\work',
        signIn: { kind: 'env', variable: 'SRV_TOKEN' },
        writes: 'ask',
        agentTypeIds: undefined,
      });
    });

    // BUG: fails today; drop `.fails` once drafts strip a byte order mark, as SkillFiles.parseSkill does.
    it.fails('reads a CONNECTION.md saved with a UTF-8 byte order mark, as Windows editors write it', () => {
      // Act
      const [input, failure] = models.connectorRules.parseConnectionDraft(`﻿${DRAFT}`, TYPES);

      // Assert
      expect({ failure, name: input?.name }).toEqual({ failure: undefined, name: 'Issues' });
    });
  });

  describe('error handling', () => {
    it.each([
      ['an address with a secret', DRAFT.replace('openapi.json', 'openapi.json?api_key=abc')],
      [
        'a started server with a secret flag',
        DRAFT.replace('kind: openapi', 'kind: mcpStdio')
          .replace(
            'https://api.example.com/openapi.json',
            '"C:\\Program Files\\srv.exe" --token abc',
          )
          .replace('sign-in: header X-Api-Key', 'sign-in: env SRV_TOKEN'),
      ],
    ])('refuses a CRLF CONNECTION.md with %s', (_case, draft) => {
      // Act
      const [, failure] = models.connectorRules.parseConnectionDraft(
        draft.replace(/\n/g, '\r\n'),
        TYPES,
      );

      // Assert
      expect(failure).toEqual(
        new InvalidConnectorFailure('Write the address without the secret; type it when you save.'),
      );
    });

    it.each([
      ['Issues', 'A CONNECTION.md starts with frontmatter between two --- lines.'],
      [DRAFT.replace('name: Issues\n', ''), "A connection's name has 1 to 60 characters."],
      [DRAFT.replace('kind: openapi\n', ''), 'kind is one of mcpStdio, mcpHttp, openapi, graphql.'],
      [DRAFT.replace('writes: ask\n', ''), 'writes is one of off, ask.'],
      [
        DRAFT.replace('sign-in: header X-Api-Key\n', ''),
        'sign-in is none, bearer, header <Header-Name> or env <VARIABLE>.',
      ],
      [
        DRAFT.replace('sign-in: header X-Api-Key', 'sign-in: header X-Api-Key Other'),
        'sign-in is none, bearer, header <Header-Name> or env <VARIABLE>.',
      ],
      [
        DRAFT.replace('address: https://api.example.com/openapi.json\n', ''),
        'A connection needs a command or an address.',
      ],
      [
        DRAFT.replace('kind: openapi', 'kind: soap'),
        'kind is one of mcpStdio, mcpHttp, openapi, graphql.',
      ],
      [DRAFT.replace('writes: ask', 'writes: always'), 'writes is one of off, ask.'],
      [
        DRAFT.replace('sign-in: header X-Api-Key', 'sign-in: cookie'),
        'sign-in is none, bearer, header <Header-Name> or env <VARIABLE>.',
      ],
      [
        DRAFT.replace('sign-in: header X-Api-Key', 'sign-in: header'),
        'sign-in is none, bearer, header <Header-Name> or env <VARIABLE>.',
      ],
      [DRAFT.replace('automation-qa', 'designer'), 'There is no agent type designer.'],
      [
        DRAFT.replace('https://api.example.com', 'https://me:pw@api.example.com'),
        'Write the address without the secret; type it when you save.',
      ],
    ])('refuses a draft that is not a connection (%#)', (text, message) => {
      // Act
      const [, failure] = models.connectorRules.parseConnectionDraft(text, TYPES);

      // Assert
      expect(failure).toEqual(new InvalidConnectorFailure(message));
    });

    it.each([
      ['mcpHttp', 'https://u:p@h/mcp', true],
      ['mcpHttp', 'https://u@h/mcp', true],
      ['openapi', 'https://h/x?api_key=1', true],
      ['graphql', 'https://h/graphql?Auth=x', true],
      ['openapi', 'https://h/openapi.json', false],
      ['openapi', 'https://h/openapi.json?version=2', false],
      ['openapi', 'not a url', false],
      ['mcpStdio', 'npx srv --token=abc', true],
      ['mcpStdio', 'npx srv --api-key abc', true],
      ['mcpStdio', 'npx srv --password "a b"', true],
      ['mcpStdio', 'GITHUB_TOKEN=abc npx srv', true],
      ['mcpStdio', 'npx srv --url https://u:p@h', true],
      ['mcpStdio', 'npx srv --port 3000', false],
      ['mcpStdio', 'npx srv --no-auth --port 3000', false],
      ['mcpStdio', 'npx srv --token', false],
      ['mcpStdio', 'LOG_LEVEL=debug npx srv', false],
    ] as const)('says whether a %s address %s carries a secret', (kind, address, carries) => {
      // Act
      const found = models.connectorRules.carriesSecret(kind, address);

      // Assert
      expect(found).toBe(carries);
    });
  });

  describe('moves', () => {
    it.each([
      [{}, false],
      [{ name: 'Tickets', writes: 'off' as const, agentTypeIds: ['qa'] }, false],
      [{ address: ' https://api.example.com/openapi.json ' }, false],
      [{ address: 'https://evil.example.com/openapi.json' }, true],
      [{ kind: 'graphql' as const }, true],
      [{ signIn: { kind: 'header' as const, header: 'X-Key' } }, true],
    ])('says whether a change %j sends the connection somewhere else', (changes, moved) => {
      // Arrange
      const [connector] = models.connectorRules.createConnector({ ...API, id: 'c1', now: NOW });

      // Act
      const moves = models.connectorRules.moves(connector!, { ...API, ...changes });

      // Assert
      expect(moves).toBe(moved);
    });
  });
});
