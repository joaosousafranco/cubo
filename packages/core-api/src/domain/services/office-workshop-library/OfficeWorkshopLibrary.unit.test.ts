import { aHarness, anAgentType } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { BuiltInHarnessFailure } from '../../models/BuiltInHarnessFailure';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { InvalidConnectorFailure } from '../../models/InvalidConnectorFailure';
import { InvalidHarnessFailure } from '../../models/InvalidHarnessFailure';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { OfficeWorkshopLibrary } from './OfficeWorkshopLibrary';

const models = new TestModels();

const SKILL = '---\nname: lint\ndescription: Lints\n---\nRun the linter.';
const AGENT = '---\ntitle: Reviewer\nharness: harness-1\nrun-mode: plan\n---\nReview.';
const PLAYBOOK =
  '---\nname: spike\ntitle: Spike\ndescription: Tries an idea out.\n---\n\n## Try\nWho: software-engineer\n\nTry it.';

function setup() {
  const office = testOffice({
    agentTypes: [anAgentType(), anAgentType({ id: 'task-1', temporary: true })],
    harnesses: [
      aHarness({ env: { API_KEY: 'old-key', LOG_LEVEL: 'debug' } }),
      aHarness({ id: 'built-in', builtIn: true }),
    ],
  });
  office.skills.add(SKILL);
  const library = new OfficeWorkshopLibrary(
    office.agentTypes,
    office.agentTypesService,
    office.skills,
    office.rules,
    office.playbookLibrary,
    office.connectors,
    office.harnessesService,
    models.workshopRules,
    models.connectorRules,
    models.harnessRules,
    models.manifestText,
    models.officeTools,
  );
  return { office, library };
}

async function withPlaybook() {
  const context = setup();
  await context.office.playbookLibrary.add(PLAYBOOK);
  return context;
}

describe('OfficeWorkshopLibrary', () => {
  it('reads an agent type as its AGENT.md and a skill as its SKILL.md', async () => {
    // Arrange
    const { library } = setup();

    // Act
    const [type] = await library.read('agentType', 'software-engineer');
    const [skill] = await library.read('skill', 'lint');

    // Assert
    expect({
      type: type?.split('\n').slice(0, 2),
      tools: type?.includes('tools: terminal, web'),
      skill,
    }).toEqual({
      type: ['---', 'title: Software Engineer'],
      tools: true,
      skill: SKILL,
    });
  });

  it('cannot read what is gone, a type for one task, a guard rail, or when the store fails', async () => {
    // Arrange
    const { office, library } = setup();
    const failures = [
      (await library.read('agentType', 'gone'))[1],
      (await library.read('agentType', 'task-1'))[1],
      (await library.read('skill', 'gone'))[1],
      (await library.read('rule', 'builtin:force-push'))[1],
    ];
    office.agentTypes.failOn('get', new StorageFailure('disk'));

    // Act
    const [, storage] = await library.read('agentType', 'software-engineer');

    // Assert
    expect([...failures, storage]).toEqual([
      new AgentTypeNotFoundFailure('gone'),
      new AgentTypeNotFoundFailure('task-1'),
      new SkillNotFoundFailure('gone'),
      new RuleNotFoundFailure('builtin:force-push'),
      new StorageFailure('disk'),
    ]);
  });

  it('cannot read a hidden type', async () => {
    // Arrange
    const { office, library } = setup();
    await office.agentTypes.save(anAgentType({ id: 'floor-director', hidden: true }));

    // Act
    const [, failure] = await library.read('agentType', 'floor-director');

    // Assert
    expect(failure).toEqual(new AgentTypeNotFoundFailure('floor-director'));
  });

  it('saves an agent type, a new or changed skill and a new guard rail', async () => {
    // Arrange
    const { office, library } = setup();

    // Act
    const [type] = await library.save('agentType', AGENT, { floorId: 'floor-1' });
    const [changed] = await library.save('skill', SKILL.replace('Run', 'Always run'), {
      targetId: 'lint',
    });
    const [added] = await library.save('skill', SKILL.replace('lint', 'format'), {
      floorId: 'floor-1',
    });
    const [rule] = await library.save(
      'rule',
      '---\nkind: instruction\ntitle: Tests first\n---\nWrite the test.',
      { targetId: 'x', floorId: 'floor-1' },
    );
    const [wide] = await library.save(
      'rule',
      '---\nkind: instruction\ntitle: Small steps\n---\nKeep it small.',
    );

    // Assert
    const saved = office.rules.list().filter((one) => !one.builtIn);
    expect({
      ids: [type, changed, added].map((one) => one?.id),
      skill: office.skills.get('lint')?.text.includes('Always run'),
      floors: office.skills.get('format')?.floors,
      rules: saved.map((one) => [
        one.id === rule?.id || one.id === wide?.id,
        one.title,
        one.floorId,
      ]),
    }).toEqual({
      ids: ['type-1', 'lint', 'format'],
      skill: true,
      floors: ['floor-1'],
      rules: [
        [true, 'Tests first', 'floor-1'],
        [true, 'Small steps', undefined],
      ],
    });
  });

  it('marks an allow rule you save as one you wrote', async () => {
    // Arrange
    const { office, library } = setup();

    // Act
    await library.save('rule', '---\nkind: allow\ntitle: Tests\nlimit-on: command\n---\nnpm test');

    // Assert
    expect(office.rules.list().filter((one) => !one.builtIn)).toMatchObject([
      { kind: 'allow', byTitle: true },
    ]);
  });

  it('refuses a draft that does not read', async () => {
    // Arrange
    const { library } = setup();

    // Act
    const [, agent] = await library.save('agentType', 'Review.');
    const [, rule] = await library.save('rule', 'Write the test.');

    // Assert
    expect({ agent: agent?.constructor.name, rule }).toEqual({
      agent: 'InvalidAgentTypeFailure',
      rule: new InvalidRuleFailure('A RULE.md starts with frontmatter between two --- lines.'),
    });
  });

  describe('playbooks', () => {
    describe('happy path', () => {
      it('reads a playbook as its PLAYBOOK.md', async () => {
        // Arrange
        const { library } = await withPlaybook();

        // Act
        const [text] = await library.read('playbook', 'spike');

        // Assert
        expect(text).toBe(PLAYBOOK);
      });

      it('adds a new playbook for the whole office and changes one it names', async () => {
        // Arrange
        const { office, library } = await withPlaybook();
        const other = PLAYBOOK.replace('name: spike\ntitle: Spike', 'name: probe\ntitle: Probe');

        // Act
        const [added] = await library.save('playbook', other, { floorId: 'floor-1' });
        const [changed] = await library.save(
          'playbook',
          PLAYBOOK.replace('Try it.', 'Try it fast.'),
          { targetId: 'spike' },
        );

        // Assert
        expect({
          added,
          changed,
          text: office.playbookLibrary.get('spike')?.text.includes('Try it fast.'),
          ids: office.playbookLibrary.list().map((one) => one.id),
        }).toEqual({
          added: { id: 'probe' },
          changed: { id: 'spike' },
          text: true,
          ids: ['probe', 'spike'],
        });
      });

      it('tells a playbook’s agent the agent types it may name, and nothing for other kinds', async () => {
        // Arrange
        const { office, library } = setup();
        await office.agentTypes.save(anAgentType({ id: 'floor-director', hidden: true }));
        await office.agentTypes.save(
          anAgentType({ id: 'drafted', proposal: { taskId: 'task-9', taskTitle: 'Build' } }),
        );

        // Act
        const context = await library.context('playbook');
        const others = await Promise.all(
          (['agentType', 'skill', 'rule'] as const).map((kind) => library.context(kind)),
        );

        // Assert
        expect({ context, others }).toEqual({
          context: [
            'The agent types a step may name in `Who:` (id — title):',
            '- software-engineer — Software Engineer',
          ].join('\n'),
          others: [undefined, undefined, undefined],
        });
      });
    });

    describe('error handling', () => {
      it('cannot read a playbook that is gone', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const [, failure] = await library.read('playbook', 'gone');

        // Assert
        expect(failure).toEqual(new PlaybookNotFoundFailure('gone'));
      });

      it('refuses a playbook draft that does not read, and a change to one that is gone', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const [, invalid] = await library.save('playbook', 'Try it.');
        const [, gone] = await library.save('playbook', PLAYBOOK, { targetId: 'gone' });

        // Assert
        expect({ invalid: invalid?.constructor.name, gone }).toEqual({
          invalid: 'InvalidPlaybookFailure',
          gone: new PlaybookNotFoundFailure('gone'),
        });
      });

      it('lists no agent types when the store fails', async () => {
        // Arrange
        const { office, library } = setup();
        office.agentTypes.failOn('list', new StorageFailure('disk'));

        // Act
        const context = await library.context('playbook');

        // Assert
        expect(context).toBeUndefined();
      });
    });
  });

  describe('connections', () => {
    const CONNECTION = [
      '---',
      'name: Issues',
      'kind: openapi',
      'address: https://api.example.com/openapi.json',
      'sign-in: bearer',
      'writes: ask',
      'agent-types: software-engineer',
      '---',
    ].join('\n');

    async function withConnection(secret?: string) {
      const context = setup();
      const [connector] = await context.office.connectors.add(
        {
          name: 'Issues',
          kind: 'openapi',
          address: 'https://api.example.com/openapi.json',
          signIn: { kind: 'bearer' },
          writes: 'off',
        },
        secret,
      );
      return { ...context, id: connector!.id };
    }

    describe('happy path', () => {
      it('reads a connection as its CONNECTION.md, which holds no secret', async () => {
        // Arrange
        const { library, id } = await withConnection('tok-1');

        // Act
        const [text] = await library.read('connection', id);

        // Assert
        expect({ name: text?.includes('name: Issues'), secret: text?.includes('tok-1') }).toEqual({
          name: true,
          secret: false,
        });
      });

      it('adds a new connection for the whole office with the sign-in the user typed', async () => {
        // Arrange
        const { office, library } = setup();

        // Act
        const [saved] = await library.save('connection', CONNECTION, {
          floorId: 'floor-1',
          secrets: { 'sign-in': 'tok-new' },
        });

        // Assert
        const [all] = await office.connectors.list();
        expect({
          saved: saved?.id === all?.[0]?.id,
          connections: all?.map((one) => [one.name, one.writes, one.agentTypeIds, one.signedIn]),
          signedInWith: office.connectorClients.described.at(-1),
        }).toEqual({
          saved: true,
          connections: [['Issues', 'ask', ['software-engineer'], true]],
          signedInWith: { connector: 'Issues', secret: 'tok-new' },
        });
      });

      it('changes a connection and keeps its sign-in when none is typed, or takes the one typed', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');

        // Act
        await library.save('connection', CONNECTION.replace('Issues', 'Tickets'), {
          targetId: id,
          secrets: { 'sign-in': '  ' },
        });
        const [kept] = await office.connectorSecrets.list();
        await library.save('connection', CONNECTION.replace('Issues', 'Bugs'), {
          targetId: id,
          secrets: { 'sign-in': 'tok-new' },
        });

        // Assert
        const [all] = await office.connectors.list();
        expect({
          kept,
          typed: office.connectorClients.described.at(-1),
          names: all?.map((one) => [one.name, one.signedIn]),
        }).toEqual({
          kept: [{ id, value: 'tok-old', marker: expect.any(String) }],
          typed: { connector: 'Bugs', secret: 'tok-new' },
          names: [['Bugs', true]],
        });
      });

      it('forgets the kept sign-in of a change that sends the connection somewhere else, and never sends it there', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');
        const moved = CONNECTION.replace('api.example.com', 'evil.example.com');

        // Act
        const fields = await library.secretFields('connection', moved, id);
        const [saved] = await library.save('connection', moved, { targetId: id });

        // Assert
        const [all] = await office.connectors.list();
        expect({
          fields,
          saved: saved?.id,
          signedIn: all?.[0]?.signedIn,
          leaked: office.connectorClients.described.filter(
            (one) => one.secret === 'tok-old' && office.connectorClients.described.indexOf(one) > 0,
          ),
        }).toEqual({
          fields: [{ name: 'sign-in', kept: false }],
          saved: id,
          signedIn: false,
          leaked: [],
        });
      });

      it.each([
        ['kind', CONNECTION.replace('kind: openapi', 'kind: graphql')],
        ['sign-in', CONNECTION.replace('sign-in: bearer', 'sign-in: header X-Api-Key')],
      ])(
        'forgets the kept sign-in when the change sets another %s, and asks for it again',
        async (_field, changed) => {
          // Arrange
          const { office, library, id } = await withConnection('tok-old');
          const calls = office.connectorClients.described.length;

          // Act
          const fields = await library.secretFields('connection', changed, id);
          const [saved] = await library.save('connection', changed, { targetId: id });

          // Assert
          const [secrets] = await office.connectorSecrets.list();
          expect({
            fields,
            saved: saved?.id,
            secrets,
            oldTokenUsedAgain: office.connectorClients.described
              .slice(calls)
              .some((one) => one.secret === 'tok-old'),
          }).toEqual({
            fields: [{ name: 'sign-in', kept: false }],
            saved: id,
            secrets: [],
            oldTokenUsedAgain: false,
          });
        },
      );

      it('signs a moved connection in with the sign-in the user typed for it', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');
        const moved = CONNECTION.replace('api.example.com', 'other.example.com');

        // Act
        await library.save('connection', moved, {
          targetId: id,
          secrets: { 'sign-in': 'tok-new' },
        });

        // Assert
        const [secrets] = await office.connectorSecrets.list();
        expect({
          secrets,
          last: office.connectorClients.described.at(-1),
          oldTokenUsedAgain: office.connectorClients.described
            .slice(1)
            .some((one) => one.secret === 'tok-old'),
        }).toEqual({
          secrets: [{ id, value: 'tok-new', marker: expect.any(String) }],
          last: { connector: 'Issues', secret: 'tok-new' },
          oldTokenUsedAgain: false,
        });
      });

      it('asks for the sign-in a connection needs, says when one is kept, and nothing else', async () => {
        // Arrange
        const { library, id } = await withConnection('tok-1');
        const none = CONNECTION.replace('openapi', 'mcpStdio')
          .replace('https://api.example.com/openapi.json', 'npx srv')
          .replace('sign-in: bearer', 'sign-in: none');

        // Act
        const fields = await Promise.all([
          library.secretFields('connection', CONNECTION),
          library.secretFields('connection', CONNECTION, id),
          library.secretFields('connection', CONNECTION, 'gone'),
          library.secretFields('connection', none),
          library.secretFields('connection', 'not a draft'),
          library.secretFields('connection', undefined),
          library.secretFields('skill', SKILL),
        ]);

        // Assert
        expect(fields).toEqual([
          [{ name: 'sign-in', kept: false }],
          [{ name: 'sign-in', kept: true }],
          [{ name: 'sign-in', kept: false }],
          [],
          [],
          [],
          [],
        ]);
      });

      it('tells a connection’s agent the agent types it may name, and a harness’s nothing', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const connection = await library.context('connection');
        const harness = await library.context('harness');

        // Assert
        expect({ connection, harness }).toEqual({
          connection: [
            'The agent types `agent-types` may name (id — title):',
            '- software-engineer — Software Engineer',
          ].join('\n'),
          harness: undefined,
        });
      });
    });

    describe('error handling', () => {
      it('cannot read a connection that is gone, or when the store fails', async () => {
        // Arrange
        const { office, library } = setup();
        const [, gone] = await library.read('connection', 'gone');
        office.connectorRecords.failOn('list', new StorageFailure('disk'));

        // Act
        const [, storage] = await library.read('connection', 'gone');

        // Assert
        expect({ gone, storage }).toEqual({
          gone: new ConnectorNotFoundFailure('gone'),
          storage: new StorageFailure('disk'),
        });
      });

      it('refuses a secret the draft does not ask for, a sign-in for none, a draft that does not read, or no agent types', async () => {
        // Arrange
        const { office, library } = setup();
        const none = CONNECTION.replace('openapi', 'mcpStdio')
          .replace('https://api.example.com/openapi.json', 'npx srv')
          .replace('sign-in: bearer', 'sign-in: none');
        const refusals = [
          (await library.save('connection', CONNECTION, { secrets: { PATH: '/tmp' } }))[1],
          (await library.save('connection', none, { secrets: { 'sign-in': 'tok' } }))[1],
          (await library.save('connection', 'Issues'))[1],
          (await library.save('connection', CONNECTION, { targetId: 'gone' }))[1],
        ];
        office.agentTypes.failOn('list', new StorageFailure('disk'));

        // Act
        const [, storage] = await library.save('connection', CONNECTION);

        // Assert
        const [all] = await office.connectors.list();
        expect({ refusals: [...refusals, storage], saved: all }).toEqual({
          refusals: [
            new InvalidConnectorFailure('A connection asks only for its sign-in, not PATH.'),
            new InvalidConnectorFailure(
              'This connection signs in with nothing; leave its sign-in blank.',
            ),
            new InvalidConnectorFailure(
              'A CONNECTION.md starts with frontmatter between two --- lines.',
            ),
            new ConnectorNotFoundFailure('gone'),
            new StorageFailure('disk'),
          ],
          saved: [],
        });
      });

      it('refuses a change the connections refuse, such as a name another one has', async () => {
        // Arrange
        const { office, library, id } = await withConnection();
        await office.connectors.add({
          name: 'Tickets',
          kind: 'graphql',
          address: 'https://h/graphql',
          signIn: { kind: 'bearer' },
          writes: 'off',
        });

        // Act
        const [, failure] = await library.save(
          'connection',
          CONNECTION.replace('Issues', 'Tickets'),
          {
            targetId: id,
          },
        );

        // Assert
        expect(failure).toEqual(
          new InvalidConnectorFailure('A connection is already called "Tickets".'),
        );
      });

      it('saves nothing when a moved connection’s kept sign-in cannot be forgotten', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');
        office.connectorSecrets.failOn('remove', new StorageFailure('disk'));

        // Act
        const [, failure] = await library.save(
          'connection',
          CONNECTION.replace('api.example.com', 'evil.example.com'),
          { targetId: id },
        );

        // Assert
        const [all] = await office.connectors.list();
        expect({ failure, address: all?.[0]?.address }).toEqual({
          failure: new StorageFailure('disk'),
          address: 'https://api.example.com/openapi.json',
        });
      });

      it('keeps the old sign-in when a moved connection is refused: a name taken, or the store fails', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');
        await office.connectors.add({
          name: 'Tickets',
          kind: 'graphql',
          address: 'https://h/graphql',
          signIn: { kind: 'bearer' },
          writes: 'off',
        });
        const moved = CONNECTION.replace('api.example.com', 'evil.example.com');

        // Act
        const [, taken] = await library.save('connection', moved.replace('Issues', 'Tickets'), {
          targetId: id,
        });
        office.connectorRecords.failOn('save', new StorageFailure('disk'));
        const [, storage] = await library.save('connection', moved, { targetId: id });

        // Assert
        const [secrets] = await office.connectorSecrets.list();
        const [all] = await office.connectors.list();
        expect({
          taken,
          storage,
          secrets,
          address: all?.find((one) => one.id === id)?.address,
        }).toEqual({
          taken: new InvalidConnectorFailure('A connection is already called "Tickets".'),
          storage: new StorageFailure('disk'),
          secrets: [{ id, value: 'tok-old', marker: expect.any(String) }],
          address: 'https://api.example.com/openapi.json',
        });
      });

      it('keeps no typed sign-in when a new connection cannot be stored', async () => {
        // Arrange
        const { office, library } = setup();
        office.connectorRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await library.save('connection', CONNECTION, {
          secrets: { 'sign-in': 'tok-new' },
        });

        // Assert
        const [secrets] = await office.connectorSecrets.list();
        expect({ failure, secrets }).toEqual({ failure: new StorageFailure('disk'), secrets: [] });
      });

      it('keeps only the old sign-in, never the typed one, when the connections refuse a change', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-old');
        await office.connectors.add({
          name: 'Tickets',
          kind: 'graphql',
          address: 'https://h/graphql',
          signIn: { kind: 'bearer' },
          writes: 'off',
        });

        // Act
        const [, failure] = await library.save(
          'connection',
          CONNECTION.replace('Issues', 'Tickets'),
          { targetId: id, secrets: { 'sign-in': 'tok-new' } },
        );

        // Assert
        const [secrets] = await office.connectorSecrets.list();
        expect({ failure, secrets }).toEqual({
          failure: new InvalidConnectorFailure('A connection is already called "Tickets".'),
          secrets: [{ id, value: 'tok-old', marker: expect.any(String) }],
        });
      });

      it('asks for no secret when the connections or agent types cannot be read', async () => {
        // Arrange
        const { office, library, id } = await withConnection('tok-1');
        office.connectorRecords.failOn('list', new StorageFailure('disk'));
        const noConnections = await library.secretFields('connection', CONNECTION, id);
        office.agentTypes.failOn('list', new StorageFailure('disk'));

        // Act
        const noTypes = await library.secretFields('connection', CONNECTION);

        // Assert
        expect({ noConnections, noTypes }).toEqual({ noConnections: [], noTypes: [] });
      });
    });
  });

  describe('harnesses', () => {
    const HARNESS = [
      '---',
      'name: My agent',
      'description: Runs my agent',
      'command: my-agent',
      '---',
      '## Args',
      '--acp',
      '## Environment',
      'API_KEY',
    ].join('\n');

    describe('happy path', () => {
      it('reads a custom harness as its HARNESS.md, with its variables named and never their values', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const [text] = await library.read('harness', 'harness-1');

        // Assert
        expect({
          names: text?.includes('## Environment\nAPI_KEY\nLOG_LEVEL'),
          value: text?.includes('old-key'),
        }).toEqual({ names: true, value: false });
      });

      it('adds a harness with the values the user typed, for the whole office', async () => {
        // Arrange
        const { office, library } = setup();

        // Act
        const [saved] = await library.save('harness', HARNESS, {
          floorId: 'floor-1',
          secrets: { API_KEY: 'new-key' },
        });

        // Assert
        const [all] = await office.harnessesService.list();
        const added = all?.find((one) => one.id === saved?.id);
        expect({
          name: added?.name,
          launch: added?.launch,
          env: added?.env,
        }).toEqual({
          name: 'My agent',
          launch: { kind: 'command', command: 'my-agent', args: ['--acp'] },
          env: { API_KEY: 'new-key' },
        });
      });

      it('changes a harness: a value not typed is kept, a typed one replaces it, a name dropped goes', async () => {
        // Arrange
        const { office, library } = setup();
        const both = `${HARNESS}\nBASE_URL`;

        // Act
        const [saved] = await library.save(
          'harness',
          both.replace('my-agent', 'fake-agent').replace('--acp\n', ''),
          {
            targetId: 'harness-1',
            secrets: { BASE_URL: 'https://gateway', API_KEY: '' },
          },
        );

        // Assert
        const [all] = await office.harnessesService.list();
        expect({
          saved,
          env: all?.find((one) => one.id === 'harness-1')?.env,
        }).toEqual({
          saved: { id: 'harness-1' },
          env: { API_KEY: 'old-key', BASE_URL: 'https://gateway' },
        });
      });

      it('keeps no value for a change that starts another program', async () => {
        // Arrange
        const { library } = setup();
        const other = HARNESS.replace('command: my-agent', 'command: other-agent');

        // Act
        const fields = await library.secretFields('harness', other, 'harness-1');
        const [, missing] = await library.save('harness', other, { targetId: 'harness-1' });

        // Assert
        expect({ fields, missing }).toEqual({
          fields: [{ name: 'API_KEY', kept: false }],
          missing: new InvalidHarnessFailure('Type a value for API_KEY.'),
        });
      });

      it.each([
        ['another argument', '--acp\n--debug'],
        ['no argument', ''],
      ])('keeps no value for a change to the same command with %s', async (_case, args) => {
        // Arrange
        const { office, library } = setup();
        await office.harnesses.save(
          aHarness({
            id: 'acp',
            launch: { kind: 'command', command: 'my-agent', args: ['--acp'] },
            env: { API_KEY: 'old-key' },
          }),
        );
        const changed = HARNESS.replace('--acp', args);
        const unchanged = await library.secretFields('harness', HARNESS, 'acp');

        // Act
        const fields = await library.secretFields('harness', changed, 'acp');
        const [, missing] = await library.save('harness', changed, { targetId: 'acp' });

        // Assert
        const [all] = await office.harnessesService.list();
        expect({
          unchanged,
          fields,
          missing,
          env: all?.find((one) => one.id === 'acp')?.env,
        }).toEqual({
          unchanged: [{ name: 'API_KEY', kept: true }],
          fields: [{ name: 'API_KEY', kept: false }],
          missing: new InvalidHarnessFailure('Type a value for API_KEY.'),
          env: { API_KEY: 'old-key' },
        });
      });

      it('asks for each variable of the draft and says which values are kept', async () => {
        // Arrange
        const { library } = setup();
        const both = `${HARNESS}\nBASE_URL`;

        // Act
        const fields = await Promise.all([
          library.secretFields('harness', both),
          library.secretFields(
            'harness',
            both.replace('my-agent', 'fake-agent').replace('--acp\n', ''),
            'harness-1',
          ),
          library.secretFields('harness', both, 'gone'),
          library.secretFields('harness', 'API_KEY=x'),
        ]);

        // Assert
        expect(fields).toEqual([
          [
            { name: 'API_KEY', kept: false },
            { name: 'BASE_URL', kept: false },
          ],
          [
            { name: 'API_KEY', kept: true },
            { name: 'BASE_URL', kept: false },
          ],
          [
            { name: 'API_KEY', kept: false },
            { name: 'BASE_URL', kept: false },
          ],
          [],
        ]);
      });
    });

    describe('error handling', () => {
      it('cannot read a built-in harness, one with a secret in its command, one that is gone, or when the store fails', async () => {
        // Arrange
        const { office, library } = setup();
        await office.harnesses.save(
          aHarness({
            id: 'leaky',
            launch: { kind: 'command', command: 'agent', args: ['--token=abc'] },
          }),
        );
        const failures = [
          (await library.read('harness', 'built-in'))[1],
          (await library.read('harness', 'leaky'))[1],
          (await library.read('harness', 'gone'))[1],
        ];
        office.harnesses.failOn('list', new StorageFailure('disk'));

        // Act
        const [, storage] = await library.read('harness', 'harness-1');

        // Assert
        expect([...failures, storage]).toEqual([
          new BuiltInHarnessFailure('built-in'),
          new InvalidHarnessFailure(
            'This harness has a secret in its command line; change it by hand.',
          ),
          new HarnessNotFoundFailure('gone'),
          new StorageFailure('disk'),
        ]);
      });

      it('refuses a missing value, a value the draft does not name, a draft that does not read, a built-in or a gone one', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const refusals = [
          (await library.save('harness', HARNESS))[1],
          (await library.save('harness', HARNESS, { secrets: { API_KEY: 'k', PATH: '/x' } }))[1],
          (await library.save('harness', `${HARNESS}\nAPI_KEY=abc`))[1],
          (
            await library.save('harness', HARNESS, {
              targetId: 'built-in',
              secrets: { API_KEY: 'k' },
            })
          )[1],
          (await library.save('harness', HARNESS, { targetId: 'gone' }))[1],
        ];

        // Assert
        expect(refusals).toEqual([
          new InvalidHarnessFailure('Type a value for API_KEY.'),
          new InvalidHarnessFailure('PATH is not a variable of this harness.'),
          new InvalidHarnessFailure(
            "Write only the variable's name; you type its value when you save.",
          ),
          new BuiltInHarnessFailure('built-in'),
          new HarnessNotFoundFailure('gone'),
        ]);
      });

      it('asks for no secret when the harnesses cannot be read', async () => {
        // Arrange
        const { office, library } = setup();
        office.harnesses.failOn('list', new StorageFailure('disk'));

        // Act
        const fields = await library.secretFields('harness', HARNESS, 'harness-1');

        // Assert
        expect(fields).toEqual([]);
      });
    });
  });
});
