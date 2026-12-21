import { aFloor, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { MAX_RULES, type Rule } from '../../models/Rule';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { RulesService } from './RulesService';

const models = new TestModels();

function aRule(overrides: Partial<Rule> = {}): Rule {
  return {
    id: 'r1',
    kind: 'instruction',
    title: 'Tests',
    text: 'Write tests.',
    builtIn: false,
    createdAt: TEST_NOW,
    ...overrides,
  };
}

function setup(rules: Rule[] = [], floors: Floor[] = [aFloor()]) {
  const repository = new InMemoryRepository<Rule>(rules);
  const floorRecords = new InMemoryRepository<Floor>(floors);
  const events = new RecordingEvents();
  const service = new RulesService(
    repository,
    floorRecords,
    events,
    new SequentialIds(),
    new FixedClock(),
    models.ruleMatching,
    models.taskLifecycle,
  );
  return { repository, floorRecords, events, service };
}

const own = (service: RulesService) => service.list().filter((rule) => !rule.builtIn);

describe('RulesService', () => {
  describe('loading', () => {
    it('lists the built-in rules first, with their switches, then its own oldest first', async () => {
      // Arrange
      const { service } = setup([
        aRule({ id: 'new', createdAt: '2026-12-12T11:00:00.000Z' }),
        aRule({ id: 'old', createdAt: '2026-12-12T09:00:00.000Z' }),
        { ...aRule({ id: 'builtin:parallelize', builtIn: true }), off: true },
      ]);

      // Act
      await service.load();

      // Assert
      expect(service.list().map((rule) => [rule.id, rule.off ?? false])).toEqual([
        ['builtin:force-push', false],
        ['builtin:force-push-short', false],
        ['builtin:wipe', false],
        ['builtin:parallelize', true],
        ['builtin:integrations', false],
        ['old', false],
        ['new', false],
      ]);
    });

    it('has the folder-tree limit on in a new office, and keeps it off where the user switched it off', async () => {
      // Arrange
      const fresh = setup();
      const switchedOff = setup([
        {
          ...aRule({
            id: 'builtin:wipe',
            kind: 'limit',
            limitOn: 'command',
            text: 'rm -rf',
            builtIn: true,
          }),
          off: true,
        },
      ]);

      // Act
      await fresh.service.load();
      await switchedOff.service.load();

      // Assert
      const wipe = (service: typeof fresh.service) =>
        service.list().find((rule) => rule.id === 'builtin:wipe')?.off ?? false;
      expect({ fresh: wipe(fresh.service), switchedOff: wipe(switchedOff.service) }).toEqual({
        fresh: false,
        switchedOff: true,
      });
    });

    it('passes on a storage failure', async () => {
      // Arrange
      const { service, repository } = setup();
      const failure = new StorageFailure(new Error('disk'));
      repository.failOn('list', failure);

      // Act
      const [, loaded] = await service.load();

      // Assert
      expect(loaded).toBe(failure);
    });

    it('brings over the guard rails of an earlier version once, as floor instructions', async () => {
      // Arrange
      const { service } = setup();
      const rail = {
        id: 'rail-1',
        floorId: 'floor-1',
        title: 'Docs',
        rule: 'Write docs.',
        createdAt: TEST_NOW,
      };

      // Act
      service.importRails([
        rail,
        { ...rail, id: 'builtin:x', builtIn: 'parallelize' },
        { ...rail, id: 'rail-2', title: ' ' },
      ]);
      service.importRails([{ ...rail, id: 'rail-3' }]);

      // Assert
      expect(own(service)).toEqual([
        {
          id: 'rail-1',
          kind: 'instruction',
          title: 'Docs',
          text: 'Write docs.',
          floorId: 'floor-1',
          builtIn: false,
          createdAt: TEST_NOW,
        },
      ]);
    });
  });

  describe('adding', () => {
    it('adds a rule of each kind with its scope and who proposed it', async () => {
      // Arrange
      const { service, events } = setup();

      // Act
      const [limit] = await service.add({
        kind: 'limit',
        title: 'Secrets',
        text: '.env*',
        limitOn: 'path',
        floorId: 'floor-1',
      });
      const [proposed] = await service.add({
        kind: 'instruction',
        title: 'Docs',
        text: 'Write docs.',
        agentTypeId: 'software-engineer',
        proposedBy: { name: 'Rita', taskId: 'task-1' },
        suggested: true,
      });
      const [check] = await service.add({
        kind: 'check',
        title: 'Build',
        text: 'npm run build',
        limitOn: 'path',
      });

      // Assert
      expect({
        rules: [limit, proposed, check],
        changed: events.ofType('office.changed').length,
      }).toEqual({
        rules: [
          {
            id: 'rule-1',
            kind: 'limit',
            title: 'Secrets',
            text: '.env*',
            limitOn: 'path',
            floorId: 'floor-1',
            builtIn: false,
            createdAt: TEST_NOW,
          },
          {
            id: 'rule-2',
            kind: 'instruction',
            title: 'Docs',
            text: 'Write docs.',
            agentTypeId: 'software-engineer',
            proposedBy: { name: 'Rita', taskId: 'task-1' },
            suggested: true,
            builtIn: false,
            createdAt: TEST_NOW,
          },
          {
            id: 'rule-3',
            kind: 'check',
            title: 'Build',
            text: 'npm run build',
            builtIn: false,
            createdAt: TEST_NOW,
          },
        ],
        changed: 3,
      });
    });

    it('refuses a rule for a floor that does not exist or cannot be read, an invalid one, and one too many', async () => {
      // Arrange
      const { service } = setup(
        Array.from({ length: MAX_RULES }, (_, i) => aRule({ id: `r${i}` })),
      );
      await service.load();
      const broken = setup();
      const storage = new StorageFailure(new Error('disk'));
      broken.floorRecords.failOn('get', storage);

      // Act
      const failures = [
        (await service.add({ kind: 'instruction', title: 'X', text: 'y', floorId: 'nope' }))[1],
        (
          await broken.service.add({
            kind: 'instruction',
            title: 'X',
            text: 'y',
            floorId: 'floor-1',
          })
        )[1],
        (await service.add({ kind: 'instruction', title: '', text: 'y' }))[1],
        (await service.add({ kind: 'instruction', title: 'X', text: 'y' }))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new FloorNotFoundFailure('nope'),
        storage,
        new InvalidRuleFailure("A rule's title has 1 to 80 characters."),
        new InvalidRuleFailure(`The office keeps at most ${MAX_RULES} rules of its own.`),
      ]);
    });
  });

  describe('changing', () => {
    it('changes a rule’s text and scope, and switches it off and on', async () => {
      // Arrange
      const { service } = setup([
        aRule({
          id: 'limit',
          kind: 'limit',
          limitOn: 'path',
          text: '.env',
          floorId: 'floor-1',
          agentTypeId: 'software-engineer',
        }),
        aRule({ id: 'note' }),
      ]);
      await service.load();

      // Act
      const results = [
        service.update('limit', {
          text: '.env*',
          limitOn: 'command',
          floorId: null,
          agentTypeId: null,
          off: true,
        }),
        service.update('note', { title: 'Docs', floorId: 'floor-1', agentTypeId: 'tester' }),
        service.update('limit', { off: false }),
      ];

      // Assert
      expect({ results: results.map(([, failure]) => failure), rules: own(service) }).toEqual({
        results: [undefined, undefined, undefined],
        rules: [
          {
            id: 'limit',
            kind: 'limit',
            title: 'Tests',
            text: '.env*',
            limitOn: 'command',
            builtIn: false,
            createdAt: TEST_NOW,
          },
          {
            id: 'note',
            kind: 'instruction',
            title: 'Docs',
            text: 'Write tests.',
            floorId: 'floor-1',
            agentTypeId: 'tester',
            builtIn: false,
            createdAt: TEST_NOW,
          },
        ],
      });
    });

    it('only switches a built-in rule, and refuses an unknown or invalid change', async () => {
      // Arrange
      const { service } = setup([aRule()]);
      await service.load();

      // Act
      const results = [
        service.update('builtin:wipe', { off: false }),
        service.update('builtin:parallelize', {}),
        service.update('builtin:wipe', { title: 'Mine' }),
        service.update('nope', { off: true }),
        service.update('r1', { text: ' ' }),
      ];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        switches: service
          .list()
          .filter((rule) => rule.builtIn)
          .map((rule) => rule.off ?? false),
      }).toEqual({
        failures: [
          undefined,
          undefined,
          new InvalidRuleFailure('A built-in rule’s text cannot change.'),
          new RuleNotFoundFailure('nope'),
          new InvalidRuleFailure("This rule's text has 1 to 4000 characters."),
        ],
        switches: [false, false, false, false, false],
      });
    });

    it('accepts a proposed rule, and refuses one that was not proposed', async () => {
      // Arrange
      const { service } = setup([aRule({ suggested: true }), aRule({ id: 'mine' })]);
      await service.load();

      // Act
      const failures = [
        service.accept('r1')[1],
        service.accept('mine')[1],
        service.accept('nope')[1],
      ];

      // Assert
      expect({ failures, suggested: own(service).map((rule) => rule.suggested) }).toEqual({
        failures: [undefined, new RuleNotFoundFailure('mine'), new RuleNotFoundFailure('nope')],
        suggested: [undefined, undefined],
      });
    });

    it('removes a rule of its own, and refuses a built-in or unknown one', async () => {
      // Arrange
      const { service, repository } = setup([aRule()]);
      await service.load();

      // Act
      const failures = [
        service.remove('r1')[1],
        service.remove('r1')[1],
        service.remove('builtin:wipe')[1],
      ];
      await Promise.resolve();

      // Assert
      expect({ failures, stored: repository.all() }).toEqual({
        failures: [
          undefined,
          new RuleNotFoundFailure('r1'),
          new InvalidRuleFailure('A built-in rule cannot be removed; switch it off.'),
        ],
        stored: [],
      });
    });

    it('forgets a floor’s rules when the floor closes', async () => {
      // Arrange
      const { service } = setup([aRule({ floorId: 'floor-1' }), aRule({ id: 'everywhere' })]);
      await service.load();

      // Act
      service.closeFloor('floor-1');

      // Assert
      expect(own(service).map((rule) => rule.id)).toEqual(['everywhere']);
    });
  });

  describe('limits', () => {
    it('finds the limit a task’s request breaks, in its worktree or its floor’s folder', async () => {
      // Arrange
      const { service } = setup([
        aRule({ id: 'secrets', kind: 'limit', limitOn: 'path', text: '.env' }),
      ]);
      await service.load();
      const edit = (path: string) => ({
        id: 'p',
        title: 'Edit',
        toolKind: 'edit' as const,
        options: [],
        paths: [path],
        requestedAt: TEST_NOW,
      });

      // Act
      const broken = [
        await service.broken(aTask(), edit('/work/orders-api/.env')),
        await service.broken(
          aTask({ worktree: { repository: '/work/orders-api', path: '/trees/t1', branch: 'b' } }),
          edit('/trees/t1/.env'),
        ),
        await service.broken(aTask({ floorId: 'gone' }), edit('.env')),
      ];

      // Assert
      expect(broken.map((rule) => rule?.id)).toEqual(['secrets', 'secrets', 'secrets']);
    });

    it('looks no further when no limit applies', async () => {
      // Arrange
      const { service, floorRecords } = setup();
      service.update('builtin:force-push', { off: true });
      service.update('builtin:force-push-short', { off: true });
      service.update('builtin:wipe', { off: true });
      floorRecords.failOn('get', new StorageFailure(new Error('unused')));

      // Act
      const broken = await service.broken(aTask(), {
        id: 'p',
        title: 'git push --force',
        toolKind: 'execute',
        options: [],
        requestedAt: TEST_NOW,
      });

      // Assert
      expect(broken).toBeUndefined();
    });
  });

  it('gives the rules that apply to a place', async () => {
    // Arrange
    const { service } = setup([
      aRule({ floorId: 'floor-2' }),
      aRule({ id: 'here', floorId: 'floor-1' }),
    ]);
    await service.load();

    // Act
    const ids = service
      .forPlace({ floorId: 'floor-1', agentTypeId: 'software-engineer' })
      .map((rule) => rule.id);

    // Assert
    expect(ids).toEqual([
      'builtin:force-push',
      'builtin:force-push-short',
      'builtin:wipe',
      'builtin:parallelize',
      'builtin:integrations',
      'here',
    ]);
  });
});
