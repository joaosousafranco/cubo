import type { ScenarioMark, SpecDelta } from '@cubo/contract/kernel/Spec';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

const BASE = {
  id: 'req-1',
  title: 'Pay by card',
  statement: 'A buyer pays with a card.',
  scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
};

const DELTAS: SpecDelta[] = [
  {
    id: 'dlt-1',
    kind: 'add',
    capability: 'Checkout',
    capabilityId: 'cap-1',
    title: 'Pay by wallet',
    statement: 'A buyer pays with a wallet.',
    scenarios: [
      { id: 'scn-2', when: 'the wallet has funds', then: 'the order is paid' },
      { id: 'scn-3', when: 'the wallet is empty', then: 'the payment is refused' },
    ],
  },
  {
    id: 'dlt-2',
    kind: 'change',
    capabilityId: 'cap-1',
    requirementId: 'req-1',
    title: 'Pay by card or debit card',
    statement: 'A buyer pays with a card.',
    scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
    base: BASE,
  },
  {
    id: 'dlt-3',
    kind: 'remove',
    capabilityId: 'cap-1',
    requirementId: 'req-9',
    why: 'Cheques are gone',
    base: { ...BASE, id: 'req-9', title: 'Pay by cheque' },
  },
];

function aMark(overrides: Partial<ScenarioMark>): ScenarioMark {
  return {
    scenarioId: 'scn-2',
    outcome: 'verified',
    evidence: 'wallet.test.ts',
    by: 'Rita',
    taskId: 'task-1',
    at: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

const MARKS: ScenarioMark[] = [
  aMark({ scenarioId: 'scn-2' }),
  aMark({ scenarioId: 'scn-3', outcome: 'failed' }),
  aMark({ scenarioId: 'scn-gone' }),
];

describe('SpecChangeText', () => {
  describe('happy path', () => {
    it('describes each delta in a line, each scenario under it with its mark', () => {
      // Act
      const text = models.specChangeText.describe({ deltas: DELTAS, marks: MARKS });

      // Assert
      expect(text).toBe(
        '+ Checkout: Pay by wallet\n' +
          '  scn-2 When the wallet has funds, then the order is paid [verified]\n' +
          '  scn-3 When the wallet is empty, then the payment is refused [failed]\n' +
          '~ req-1 Pay by card or debit card\n' +
          '  scn-1 When the card is valid, then the order is paid [unmarked]\n' +
          '- req-9 Pay by cheque (Cheques are gone)',
      );
    });

    it('says a change with no deltas changes nothing in the spec', () => {
      // Act
      const text = models.specChangeText.describe({ deltas: [], marks: [] });

      // Assert
      expect(text).toBe('No spec change.');
    });

    it("counts the change's scenarios and those verified, never a mark of a scenario it no longer has", () => {
      // Act
      const tallies = [
        models.specChangeText.tally({ deltas: DELTAS, marks: MARKS }),
        models.specChangeText.tally({ deltas: [], marks: [] }),
      ];

      // Assert
      expect(tallies).toEqual([
        { verified: 1, total: 3 },
        { verified: 0, total: 0 },
      ]);
    });

    it('writes the scenarios a colleague owns for their brief, and nothing when they own none', () => {
      // Act
      const block = models.specChangeText.briefBlock([
        { id: 'scn-2', when: 'the wallet has funds', then: 'the order is paid' },
        { id: 'scn-3', when: 'the wallet is empty', then: 'the payment is refused' },
      ]);
      const none = models.specChangeText.briefBlock([]);

      // Assert
      expect({ block, none }).toEqual({
        block:
          '\n\nScenarios you own: check each and mark it with spec_verify (verified or failed, with evidence).\n' +
          '- scn-2 When the wallet has funds, then the order is paid\n' +
          '- scn-3 When the wallet is empty, then the payment is refused',
        none: '',
      });
    });
  });
});
