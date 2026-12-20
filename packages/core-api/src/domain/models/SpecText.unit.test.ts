import type { SpecCapability } from './SpecCapability';
import { INDEX_MAX, SpecText } from './SpecText';

function aCapability(overrides: Partial<SpecCapability> = {}): SpecCapability {
  return {
    id: 'cap-1',
    floorId: 'floor-1',
    name: 'Checkout',
    description: 'Paying for an order.',
    requirements: [
      {
        id: 'req-1',
        title: 'Pay by card',
        statement: 'A buyer pays with a card.',
        scenarios: [
          { id: 'scn-1', when: 'the card is valid', then: 'the order is paid' },
          { id: 'scn-2', when: 'the card is declined', then: 'the order waits' },
        ],
      },
      { id: 'req-2', title: 'Refund', statement: 'A buyer is refunded.', scenarios: [] },
    ],
    kept: true,
    source: { kind: 'you' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('SpecText', () => {
  const text = new SpecText();

  describe('#indexBlock', () => {
    describe('happy path', () => {
      it('names each capability with its description and how many requirements it has', () => {
        // Arrange
        const capabilities = [
          aCapability(),
          aCapability({
            id: 'cap-2',
            name: 'Search',
            description: 'Finding products.',
            requirements: [],
          }),
        ];

        // Act
        const block = text.indexBlock(capabilities);

        // Assert
        expect(block).toBe(
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Checkout: Paying for an order. (2 requirements)\n' +
            '- Search: Finding products. (0 requirements)\n\n',
        );
      });

      it(`names at most ${INDEX_MAX} capabilities and counts the rest`, () => {
        // Arrange
        const capabilities = Array.from({ length: INDEX_MAX + 3 }, (_, index) =>
          aCapability({
            id: `cap-${index}`,
            name: `Capability ${String(index).padStart(2, '0')}`,
            requirements: [],
          }),
        ).reverse();

        // Act
        const lines = text.indexBlock(capabilities).trimEnd().split('\n');

        // Assert
        expect(lines).toHaveLength(INDEX_MAX + 2);
        expect(lines[INDEX_MAX]).toBe(
          `- Capability ${INDEX_MAX - 1}: Paying for an order. (0 requirements)`,
        );
        expect(lines[INDEX_MAX + 1]).toBe('- … and 3 more');
      });

      it('names them by name in any case, says one requirement as one, and leaves out an empty description', () => {
        // Arrange
        const one = aCapability().requirements.slice(0, 1);
        const capabilities = [
          aCapability({ id: 'cap-1', name: 'Search', description: '', requirements: one }),
          aCapability({ id: 'cap-2', name: 'checkout', description: 'Paying.', requirements: [] }),
          aCapability({ id: 'cap-3', name: 'Basket', description: 'Holding.', requirements: one }),
        ];

        // Act
        const block = text.indexBlock(capabilities);

        // Assert
        expect(block.trimEnd().split('\n').slice(1)).toEqual([
          '- Basket: Holding. (1 requirement)',
          '- checkout: Paying. (0 requirements)',
          '- Search (1 requirement)',
        ]);
      });

      it(`names exactly ${INDEX_MAX} capabilities without counting more`, () => {
        // Arrange
        const capabilities = Array.from({ length: INDEX_MAX }, (_, index) =>
          aCapability({ id: `cap-${index}`, name: `Capability ${index}` }),
        );

        // Act
        const block = text.indexBlock(capabilities);

        // Assert
        expect(block).not.toContain('more');
      });

      it('is empty without capabilities', () => {
        // Act
        const block = text.indexBlock([]);

        // Assert
        expect(block).toBe('');
      });
    });
  });

  describe('#capabilityText', () => {
    describe('happy path', () => {
      it('writes the name, the description, and each requirement with its scenarios', () => {
        // Act
        const written = text.capabilityText(aCapability());

        // Assert
        expect(written).toBe(
          'Checkout\n' +
            'Paying for an order.\n' +
            'req-1 Pay by card: A buyer pays with a card.\n' +
            '  scn-1 When the card is valid, then the order is paid\n' +
            '  scn-2 When the card is declined, then the order waits\n' +
            'req-2 Refund: A buyer is refunded.',
        );
      });
    });
  });
});
