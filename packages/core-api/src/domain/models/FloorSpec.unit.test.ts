import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  MAX_CAPABILITIES,
  MAX_REQUIREMENTS,
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
} from '@cubo/contract/kernel/Spec';
import { FloorSpec } from './FloorSpec';
import { InvalidSpecFailure } from './InvalidSpecFailure';
import type { RequirementInput, SpecCapability } from './SpecCapability';

const spec = new FloorSpec();

const capability = (overrides: Partial<SpecCapability> = {}): SpecCapability => ({
  id: 'cap-1',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

const requirement = (overrides: Partial<RequirementInput> = {}): RequirementInput => ({
  title: 'Pay by card',
  statement: 'A buyer pays with a card.',
  scenarios: [{ when: 'the card is valid', then: 'the order is paid' }],
  ...overrides,
});

const longer = (max: number) => 'x'.repeat(max + 1);
let counter = 0;
const newId = () => `scn-${++counter}`;

describe('FloorSpec', () => {
  beforeEach(() => {
    counter = 0;
  });

  describe('#readCapability', () => {
    describe('happy path', () => {
      it('trims the name and the description and joins the lines of the description', () => {
        // Act
        const result = spec.readCapability(
          { name: '  Search  ', description: ' Finds\n orders. ' },
          [],
        );

        // Assert
        expect(result).toEqual([{ name: 'Search', description: 'Finds orders.' }, undefined]);
      });

      it('joins lines broken by a carriage return or a line or paragraph separator', () => {
        // Act
        const [read] = spec.readCapability(
          { name: 'Search', description: 'Finds\r\norders\rby id\u2028or name\u2029fast.' },
          [],
        );

        // Assert
        expect(read?.description).toBe('Finds orders by id or name fast.');
      });

      it('lets a capability keep its own name when the others do not have it', () => {
        // Act
        const [, failure] = spec.readCapability({ name: 'Checkout', description: '' }, [
          capability({ id: 'cap-2', name: 'Search' }),
        ]);

        // Assert
        expect(failure).toBeUndefined();
      });
    });

    describe('error handling', () => {
      it.each([
        ['name', 'nameMissing', { name: '  ', description: '' }],
        ['name', 'nameTooLong', { name: longer(CAPABILITY_NAME_MAX), description: '' }],
        [
          'description',
          'descriptionTooLong',
          { name: 'Search', description: longer(CAPABILITY_DESCRIPTION_MAX) },
        ],
      ])('refuses a %s that is missing or too long, saying why (%s)', (field, why, input) => {
        // Act
        const [, failure] = spec.readCapability(input, []);

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecFailure);
        expect({ field: failure?.field, why: failure?.why }).toEqual({ field, why });
      });

      it('refuses a name another capability of the floor has, whatever its case', () => {
        // Act
        const [, failure] = spec.readCapability({ name: ' CHECKOUT ', description: '' }, [
          capability(),
        ]);

        // Assert
        expect(failure).toEqual(
          new InvalidSpecFailure(
            'name',
            'The floor already has a capability by that name.',
            'taken',
          ),
        );
      });
    });
  });

  describe('#checkRoomForCapability', () => {
    describe('happy path', () => {
      it('has room under the limit', () => {
        // Act
        const [, failure] = spec.checkRoomForCapability([capability()]);

        // Assert
        expect(failure).toBeUndefined();
      });
    });

    describe('error handling', () => {
      it('has no room at the limit', () => {
        // Arrange
        const full = Array.from({ length: MAX_CAPABILITIES }, () => capability());

        // Act
        const [, failure] = spec.checkRoomForCapability(full);

        // Assert
        expect({ field: failure?.field, why: failure?.why }).toEqual({
          field: 'capabilities',
          why: 'tooManyCapabilities',
        });
      });
    });
  });

  describe('#checkRoomForRequirement', () => {
    describe('happy path', () => {
      it('has room under the limit', () => {
        // Act
        const [, failure] = spec.checkRoomForRequirement(capability());

        // Assert
        expect(failure).toBeUndefined();
      });
    });

    describe('error handling', () => {
      it('has no room at the limit', () => {
        // Arrange
        const full = capability({
          requirements: Array.from({ length: MAX_REQUIREMENTS }, (_, i) => ({
            id: `req-${i}`,
            title: 'T',
            statement: 'S',
            scenarios: [],
          })),
        });

        // Act
        const [, failure] = spec.checkRoomForRequirement(full);

        // Assert
        expect({ field: failure?.field, why: failure?.why }).toEqual({
          field: 'requirements',
          why: 'tooManyRequirements',
        });
      });
    });
  });

  describe('#readRequirement', () => {
    describe('happy path', () => {
      it('trims every word and gives each new scenario an id', () => {
        // Act
        const [read] = spec.readRequirement(
          requirement({
            title: ' Pay ',
            statement: ' Pays. ',
            scenarios: [
              { when: ' a ', then: ' b ' },
              { when: 'c', then: 'd' },
            ],
          }),
          [],
          newId,
        );

        // Assert
        expect(read).toEqual({
          title: 'Pay',
          statement: 'Pays.',
          scenarios: [
            { id: 'scn-1', when: 'a', then: 'b' },
            { id: 'scn-2', when: 'c', then: 'd' },
          ],
        });
      });

      it('keeps the id of a scenario it already has and mints one for the rest', () => {
        // Arrange
        const known = [{ id: 'scn-old', when: 'x', then: 'y' }];

        // Act
        const [read] = spec.readRequirement(
          requirement({
            scenarios: [
              { id: 'scn-old', when: 'x2', then: 'y2' },
              { id: 'scn-old', when: 'twice', then: 'once' },
              { id: 'scn-unknown', when: 'new', then: 'one' },
              { when: 'plain', then: 'one' },
            ],
          }),
          known,
          newId,
        );

        // Assert
        expect(read?.scenarios.map((scenario) => scenario.id)).toEqual([
          'scn-old',
          'scn-1',
          'scn-2',
          'scn-3',
        ]);
      });
    });

    describe('error handling', () => {
      const scenario = { when: 'a', then: 'b' };
      it.each([
        ['title', 'titleMissing', requirement({ title: ' ' })],
        ['title', 'titleTooLong', requirement({ title: longer(REQUIREMENT_TITLE_MAX) })],
        ['statement', 'statementMissing', requirement({ statement: ' ' })],
        [
          'statement',
          'statementTooLong',
          requirement({ statement: longer(REQUIREMENT_STATEMENT_MAX) }),
        ],
        ['scenarios', 'noScenarios', requirement({ scenarios: [] })],
        [
          'scenarios',
          'tooManyScenarios',
          requirement({ scenarios: Array(MAX_SCENARIOS + 1).fill(scenario) }),
        ],
        ['when', 'whenMissing', requirement({ scenarios: [{ when: ' ', then: 'b' }] })],
        [
          'when',
          'whenTooLong',
          requirement({ scenarios: [{ when: longer(SCENARIO_PART_MAX), then: 'b' }] }),
        ],
        ['then', 'thenMissing', requirement({ scenarios: [{ when: 'a', then: ' ' }] })],
        [
          'then',
          'thenTooLong',
          requirement({ scenarios: [{ when: 'a', then: longer(SCENARIO_PART_MAX) }] }),
        ],
      ])('refuses a %s that is missing or over its limit, saying why (%s)', (field, why, input) => {
        // Act
        const [, failure] = spec.readRequirement(input, [], newId);

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecFailure);
        expect({ field: failure?.field, why: failure?.why }).toEqual({ field, why });
      });
    });
  });

  describe('#readRequirements', () => {
    describe('happy path', () => {
      it('reads each requirement of a draft', () => {
        // Act
        const [read] = spec.readRequirements(
          [requirement(), requirement({ title: 'Refund' })],
          newId,
        );

        // Assert
        expect(read?.map((r) => [r.title, r.scenarios.map((s) => s.id)])).toEqual([
          ['Pay by card', ['scn-1']],
          ['Refund', ['scn-2']],
        ]);
      });
    });

    describe('error handling', () => {
      it('refuses more requirements than a capability has room for', () => {
        // Act
        const [, failure] = spec.readRequirements(
          Array.from({ length: MAX_REQUIREMENTS + 1 }, () => requirement()),
          newId,
        );

        // Assert
        expect({ field: failure?.field, why: failure?.why }).toEqual({
          field: 'requirements',
          why: 'tooManyRequirements',
        });
      });

      it('refuses a draft whose requirement is not valid', () => {
        // Act
        const [, failure] = spec.readRequirements(
          [requirement(), requirement({ title: '' })],
          newId,
        );

        // Assert
        expect(failure).toHaveProperty('field', 'title');
      });
    });
  });
});
