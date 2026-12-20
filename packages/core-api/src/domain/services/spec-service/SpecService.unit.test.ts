import type { SpecDelta } from '@cubo/contract/kernel/Spec';
import { aFloor } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { InvalidSpecFailure } from '../../models/InvalidSpecFailure';
import type { SpecCapability } from '../../models/SpecCapability';
import { SpecNotFoundFailure } from '../../models/SpecNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';

const KEPT: SpecCapability = {
  id: 'cap-old',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [
    {
      id: 'req-old',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [{ id: 'scn-old', when: 'the card is valid', then: 'the order is paid' }],
    },
    {
      id: 'req-other',
      title: 'Refund',
      statement: 'A buyer is refunded.',
      scenarios: [{ id: 'scn-other', when: 'asked', then: 'refunded' }],
    },
  ],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const SCENARIO = { when: 'the card is valid', then: 'the order is paid' };

async function office(spec: SpecCapability[] = [KEPT]) {
  const built = testOffice({
    spec,
    floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/other' })],
  });
  await built.spec.load();
  return built;
}

describe('SpecService', () => {
  describe('#load', () => {
    describe('happy path', () => {
      it('brings in what the repository has', async () => {
        // Act
        const built = await office();

        // Assert
        expect(built.spec.list()).toEqual([KEPT]);
      });
    });

    describe('error handling', () => {
      it('answers why the spec could not be read', async () => {
        // Arrange
        const built = testOffice({});
        built.specRecords.failOn('list', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.load();

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });
    });
  });

  describe('#addCapability', () => {
    describe('happy path', () => {
      it('keeps a capability you write, at once, with no requirements, and tells the windows', async () => {
        // Arrange
        const built = await office([]);

        // Act
        const [added] = await built.spec.addCapability('floor-1', {
          name: ' Search ',
          description: 'Find orders.',
        });

        // Assert
        expect({
          added,
          stored: built.specRecords.all(),
          changed: built.events.ofType('office.changed').length,
        }).toEqual({
          added: {
            id: 'cap-1',
            floorId: 'floor-1',
            name: 'Search',
            description: 'Find orders.',
            requirements: [],
            kept: true,
            source: { kind: 'you' },
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
          stored: [expect.objectContaining({ id: 'cap-1' })],
          changed: 1,
        });
      });

      it('lets two floors have a capability by the same name', async () => {
        // Arrange
        const built = await office();

        // Act
        const [added, failure] = await built.spec.addCapability('floor-2', {
          name: 'Checkout',
          description: '',
        });

        // Assert
        expect({ name: added?.name, failure }).toEqual({ name: 'Checkout', failure: undefined });
      });
    });

    describe('error handling', () => {
      it('refuses a name the floor already has', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.addCapability('floor-1', {
          name: 'checkout',
          description: '',
        });

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecFailure);
      });

      it('refuses a floor that is gone', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.addCapability('floor-9', {
          name: 'A',
          description: '',
        });

        // Assert
        expect(failure).toEqual(
          new InvalidSpecFailure('floorId', 'That floor is gone.', 'floorGone'),
        );
      });

      it('refuses a floor that cannot be read', async () => {
        // Arrange
        const built = await office();
        built.floors.failOn('get', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.addCapability('floor-1', {
          name: 'A',
          description: '',
        });

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });

      it('refuses more capabilities than a floor has room for', async () => {
        // Arrange
        const built = await office(
          Array.from({ length: 100 }, (_, i) => ({ ...KEPT, id: `cap-${i}`, name: `N${i}` })),
        );

        // Act
        const [, failure] = await built.spec.addCapability('floor-1', {
          name: 'More',
          description: '',
        });

        // Assert
        expect(failure).toHaveProperty('field', 'capabilities');
      });

      it('answers when the capability could not be saved', async () => {
        // Arrange
        const built = await office([]);
        built.specRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.addCapability('floor-1', {
          name: 'A',
          description: '',
        });

        // Assert
        expect({ failure, listed: built.spec.list() }).toEqual({
          failure: new StorageFailure('disk'),
          listed: [],
        });
      });
    });
  });

  describe('#updateCapability', () => {
    describe('happy path', () => {
      it('changes the name and the description it is given and leaves the rest', async () => {
        // Arrange
        const built = await office();

        // Act
        const [updated] = await built.spec.updateCapability('cap-old', { name: 'Payments' });
        const [again] = await built.spec.updateCapability('cap-old', { description: 'Money in.' });

        // Assert
        expect({ updated: updated?.name, again: [again?.name, again?.description] }).toEqual({
          updated: 'Payments',
          again: ['Payments', 'Money in.'],
        });
      });

      it('lets a capability keep its own name', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.updateCapability('cap-old', { name: 'Checkout' });

        // Assert
        expect(failure).toBeUndefined();
      });

      it('leaves a proposal a proposal', async () => {
        // Arrange
        const built = await office([{ ...KEPT, kept: false }]);

        // Act
        const [updated] = await built.spec.updateCapability('cap-old', { description: 'x' });

        // Assert
        expect(updated?.kept).toBe(false);
      });
    });

    describe('error handling', () => {
      it('answers that the capability is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.updateCapability('nope', { name: 'x' });

        // Assert
        expect(failure).toEqual(new SpecNotFoundFailure('nope'));
      });

      it('refuses a name another capability has', async () => {
        // Arrange
        const built = await office([KEPT, { ...KEPT, id: 'cap-2', name: 'Search' }]);

        // Act
        const [, failure] = await built.spec.updateCapability('cap-2', { name: 'checkout' });

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecFailure);
      });

      it('answers when the change could not be saved', async () => {
        // Arrange
        const built = await office();
        built.specRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.updateCapability('cap-old', { name: 'Payments' });

        // Assert
        expect({ failure, name: built.spec.list()[0]?.name }).toEqual({
          failure: new StorageFailure('disk'),
          name: 'Checkout',
        });
      });
    });
  });

  describe('#removeCapability', () => {
    describe('happy path', () => {
      it('drops the capability and tells the windows', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.removeCapability('cap-old');

        // Assert
        expect({
          failure,
          listed: built.spec.list(),
          stored: built.specRecords.all(),
          changed: built.events.ofType('office.changed').length,
        }).toEqual({ failure: undefined, listed: [], stored: [], changed: 1 });
      });
    });

    describe('error handling', () => {
      it('answers that the capability is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.removeCapability('nope');

        // Assert
        expect(failure).toEqual(new SpecNotFoundFailure('nope'));
      });

      it('keeps the capability when it could not be removed', async () => {
        // Arrange
        const built = await office();
        built.specRecords.failOn('remove', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.removeCapability('cap-old');

        // Assert
        expect({ failure, listed: built.spec.list().length }).toEqual({
          failure: new StorageFailure('disk'),
          listed: 1,
        });
      });
    });
  });

  describe('#keep', () => {
    describe('happy path', () => {
      it('keeps a proposal', async () => {
        // Arrange
        const built = await office([{ ...KEPT, kept: false }]);

        // Act
        const [kept] = await built.spec.keep('cap-old');

        // Assert
        expect({ kept: kept?.kept, listed: built.spec.kept('floor-1').length }).toEqual({
          kept: true,
          listed: 1,
        });
      });
    });

    describe('error handling', () => {
      it('answers that the capability is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.keep('nope');

        // Assert
        expect(failure).toEqual(new SpecNotFoundFailure('nope'));
      });
    });
  });

  describe('#addRequirement', () => {
    describe('happy path', () => {
      it('adds a requirement with its scenarios, each with an id', async () => {
        // Arrange
        const built = await office();

        // Act
        const [updated] = await built.spec.addRequirement('cap-old', {
          title: ' Receipt ',
          statement: 'A receipt is sent.',
          scenarios: [SCENARIO, { when: 'a', then: 'b' }],
        });

        // Assert
        expect(updated?.requirements.at(-1)).toEqual({
          id: 'req-1',
          title: 'Receipt',
          statement: 'A receipt is sent.',
          scenarios: [
            { id: 'scn-1', ...SCENARIO },
            { id: 'scn-2', when: 'a', then: 'b' },
          ],
        });
      });
    });

    describe('error handling', () => {
      it('answers that the capability is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.addRequirement('nope', {
          title: 'A',
          statement: 'B',
          scenarios: [SCENARIO],
        });

        // Assert
        expect(failure).toEqual(new SpecNotFoundFailure('nope'));
      });

      it('refuses a requirement without a scenario', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.addRequirement('cap-old', {
          title: 'A',
          statement: 'B',
          scenarios: [],
        });

        // Assert
        expect(failure).toHaveProperty('field', 'scenarios');
      });

      it('refuses more requirements than a capability has room for', async () => {
        // Arrange
        const full = {
          ...KEPT,
          requirements: Array.from({ length: 50 }, (_, i) => ({
            ...KEPT.requirements[0]!,
            id: `req-${i}`,
          })),
        };
        const built = await office([full]);

        // Act
        const [, failure] = await built.spec.addRequirement('cap-old', {
          title: 'A',
          statement: 'B',
          scenarios: [SCENARIO],
        });

        // Assert
        expect(failure).toHaveProperty('field', 'requirements');
      });
    });
  });

  describe('#updateRequirement', () => {
    describe('happy path', () => {
      it('changes what it is given, keeps the scenarios with an id and gives the new ones an id', async () => {
        // Arrange
        const built = await office();

        // Act
        const [updated] = await built.spec.updateRequirement('cap-old', 'req-old', {
          title: 'Pay',
          scenarios: [
            { id: 'scn-old', when: 'valid', then: 'paid' },
            { when: 'declined', then: 'refused' },
          ],
        });

        // Assert
        expect(updated?.requirements[0]).toEqual({
          id: 'req-old',
          title: 'Pay',
          statement: 'A buyer pays with a card.',
          scenarios: [
            { id: 'scn-old', when: 'valid', then: 'paid' },
            { id: 'scn-1', when: 'declined', then: 'refused' },
          ],
        });
      });

      it('keeps the statement and the scenarios it is not given', async () => {
        // Arrange
        const built = await office();

        // Act
        const [updated] = await built.spec.updateRequirement('cap-old', 'req-old', {
          statement: 'A buyer pays.',
        });

        // Assert
        expect(updated?.requirements[0]).toEqual({
          ...KEPT.requirements[0],
          statement: 'A buyer pays.',
        });
      });
    });

    describe('error handling', () => {
      it('answers that the capability or the requirement is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, noCapability] = await built.spec.updateRequirement('nope', 'req-old', {});
        const [, noRequirement] = await built.spec.updateRequirement('cap-old', 'nope', {});

        // Assert
        expect({ noCapability, noRequirement }).toEqual({
          noCapability: new SpecNotFoundFailure('nope', 'req-old'),
          noRequirement: new SpecNotFoundFailure('cap-old', 'nope'),
        });
      });

      it('refuses a change that leaves the requirement without a scenario', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.spec.updateRequirement('cap-old', 'req-old', {
          scenarios: [],
        });

        // Assert
        expect(failure).toHaveProperty('field', 'scenarios');
      });
    });
  });

  describe('#removeRequirement', () => {
    describe('happy path', () => {
      it('removes one requirement and leaves the ids of the others', async () => {
        // Arrange
        const built = await office();

        // Act
        const [updated] = await built.spec.removeRequirement('cap-old', 'req-old');

        // Assert
        expect(updated?.requirements).toEqual([KEPT.requirements[1]]);
      });
    });

    describe('error handling', () => {
      it('answers that the capability or the requirement is not there', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, noCapability] = await built.spec.removeRequirement('nope', 'req-old');
        const [, noRequirement] = await built.spec.removeRequirement('cap-old', 'nope');

        // Assert
        expect({ noCapability, noRequirement }).toEqual({
          noCapability: new SpecNotFoundFailure('nope', 'req-old'),
          noRequirement: new SpecNotFoundFailure('cap-old', 'nope'),
        });
      });
    });
  });

  describe('#propose', () => {
    describe('happy path', () => {
      it('saves a draft as a proposal with the source it came from', async () => {
        // Arrange
        const built = await office([]);
        const source = { kind: 'task', taskId: 'task-1', title: 'Fix the bug' } as const;

        // Act
        const [proposed] = await built.spec.propose(
          'floor-1',
          {
            name: 'Search',
            description: 'Find orders.',
            requirements: [{ title: 'By id', statement: 'Finds by id.', scenarios: [SCENARIO] }],
          },
          source,
        );

        // Assert
        expect(proposed).toEqual({
          id: 'cap-1',
          floorId: 'floor-1',
          name: 'Search',
          description: 'Find orders.',
          requirements: [
            {
              id: 'req-1',
              title: 'By id',
              statement: 'Finds by id.',
              scenarios: [{ id: 'scn-1', ...SCENARIO }],
            },
          ],
          kept: false,
          source,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        });
      });
    });

    describe('error handling', () => {
      it('refuses a draft whose name the floor has, or whose requirement is not valid', async () => {
        // Arrange
        const built = await office();
        const source = { kind: 'interview' } as const;

        // Act
        const [, taken] = await built.spec.propose(
          'floor-1',
          { name: 'Checkout', description: '', requirements: [] },
          source,
        );
        const [, invalid] = await built.spec.propose(
          'floor-1',
          {
            name: 'Search',
            description: '',
            requirements: [{ title: '', statement: 'x', scenarios: [SCENARIO] }],
          },
          source,
        );

        // Assert
        expect({
          taken: taken?.constructor,
          invalid: invalid?.constructor,
          saved: built.specRecords.all().length,
        }).toEqual({
          taken: InvalidSpecFailure,
          invalid: InvalidSpecFailure,
          saved: 1,
        });
      });

      it('refuses more capabilities than a floor has room for', async () => {
        // Arrange
        const built = await office(
          Array.from({ length: 100 }, (_, i) => ({ ...KEPT, id: `cap-${i}`, name: `N${i}` })),
        );

        // Act
        const [, failure] = await built.spec.propose(
          'floor-1',
          { name: 'More', description: '', requirements: [] },
          { kind: 'interview' },
        );

        // Assert
        expect(failure).toHaveProperty('field', 'capabilities');
      });

      it('refuses a floor that is gone', async () => {
        // Arrange
        const built = await office([]);

        // Act
        const [, failure] = await built.spec.propose(
          'floor-9',
          { name: 'Search', description: '', requirements: [] },
          { kind: 'interview' },
        );

        // Assert
        expect({ failure, saved: built.specRecords.all() }).toEqual({
          failure: new InvalidSpecFailure('floorId', 'That floor is gone.', 'floorGone'),
          saved: [],
        });
      });

      it('refuses a floor that cannot be read', async () => {
        // Arrange
        const built = await office([]);
        built.floors.failOn('get', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.spec.propose(
          'floor-1',
          { name: 'Search', description: '', requirements: [] },
          { kind: 'interview' },
        );

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });
    });
  });

  describe('changes at the same time', () => {
    describe('happy path', () => {
      it('keeps both of two changes made to one capability at once', async () => {
        // Arrange
        const built = await office();

        // Act
        await Promise.all([
          built.spec.addRequirement('cap-old', {
            title: 'One',
            statement: 'First.',
            scenarios: [SCENARIO],
          }),
          built.spec.updateCapability('cap-old', { description: 'Changed.' }),
        ]);

        // Assert
        const stored = built.specRecords.find('cap-old');
        expect({
          description: stored?.description,
          titles: stored?.requirements.map((r) => r.title),
          inMemory: built.spec.list()[0],
        }).toEqual({
          description: 'Changed.',
          titles: ['Pay by card', 'Refund', 'One'],
          inMemory: stored,
        });
      });

      it('refuses the second of two capabilities by one name added at once', async () => {
        // Arrange
        const built = await office([]);

        // Act
        const [[, first], [, second]] = await Promise.all([
          built.spec.addCapability('floor-1', { name: 'Search', description: '' }),
          built.spec.addCapability('floor-1', { name: 'search', description: '' }),
        ]);

        // Assert
        expect({
          first,
          second: second?.constructor,
          saved: built.specRecords.all().length,
        }).toEqual({
          first: undefined,
          second: InvalidSpecFailure,
          saved: 1,
        });
      });

      it('leaves a capability removed while a change to it was being saved', async () => {
        // Arrange
        const built = await office();
        let release = (): void => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const save = built.specRecords.save.bind(built.specRecords);
        vi.spyOn(built.specRecords, 'save').mockImplementationOnce(async (capability) => {
          await held;
          return save(capability);
        });

        // Act
        const changing = built.spec.updateCapability('cap-old', { description: 'Changed.' });
        const removing = built.spec.removeCapability('cap-old');
        release();
        await Promise.all([changing, removing]);

        // Assert
        expect({ listed: built.spec.list(), stored: built.specRecords.all() }).toEqual({
          listed: [],
          stored: [],
        });
      });

      it('leaves a closed floor empty when a capability was being saved as it closed', async () => {
        // Arrange
        const built = await office([]);
        let release = (): void => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const save = built.specRecords.save.bind(built.specRecords);
        vi.spyOn(built.specRecords, 'save').mockImplementationOnce(async (capability) => {
          await held;
          return save(capability);
        });

        // Act
        const adding = built.spec.addCapability('floor-1', { name: 'Search', description: '' });
        const closing = built.spec.removeFloor('floor-1');
        release();
        await Promise.all([adding, closing]);

        // Assert
        expect(built.spec.list('floor-1')).toEqual([]);
      });
    });
  });

  describe('#open', () => {
    describe('happy path', () => {
      it("starts a sub-task with the index of its floor's kept capabilities, never a proposal or another floor's", async () => {
        // Arrange
        const built = await office([
          KEPT,
          { ...KEPT, id: 'cap-proposed', name: 'Wishlist', kept: false },
          { ...KEPT, id: 'cap-other', floorId: 'floor-2', name: 'Search' },
        ]);

        // Act
        const block = built.spec.open({ floorId: 'floor-1', parentTaskId: 'task-1' });

        // Assert
        expect(block).toBe(
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Checkout: Paying for an order. (2 requirements)\n\n',
        );
      });

      it("asks a top-level task's lead to record how the task changes the spec, never the director's desk", async () => {
        // Arrange
        const built = await office();

        // Act
        const blocks = [
          built.spec.open({ floorId: 'floor-1' }),
          built.spec.open({ floorId: 'floor-1', desk: true }),
        ];

        // Assert
        expect(blocks).toEqual([
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Checkout: Paying for an order. (2 requirements)\n' +
            'Before you build, record how your task changes this spec with spec_intend.\n\n',
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Checkout: Paying for an order. (2 requirements)\n\n',
        ]);
      });

      it('starts a task, a lead or not, with nothing when the floor keeps no capability', async () => {
        // Arrange
        const built = await office([{ ...KEPT, kept: false }]);

        // Act
        const blocks = [
          built.spec.open({ floorId: 'floor-1' }),
          built.spec.open({ floorId: 'floor-1', parentTaskId: 'task-1' }),
        ];

        // Assert
        expect(blocks).toEqual(['', '']);
      });
    });
  });

  describe('#read', () => {
    describe('happy path', () => {
      it('answers the index without a capability, and that the floor has no spec when it keeps none', async () => {
        // Arrange
        const built = await office();

        // Act
        const reads = [built.spec.read('floor-1'), built.spec.read('floor-2', ' ')];

        // Assert
        expect(reads).toEqual([
          [
            "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
              '- Checkout: Paying for an order. (2 requirements)',
            undefined,
          ],
          ['The floor has no spec yet.', undefined],
        ]);
      });

      it('answers a kept capability in full, by its id or its name in any case', async () => {
        // Arrange
        const built = await office();

        // Act
        const reads = [
          built.spec.read('floor-1', 'cap-old'),
          built.spec.read('floor-1', ' CHECKOUT '),
        ];

        // Assert
        const text =
          'Checkout\n' +
          'Paying for an order.\n' +
          'req-old Pay by card: A buyer pays with a card.\n' +
          '  scn-old When the card is valid, then the order is paid\n' +
          'req-other Refund: A buyer is refunded.\n' +
          '  scn-other When asked, then refunded';
        expect(reads).toEqual([
          [text, undefined],
          [text, undefined],
        ]);
      });
    });

    describe('error handling', () => {
      it("answers that a proposal, another floor's or an unknown capability is not there", async () => {
        // Arrange
        const built = await office([
          KEPT,
          { ...KEPT, id: 'cap-proposed', name: 'Wishlist', kept: false },
        ]);

        // Act
        const failures = [
          built.spec.read('floor-1', 'Wishlist')[1],
          built.spec.read('floor-2', 'Checkout')[1],
          built.spec.read('floor-1', 'Search')[1],
        ];

        // Assert
        expect(failures).toEqual([
          new SpecNotFoundFailure('Wishlist'),
          new SpecNotFoundFailure('Checkout'),
          new SpecNotFoundFailure('Search'),
        ]);
      });
    });
  });

  describe('#list and #kept', () => {
    describe('happy path', () => {
      it('lists the newest first, and the kept ones of a floor', async () => {
        // Arrange
        const built = await office([
          { ...KEPT, id: 'a', name: 'A', createdAt: '2026-01-01T00:00:00.000Z' },
          { ...KEPT, id: 'b', name: 'B', createdAt: '2026-03-01T00:00:00.000Z', kept: false },
          { ...KEPT, id: 'c', name: 'C', createdAt: '2026-02-01T00:00:00.000Z' },
          {
            ...KEPT,
            id: 'd',
            floorId: 'floor-2',
            name: 'D',
            createdAt: '2026-04-01T00:00:00.000Z',
          },
        ]);

        // Act
        const everything = built.spec.list().map((c) => c.id);
        const floorOne = built.spec.list('floor-1').map((c) => c.id);
        const kept = built.spec.kept('floor-1').map((c) => c.id);

        // Assert
        expect({ everything, floorOne, kept }).toEqual({
          everything: ['d', 'b', 'c', 'a'],
          floorOne: ['b', 'c', 'a'],
          kept: ['c', 'a'],
        });
      });

      it('lists what was added last first when the times are the same', async () => {
        // Arrange
        const built = await office([]);
        await built.spec.addCapability('floor-1', { name: 'First', description: '' });
        await built.spec.addCapability('floor-1', { name: 'Second', description: '' });

        // Act
        const names = built.spec.list().map((c) => c.name);

        // Assert
        expect(names).toEqual(['Second', 'First']);
      });
    });
  });

  describe('#applyChange', () => {
    const SOURCE = { kind: 'task', taskId: 'task-1', title: 'Send receipts' } as const;
    const RECEIPT = { id: 'scn-receipt', when: 'the order is paid', then: 'a receipt is sent' };
    const add = (changes: Partial<Extract<SpecDelta, { kind: 'add' }>> = {}): SpecDelta => ({
      id: 'dlt-add',
      kind: 'add',
      capability: 'Checkout',
      capabilityId: 'cap-old',
      title: 'Receipt',
      statement: 'A receipt is sent.',
      scenarios: [RECEIPT],
      ...changes,
    });
    const change = (changes: Partial<Extract<SpecDelta, { kind: 'change' }>> = {}): SpecDelta => ({
      id: 'dlt-change',
      kind: 'change',
      capabilityId: 'cap-old',
      requirementId: 'req-old',
      title: 'Pay by card or wallet',
      statement: 'A buyer pays with a card or a wallet.',
      scenarios: [
        { id: 'scn-old', when: 'the card is valid', then: 'the order is paid' },
        { id: 'scn-wallet', when: 'the wallet pays', then: 'the order is paid' },
      ],
      base: KEPT.requirements[0]!,
      ...changes,
    });
    const remove = (changes: Partial<Extract<SpecDelta, { kind: 'remove' }>> = {}): SpecDelta => ({
      id: 'dlt-remove',
      kind: 'remove',
      capabilityId: 'cap-old',
      requirementId: 'req-other',
      why: 'Refunds moved to support.',
      base: KEPT.requirements[1]!,
      ...changes,
    });
    const requirementsOf = (built: Awaited<ReturnType<typeof office>>, capabilityId: string) =>
      built.spec.list().find((capability) => capability.id === capabilityId)?.requirements;

    describe('happy path', () => {
      it('adds a requirement to the kept capability, keeping its scenarios’ ids', async () => {
        // Arrange
        const built = await office();

        // Act
        const [applied] = await built.spec.applyChange('floor-1', { deltas: [add()] }, SOURCE);

        // Assert
        expect({ applied, last: requirementsOf(built, 'cap-old')?.at(-1) }).toEqual({
          applied: { applied: ['Receipt'], skipped: [] },
          last: {
            id: 'req-1',
            title: 'Receipt',
            statement: 'A receipt is sent.',
            scenarios: [RECEIPT],
          },
        });
      });

      it('finds the capability by its name when the one it named is gone', async () => {
        // Arrange
        const built = await office();

        // Act
        const [applied] = await built.spec.applyChange(
          'floor-1',
          { deltas: [add({ capabilityId: 'cap-gone', capability: 'checkout' })] },
          SOURCE,
        );

        // Assert
        expect({ applied, count: requirementsOf(built, 'cap-old')?.length }).toEqual({
          applied: { applied: ['Receipt'], skipped: [] },
          count: 3,
        });
      });

      it('makes a new kept capability from the task, and a second add goes into it', async () => {
        // Arrange
        const built = await office();
        const delta = add({
          capabilityId: 'cap-gone',
          capability: 'Receipts',
          description: 'Telling buyers what they paid.',
        });

        // Act
        const [applied] = await built.spec.applyChange(
          'floor-1',
          {
            deltas: [
              delta,
              add({
                id: 'dlt-2',
                capabilityId: undefined,
                capability: 'Receipts',
                title: 'Resend',
                scenarios: [{ id: 'scn-resend', when: 'asked', then: 'sent again' }],
              }),
            ],
          },
          SOURCE,
        );

        // Assert
        expect({ applied, made: built.spec.list().find((c) => c.name === 'Receipts') }).toEqual({
          applied: { applied: ['Receipt', 'Resend'], skipped: [] },
          made: {
            id: 'cap-1',
            floorId: 'floor-1',
            name: 'Receipts',
            description: 'Telling buyers what they paid.',
            requirements: [
              {
                id: 'req-1',
                title: 'Receipt',
                statement: 'A receipt is sent.',
                scenarios: [RECEIPT],
              },
              {
                id: 'req-2',
                title: 'Resend',
                statement: 'A receipt is sent.',
                scenarios: [{ id: 'scn-resend', when: 'asked', then: 'sent again' }],
              },
            ],
            kept: true,
            source: SOURCE,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
        });
      });

      it('makes a new capability without a description when the delta gives none', async () => {
        // Arrange
        const built = await office();

        // Act
        await built.spec.applyChange(
          'floor-1',
          { deltas: [add({ capabilityId: undefined, capability: 'Receipts' })] },
          SOURCE,
        );

        // Assert
        expect(built.spec.list().find((c) => c.name === 'Receipts')?.description).toBe('');
      });

      it('rewrites a changed requirement, keeping its id and the scenarios’ ids', async () => {
        // Arrange
        const built = await office();

        // Act
        const [applied] = await built.spec.applyChange('floor-1', { deltas: [change()] }, SOURCE);

        // Assert
        expect({ applied, first: requirementsOf(built, 'cap-old')?.[0] }).toEqual({
          applied: { applied: ['Pay by card or wallet'], skipped: [] },
          first: {
            id: 'req-old',
            title: 'Pay by card or wallet',
            statement: 'A buyer pays with a card or a wallet.',
            scenarios: [
              { id: 'scn-old', when: 'the card is valid', then: 'the order is paid' },
              { id: 'scn-wallet', when: 'the wallet pays', then: 'the order is paid' },
            ],
          },
        });
      });

      it('removes a requirement, and one already gone counts as removed', async () => {
        // Arrange
        const built = await office();

        // Act
        const [applied] = await built.spec.applyChange(
          'floor-1',
          {
            deltas: [remove()],
            picks: { 'dlt-gone': 'apply' },
          },
          SOURCE,
        );
        const [again] = await built.spec.applyChange(
          'floor-1',
          { deltas: [remove({ id: 'dlt-gone' })], picks: { 'dlt-gone': 'apply' } },
          SOURCE,
        );

        // Assert
        expect({ applied, again, ids: requirementsOf(built, 'cap-old')?.map((r) => r.id) }).toEqual(
          {
            applied: { applied: ['Refund'], skipped: [] },
            again: { applied: ['Refund'], skipped: [] },
            ids: ['req-old'],
          },
        );
      });

      it('skips an out-of-date delta picked to skip or not picked, applies one picked to apply, and ignores a pick on a delta not out of date', async () => {
        // Arrange
        const edited = {
          ...KEPT,
          requirements: KEPT.requirements.map((r) => ({ ...r, statement: `${r.statement} Now.` })),
        };
        const built = await office([edited]);

        // Act
        const [applied] = await built.spec.applyChange(
          'floor-1',
          {
            deltas: [add(), change(), remove()],
            picks: { 'dlt-add': 'skip', 'dlt-remove': 'apply' },
          },
          SOURCE,
        );

        // Assert
        expect({ applied, ids: requirementsOf(built, 'cap-old')?.map((r) => r.id) }).toEqual({
          applied: { applied: ['Receipt', 'Refund'], skipped: ['Pay by card or wallet'] },
          ids: ['req-old', 'req-1'],
        });
      });

      it('gives a scenario a delta names twice a new id the second time', async () => {
        // Arrange
        const built = await office();
        const twice = [RECEIPT, { ...RECEIPT, when: 'the order is paid again' }];

        // Act
        await built.spec.applyChange(
          'floor-1',
          { deltas: [add({ scenarios: twice }), change({ scenarios: twice })] },
          SOURCE,
        );

        // Assert
        expect(
          requirementsOf(built, 'cap-old')?.flatMap((r) =>
            r.scenarios.map((scenario) => scenario.id),
          ),
        ).toEqual(['scn-receipt', 'scn-2', 'scn-other', 'scn-receipt', 'scn-1']);
      });

      it('finds a change out of date against an edit queued before it', async () => {
        // Arrange
        const built = await office();

        // Act
        const edit = built.spec.updateRequirement('cap-old', 'req-old', { title: 'Card payments' });
        const [applied] = await built.spec.applyChange('floor-1', { deltas: [change()] }, SOURCE);
        await edit;

        // Assert
        expect({ applied, title: requirementsOf(built, 'cap-old')?.[0]?.title }).toEqual({
          applied: { applied: [], skipped: ['Pay by card or wallet'] },
          title: 'Card payments',
        });
      });
    });

    describe('error handling', () => {
      it('skips what the spec cannot keep: a full capability, a name a proposal holds, a full floor, a gone floor', async () => {
        // Arrange
        const full = {
          ...KEPT,
          requirements: Array.from({ length: 50 }, (_, i) => ({
            ...KEPT.requirements[0]!,
            id: `req-${i}`,
          })),
        };
        const proposal = { ...KEPT, id: 'cap-proposed', name: 'Receipts', kept: false };
        const crowded = Array.from({ length: 100 }, (_, i) => ({
          ...KEPT,
          id: `cap-${i}`,
          floorId: 'floor-2',
          name: `Capability ${i}`,
        }));
        const built = await office([full, proposal, ...crowded]);

        // Act
        const results = [
          await built.spec.applyChange('floor-1', { deltas: [add()] }, SOURCE),
          await built.spec.applyChange(
            'floor-1',
            { deltas: [add({ capabilityId: 'cap-proposed', capability: 'Receipts' })] },
            SOURCE,
          ),
          await built.spec.applyChange(
            'floor-2',
            { deltas: [add({ capabilityId: undefined, capability: 'Brand new' })] },
            SOURCE,
          ),
          await built.spec.applyChange(
            'gone',
            { deltas: [add({ capabilityId: undefined, capability: 'Brand new' })] },
            SOURCE,
          ),
        ].map(([applied]) => applied);

        // Assert
        expect({ results, count: built.spec.list().length }).toEqual({
          results: Array.from({ length: 4 }, () => ({ applied: [], skipped: ['Receipt'] })),
          count: 102,
        });
      });

      it('skips a delta that does not read and a change whose requirement is gone', async () => {
        // Arrange
        const built = await office();

        // Act
        const [applied] = await built.spec.applyChange(
          'floor-1',
          {
            deltas: [
              add({ scenarios: [] }),
              change({ scenarios: [] }),
              change({ id: 'dlt-gone', requirementId: 'req-gone' }),
            ],
            picks: { 'dlt-gone': 'apply' },
          },
          SOURCE,
        );

        // Assert
        expect({ applied, spec: built.spec.list() }).toEqual({
          applied: {
            applied: [],
            skipped: ['Receipt', 'Pay by card or wallet', 'Pay by card or wallet'],
          },
          spec: [KEPT],
        });
      });

      it('answers why the spec could not be written, or its floor read', async () => {
        // Arrange
        const built = await office();
        built.specRecords.failOn('save', new StorageFailure('disk'));
        const other = await office();
        other.floors.failOn('get', new StorageFailure('floors'));

        // Act
        const [, failure] = await built.spec.applyChange('floor-1', { deltas: [add()] }, SOURCE);
        const [, floorFailure] = await other.spec.applyChange(
          'floor-1',
          { deltas: [add({ capabilityId: undefined, capability: 'Receipts' })] },
          SOURCE,
        );

        // Assert
        expect({ failure, floorFailure }).toEqual({
          failure: new StorageFailure('disk'),
          floorFailure: new StorageFailure('floors'),
        });
      });
    });
  });

  describe('#removeFloor', () => {
    describe('happy path', () => {
      it('empties the floor and leaves the others', async () => {
        // Arrange
        const built = await office([KEPT, { ...KEPT, id: 'other', floorId: 'floor-2' }]);

        // Act
        await built.spec.removeFloor('floor-1');

        // Assert
        expect(built.spec.list().map((c) => c.id)).toEqual(['other']);
      });
    });
  });
});
