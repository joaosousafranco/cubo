import { CAPABILITY_NAME_MAX } from '@cubo/contract/kernel/Spec';
import { aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import type { SpecCapability } from '../../../domain/models/SpecCapability';
import { INDEX_MAX } from '../../../domain/models/SpecText';
import { SpecTools } from './SpecTools';

const CHECKOUT: SpecCapability = {
  id: 'cap-1',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [
    {
      id: 'req-1',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
    },
  ],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const PROPOSED: SpecCapability = {
  ...CHECKOUT,
  id: 'cap-2',
  name: 'Wishlist',
  description: 'Saving products for later.',
  requirements: [],
  kept: false,
  source: { kind: 'interview' },
};

const CHECKOUT_TEXT =
  'Checkout\n' +
  'Paying for an order.\n' +
  'req-1 Pay by card: A buyer pays with a card.\n' +
  '  scn-1 When the card is valid, then the order is paid';

async function setup(spec: SpecCapability[] = [CHECKOUT, PROPOSED]) {
  const built = testOffice({ tasks: [aTask()], spec });
  await built.journal.load();
  await built.spec.load();
  const [read] = new SpecTools(built.spec, built.journal).tools();
  return { built, read: read! };
}

describe('SpecTools', () => {
  describe('happy path', () => {
    it('answers the index of the kept capabilities without a capability, never a proposal', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, {}),
        await read.call({ taskId: 'task-1' }, { capability: '  ' }),
      ];

      // Assert
      const index = {
        text:
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
          '- Checkout: Paying for an order. (1 requirement)',
        isError: false,
      };
      expect(replies).toEqual([index, index]);
    });

    it('says the floor has no spec yet when nothing is kept', async () => {
      // Arrange
      const { read } = await setup([PROPOSED]);

      // Act
      const reply = await read.call({ taskId: 'task-1' }, {});

      // Assert
      expect(reply).toEqual({ text: 'The floor has no spec yet.', isError: false });
    });

    it('answers a kept capability in full by its name in any case, or by its id', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, { capability: 'checkout' }),
        await read.call({ taskId: 'task-1' }, { capability: 'cap-1' }),
      ];

      // Assert
      expect(replies).toEqual([
        { text: CHECKOUT_TEXT, isError: false },
        { text: CHECKOUT_TEXT, isError: false },
      ]);
    });
  });

  describe('error handling', () => {
    it('refuses a capability the spec does not keep, naming the ones it has', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, { capability: 'Search' }),
        await read.call({ taskId: 'task-1' }, { capability: 'Wishlist' }),
      ];

      // Assert
      expect(replies).toEqual([
        {
          text: 'The floor\'s spec has no capability "Search". It has: Checkout.',
          isError: true,
        },
        {
          text: 'The floor\'s spec has no capability "Wishlist". It has: Checkout.',
          isError: true,
        },
      ]);
    });

    it(`names at most ${INDEX_MAX} capabilities when it refuses one, by name, and counts the rest`, async () => {
      // Arrange
      const { read } = await setup(
        Array.from({ length: INDEX_MAX + 2 }, (_, index) => ({
          ...CHECKOUT,
          id: `cap-${index}`,
          name: `Capability ${String(index).padStart(2, '0')}`,
        })).reverse(),
      );

      // Act
      const reply = await read.call({ taskId: 'task-1' }, { capability: 'Search' });

      // Assert
      const names = Array.from(
        { length: INDEX_MAX },
        (_, index) => `Capability ${String(index).padStart(2, '0')}`,
      );
      expect(reply).toEqual({
        text: `The floor's spec has no capability "Search". It has: ${names.join(', ')} … and 2 more.`,
        isError: true,
      });
    });

    it('refuses a capability longer than a name can be', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const reply = await read.call(
        { taskId: 'task-1' },
        { capability: 'c'.repeat(CAPABILITY_NAME_MAX + 1) },
      );

      // Assert
      expect(reply).toEqual({ text: expect.stringContaining('Invalid input'), isError: true });
    });

    it('refuses a capability when the floor keeps none', async () => {
      // Arrange
      const { read } = await setup([]);

      // Act
      const reply = await read.call({ taskId: 'task-1' }, { capability: 'Search' });

      // Assert
      expect(reply).toEqual({
        text: 'The floor\'s spec has no capability "Search": it has none yet.',
        isError: true,
      });
    });

    it('refuses for a task that is gone', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const reply = await read.call({ taskId: 'gone' }, {});

      // Assert
      expect(reply).toEqual({ text: 'This task is gone.', isError: true });
    });
  });
});
