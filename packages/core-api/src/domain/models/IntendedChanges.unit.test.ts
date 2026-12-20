import {
  DELTA_WHY_MAX,
  EVIDENCE_MAX,
  MAX_DELTAS,
  type ScenarioMark,
  type SpecDelta,
  type SpecRequirement,
} from '@cubo/contract/kernel/Spec';
import { FloorSpec } from './FloorSpec';
import { IntendedChanges } from './IntendedChanges';
import { InvalidSpecChangeFailure } from './InvalidSpecChangeFailure';
import { InvalidSpecFailure } from './InvalidSpecFailure';
import type { SpecCapability } from './SpecCapability';
import type { DeltaInput } from './SpecChange';

const changes = new IntendedChanges(new FloorSpec());

const PAY: SpecRequirement = {
  id: 'req-pay',
  title: 'Pay by card',
  statement: 'A buyer pays with a card.',
  scenarios: [
    { id: 'scn-valid', when: 'the card is valid', then: 'the order is paid' },
    { id: 'scn-declined', when: 'the card is declined', then: 'the buyer is told' },
  ],
};

const REFUND: SpecRequirement = {
  id: 'req-refund',
  title: 'Refund',
  statement: 'A buyer is refunded.',
  scenarios: [{ id: 'scn-refund', when: 'asked', then: 'refunded' }],
};

const CHECKOUT: SpecCapability = {
  id: 'cap-checkout',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [PAY, REFUND],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const SCENARIO = { when: 'the cart is empty', then: 'checkout is closed' };

let counters = { delta: 0, scenario: 0 };
const ids = {
  delta: () => `dlt-${++counters.delta}`,
  scenario: () => `scn-${++counters.scenario}`,
};

const read = (inputs: readonly DeltaInput[], known: SpecDelta[] = []) =>
  changes.read(inputs, [CHECKOUT], changes.scenarios(known), ids);

const failureOf = (inputs: readonly DeltaInput[]) => {
  const [, failure] = read(inputs);
  return failure;
};

const changePay = (overrides: Partial<Extract<SpecDelta, { kind: 'change' }>> = {}): SpecDelta => ({
  id: 'dlt-change',
  kind: 'change',
  capabilityId: 'cap-checkout',
  requirementId: 'req-pay',
  title: PAY.title,
  statement: 'A buyer pays with a card or a wallet.',
  scenarios: PAY.scenarios,
  base: PAY,
  ...overrides,
});

describe('IntendedChanges', () => {
  beforeEach(() => {
    counters = { delta: 0, scenario: 0 };
  });

  describe('#read', () => {
    describe('happy path', () => {
      it('adds a requirement to a kept capability named in another case', () => {
        // Act
        const result = read([
          {
            kind: 'add',
            capability: ' checkout ',
            title: 'Empty cart',
            statement: 'An empty cart cannot check out.',
            scenarios: [SCENARIO],
          },
        ]);

        // Assert
        expect(result).toEqual([
          [
            {
              id: 'dlt-1',
              kind: 'add',
              capability: 'Checkout',
              capabilityId: 'cap-checkout',
              title: 'Empty cart',
              statement: 'An empty cart cannot check out.',
              scenarios: [{ id: 'scn-1', ...SCENARIO }],
            },
          ],
          undefined,
        ]);
      });

      it('adds a requirement to a kept capability named by its id', () => {
        // Act
        const [deltas] = read([
          {
            kind: 'add',
            capability: 'cap-checkout',
            title: 'Empty cart',
            statement: 'An empty cart cannot check out.',
            scenarios: [SCENARIO],
          },
        ]);

        // Assert
        expect(deltas?.[0]).toEqual(
          expect.objectContaining({ capability: 'Checkout', capabilityId: 'cap-checkout' }),
        );
      });

      it('adds a requirement to a new capability, with its description when it has one', () => {
        // Act
        const [deltas] = read([
          {
            kind: 'add',
            capability: ' Search ',
            description: ' Find orders. ',
            title: 'By id',
            statement: 'Finds an order by its id.',
            scenarios: [SCENARIO],
          },
          {
            kind: 'add',
            capability: 'Wishlist',
            title: 'Save',
            statement: 'Saves an item.',
            scenarios: [SCENARIO],
          },
        ]);

        // Assert
        expect(deltas).toEqual([
          {
            id: 'dlt-1',
            kind: 'add',
            capability: 'Search',
            description: 'Find orders.',
            title: 'By id',
            statement: 'Finds an order by its id.',
            scenarios: [{ id: 'scn-1', ...SCENARIO }],
          },
          {
            id: 'dlt-2',
            kind: 'add',
            capability: 'Wishlist',
            title: 'Save',
            statement: 'Saves an item.',
            scenarios: [{ id: 'scn-2', ...SCENARIO }],
          },
        ]);
      });

      it('changes a requirement: keeps the scenario ids given, mints new ones and keeps the base', () => {
        // Act
        const [deltas] = read([
          {
            kind: 'change',
            requirement: 'req-pay',
            statement: 'A buyer pays with a card or a wallet.',
            scenarios: [
              { id: 'scn-valid', when: 'the card is valid', then: 'the order is paid at once' },
              { id: 'scn-unknown', when: 'a wallet is used', then: 'the order is paid' },
            ],
          },
        ]);

        // Assert
        expect(deltas).toEqual([
          {
            id: 'dlt-1',
            kind: 'change',
            capabilityId: 'cap-checkout',
            requirementId: 'req-pay',
            title: 'Pay by card',
            statement: 'A buyer pays with a card or a wallet.',
            scenarios: [
              { id: 'scn-valid', when: 'the card is valid', then: 'the order is paid at once' },
              { id: 'scn-1', when: 'a wallet is used', then: 'the order is paid' },
            ],
            base: PAY,
          },
        ]);
      });

      it('takes the scenarios a change leaves out from the requirement as it is', () => {
        // Act
        const [deltas] = read([{ kind: 'change', requirement: 'req-pay', title: 'Pay' }]);

        // Assert
        expect(deltas?.[0]).toEqual(
          expect.objectContaining({
            title: 'Pay',
            statement: PAY.statement,
            scenarios: PAY.scenarios,
          }),
        );
      });

      it('keeps the ids of the scenarios the previous change gave, once each', () => {
        // Arrange
        const previous: SpecDelta = {
          id: 'dlt-old',
          kind: 'add',
          capability: 'Search',
          title: 'By id',
          statement: 'Finds an order.',
          scenarios: [{ id: 'scn-kept', ...SCENARIO }],
        };

        // Act
        const [deltas] = read(
          [
            {
              kind: 'add',
              capability: 'Search',
              title: 'By id',
              statement: 'Finds an order by its id.',
              scenarios: [{ id: 'scn-kept', ...SCENARIO }],
            },
            {
              kind: 'add',
              capability: 'Search',
              title: 'By name',
              statement: 'Finds an order by its name.',
              scenarios: [{ id: 'scn-kept', ...SCENARIO }],
            },
          ],
          [previous],
        );

        // Assert
        expect(changes.scenarios(deltas ?? []).map((scenario) => scenario.id)).toEqual([
          'scn-kept',
          'scn-1',
        ]);
      });

      it('never keeps an id another kept requirement holds, nor one an earlier delta kept', () => {
        // Arrange
        const valid = { id: 'scn-valid', when: 'a gift card is used', then: 'the order is paid' };

        // Act
        const [deltas] = read(
          [
            {
              kind: 'add',
              capability: 'Search',
              title: 'By id',
              statement: 'Finds an order by its id.',
              scenarios: [valid],
            },
            { kind: 'change', requirement: 'req-refund', scenarios: [valid] },
            { kind: 'change', requirement: 'req-pay', title: 'Pay' },
          ],
          [changePay()],
        );

        // Assert
        expect(changes.scenarios(deltas ?? []).map((scenario) => scenario.id)).toEqual([
          'scn-1',
          'scn-2',
          'scn-valid',
          'scn-declined',
        ]);
      });

      it('removes a requirement with the reason trimmed', () => {
        // Act
        const [deltas] = read([
          { kind: 'remove', requirement: 'req-refund', why: ' No refunds. ' },
        ]);

        // Assert
        expect(deltas).toEqual([
          {
            id: 'dlt-1',
            kind: 'remove',
            capabilityId: 'cap-checkout',
            requirementId: 'req-refund',
            why: 'No refunds.',
            base: REFUND,
          },
        ]);
      });

      it('reads a change with no deltas as no change', () => {
        // Act
        const result = read([]);

        // Assert
        expect(result).toEqual([[], undefined]);
      });
    });

    describe('error handling', () => {
      it('refuses more deltas than an intended change holds', () => {
        // Arrange
        const many: DeltaInput[] = Array.from({ length: MAX_DELTAS + 1 }, (_, index) => ({
          kind: 'add',
          capability: 'Search',
          title: `Title ${index}`,
          statement: 'Finds.',
          scenarios: [SCENARIO],
        }));

        // Act
        const failure = failureOf(many);

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure(
            `An intended change has at most ${MAX_DELTAS} deltas: split the work.`,
          ),
        );
      });

      it('refuses an added requirement with no capability', () => {
        // Act
        const blank = failureOf([
          { kind: 'add', capability: ' ', title: 'T', statement: 'S', scenarios: [SCENARIO] },
        ]);
        const none = failureOf([
          { kind: 'add', title: 'T', statement: 'S', scenarios: [SCENARIO] },
        ]);

        // Assert
        const named = new InvalidSpecChangeFailure(
          "Name the capability an added requirement goes into: a kept one's id or name, or a new name.",
        );
        expect({ blank, none }).toEqual({ blank: named, none: named });
      });

      it('refuses a new capability whose name is too long, saying which field', () => {
        // Act
        const failure = failureOf([
          {
            kind: 'add',
            capability: 'x'.repeat(200),
            title: 'T',
            statement: 'S',
            scenarios: [SCENARIO],
          },
        ]);

        // Assert
        expect(failure).toEqual(expect.objectContaining({ field: 'name', why: 'nameTooLong' }));
      });

      it('refuses an added requirement without a title or scenarios', () => {
        // Act
        const noTitle = failureOf([{ kind: 'add', capability: 'Search' }]);
        const noScenarios = failureOf([
          { kind: 'add', capability: 'Search', title: 'T', statement: 'S' },
        ]);

        // Assert
        expect({ noTitle, noScenarios }).toEqual({
          noTitle: expect.objectContaining({ why: 'titleMissing' }),
          noScenarios: expect.objectContaining({ why: 'noScenarios' }),
        });
      });

      it('refuses a change or a removal that names no requirement', () => {
        // Act
        const change = failureOf([{ kind: 'change', title: 'T' }]);
        const remove = failureOf([{ kind: 'remove', requirement: ' ', why: 'Gone.' }]);

        // Assert
        expect({ change, remove }).toEqual({
          change: new InvalidSpecChangeFailure(
            'A change or a removal names the requirement by its id.',
          ),
          remove: new InvalidSpecChangeFailure(
            'A change or a removal names the requirement by its id.',
          ),
        });
      });

      it('refuses a requirement the spec does not have, naming it', () => {
        // Act
        const failure = failureOf([{ kind: 'change', requirement: 'req-none', title: 'T' }]);

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure(
            "The floor's spec has no requirement req-none: read the spec for its ids.",
          ),
        );
      });

      it("refuses a proposal's requirement, naming it: a proposal is not the spec yet", () => {
        // Arrange
        const proposal: SpecCapability = {
          ...CHECKOUT,
          id: 'cap-proposal',
          kept: false,
          requirements: [{ ...REFUND, id: 'req-proposed' }],
        };

        // Act
        const [, failure] = changes.read(
          [{ kind: 'remove', requirement: 'req-proposed', why: 'Gone.' }],
          [CHECKOUT],
          [],
          ids,
        );

        // Assert
        expect({ proposal: proposal.kept, failure }).toEqual({
          proposal: false,
          failure: new InvalidSpecChangeFailure(
            "The floor's spec has no requirement req-proposed: read the spec for its ids.",
          ),
        });
      });

      it('refuses the same requirement twice, naming it', () => {
        // Act
        const failure = failureOf([
          { kind: 'change', requirement: 'req-pay', title: 'Pay' },
          { kind: 'remove', requirement: 'req-pay', why: 'Gone.' },
        ]);

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure(
            'Requirement req-pay is in the change twice: give it one delta.',
          ),
        );
      });

      it('refuses a change that gives nothing new, naming it', () => {
        // Act
        const failure = failureOf([
          {
            kind: 'change',
            requirement: 'req-pay',
            title: ' Pay by card ',
            scenarios: PAY.scenarios.map(({ when, then }) => ({ when, then })),
          },
        ]);

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure(
            'The change to requirement req-pay changes nothing: give what changes.',
          ),
        );
      });

      it('refuses a change whose words break a limit, saying which field', () => {
        // Act
        const failure = failureOf([{ kind: 'change', requirement: 'req-pay', statement: ' ' }]);

        // Assert
        expect(failure).toEqual(expect.objectContaining({ why: 'statementMissing' }));
      });

      it('refuses a removal without a reason or with one too long, naming the requirement', () => {
        // Act
        const none = failureOf([{ kind: 'remove', requirement: 'req-refund' }]);
        const long = failureOf([
          { kind: 'remove', requirement: 'req-refund', why: 'x'.repeat(DELTA_WHY_MAX + 1) },
        ]);

        // Assert
        expect({ none, long }).toEqual({
          none: new InvalidSpecChangeFailure('Say why requirement req-refund goes.'),
          long: new InvalidSpecChangeFailure(
            `Keep why requirement req-refund goes under ${DELTA_WHY_MAX} characters.`,
          ),
        });
      });
    });
  });

  describe('#outdated', () => {
    describe('happy path', () => {
      it('finds none when every requirement is as the change found it', () => {
        // Act
        const outdated = changes.outdated(
          [
            changePay(),
            {
              id: 'dlt-add',
              kind: 'add',
              capability: 'Search',
              title: 'T',
              statement: 'S',
              scenarios: [],
            },
          ],
          [CHECKOUT],
        );

        // Assert
        expect(outdated).toEqual([]);
      });

      it('names the deltas whose requirement was edited or removed since', () => {
        // Arrange
        const edited: SpecCapability = {
          ...CHECKOUT,
          requirements: [{ ...PAY, statement: 'A buyer pays.' }],
        };
        const scenarioEdited: SpecCapability = {
          ...CHECKOUT,
          requirements: [
            { ...PAY, scenarios: [{ ...PAY.scenarios[0]!, then: 'paid' }, PAY.scenarios[1]!] },
            REFUND,
          ],
        };
        const scenarioDropped: SpecCapability = {
          ...CHECKOUT,
          requirements: [{ ...PAY, scenarios: [PAY.scenarios[0]!] }, REFUND],
        };
        const removal: SpecDelta = {
          id: 'dlt-remove',
          kind: 'remove',
          capabilityId: 'cap-checkout',
          requirementId: 'req-refund',
          why: 'Gone.',
          base: REFUND,
        };

        // Act
        const statement = changes.outdated([changePay(), removal], [edited]);
        const scenario = changes.outdated([changePay()], [scenarioEdited]);
        const dropped = changes.outdated([changePay()], [scenarioDropped]);
        const capabilityGone = changes.outdated([changePay()], []);

        // Assert
        expect({ statement, scenario, dropped, capabilityGone }).toEqual({
          statement: ['dlt-change', 'dlt-remove'],
          scenario: ['dlt-change'],
          dropped: ['dlt-change'],
          capabilityGone: ['dlt-change'],
        });
      });
    });
  });

  describe('#touched', () => {
    describe('happy path', () => {
      it('names the requirements the change changes or removes', () => {
        // Act
        const touched = changes.touched([
          changePay(),
          {
            id: 'dlt-add',
            kind: 'add',
            capability: 'Search',
            title: 'T',
            statement: 'S',
            scenarios: [],
          },
          {
            id: 'dlt-remove',
            kind: 'remove',
            capabilityId: 'cap-checkout',
            requirementId: 'req-refund',
            why: 'Gone.',
            base: REFUND,
          },
        ]);

        // Assert
        expect(touched).toEqual(['req-pay', 'req-refund']);
      });
    });
  });

  describe('marks', () => {
    const mark = (
      scenarioId: string,
      outcome: ScenarioMark['outcome'] = 'verified',
    ): ScenarioMark => ({
      scenarioId,
      outcome,
      evidence: 'test passes',
      by: 'Ada',
      taskId: 'task-2',
      at: '2026-12-20T10:00:00.000Z',
    });

    describe('happy path', () => {
      it('keeps the marks of the scenarios the change still has in the same words', () => {
        // Arrange
        const reworded = changePay({
          scenarios: [{ ...PAY.scenarios[0]!, then: 'paid at once' }, PAY.scenarios[1]!],
        });

        // Act
        const kept = changes.keptMarks(
          [mark('scn-valid'), mark('scn-declined'), mark('scn-gone')],
          [changePay()],
          [reworded],
        );

        // Assert
        expect(kept).toEqual([mark('scn-declined')]);
      });

      it('drops a mark whose scenario the previous change did not have', () => {
        // Act
        const kept = changes.keptMarks([mark('scn-valid')], [], [changePay()]);

        // Assert
        expect(kept).toEqual([]);
      });

      it("replaces a scenario's mark with the latest", () => {
        // Act
        const marks = changes.withMark(
          [mark('scn-valid'), mark('scn-declined')],
          mark('scn-valid', 'failed'),
        );

        // Assert
        expect(marks).toEqual([mark('scn-declined'), mark('scn-valid', 'failed')]);
      });

      it('reads a mark with its evidence trimmed', () => {
        // Act
        const result = changes.readMark([changePay()], {
          scenarioId: 'scn-valid',
          outcome: 'verified',
          evidence: ' pay.test passes ',
          by: 'Ada',
          taskId: 'task-2',
        });

        // Assert
        expect(result).toEqual([
          {
            scenarioId: 'scn-valid',
            outcome: 'verified',
            evidence: 'pay.test passes',
            by: 'Ada',
            taskId: 'task-2',
          },
          undefined,
        ]);
      });
    });

    describe('error handling', () => {
      const asked = { outcome: 'verified', by: 'Ada', taskId: 'task-2' } as const;

      it('refuses a scenario the change does not have, naming it', () => {
        // Act
        const [, failure] = changes.readMark([changePay()], {
          ...asked,
          scenarioId: 'scn-none',
          evidence: 'passes',
        });

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure(
            "The intended change has no scenario scn-none: read the change for its scenarios' ids.",
          ),
        );
      });

      it('refuses a mark without evidence or with too much of it', () => {
        // Act
        const [, none] = changes.readMark([changePay()], {
          ...asked,
          scenarioId: 'scn-valid',
          evidence: ' ',
        });
        const [, long] = changes.readMark([changePay()], {
          ...asked,
          scenarioId: 'scn-valid',
          evidence: 'x'.repeat(EVIDENCE_MAX + 1),
        });

        // Assert
        expect({ none, long }).toEqual({
          none: new InvalidSpecChangeFailure(
            "Give the evidence: a test's name, the end of a command's output or a screenshot's path.",
          ),
          long: new InvalidSpecChangeFailure(`Keep the evidence under ${EVIDENCE_MAX} characters.`),
        });
      });
    });
  });

  it('is built with the floor spec it reads requirements with', () => {
    // Assert
    expect(
      failureOf([{ kind: 'add', capability: 'Search', title: 'T', statement: 'S' }]),
    ).toBeInstanceOf(InvalidSpecFailure);
  });
});
