import type { ScenarioMark, SpecDelta } from '@cubo/contract/kernel/Spec';
import { TestModels } from '../../../test/TestModels';
import { LEAD_ROLE } from './LeadAnswer';
import type { SpecCapability } from './SpecCapability';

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
      // Arrange
      const change = { deltas: DELTAS, marks: MARKS };

      // Act
      const text = models.specChangeText.describe(change);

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
      // Arrange
      const empty = { deltas: [], marks: [] };

      // Act
      const text = models.specChangeText.describe(empty);

      // Assert
      expect(text).toBe('No spec change.');
    });

    it("counts the change's scenarios and those verified, never a mark of a scenario it no longer has", () => {
      // Arrange
      const changes = [
        { deltas: DELTAS, marks: MARKS },
        { deltas: [], marks: [] },
      ];

      // Act
      const tallies = changes.map((change) => models.specChangeText.tally(change));

      // Assert
      expect(tallies).toEqual([
        { verified: 1, total: 3 },
        { verified: 0, total: 0 },
      ]);
    });

    it('writes the scenarios a colleague owns for their brief, and nothing when they own none', () => {
      // Arrange
      const owned = [
        { id: 'scn-2', when: 'the wallet has funds', then: 'the order is paid' },
        { id: 'scn-3', when: 'the wallet is empty', then: 'the payment is refused' },
      ];

      // Act
      const block = models.specChangeText.briefBlock(owned);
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

  describe('contradictions', () => {
    const CHECKOUT: SpecCapability = {
      id: 'cap-1',
      floorId: 'floor-1',
      name: 'Checkout',
      description: 'Paying for an order.',
      requirements: [
        BASE,
        {
          id: 'req-2',
          title: 'Receipts',
          statement: 'A paid order sends a receipt.',
          scenarios: [
            { id: 'scn-7', when: 'an order is paid', then: 'a receipt is sent' },
            { id: 'scn-8', when: 'a payment fails', then: 'no receipt is sent' },
          ],
        },
      ],
      kept: true,
      source: { kind: 'you' },
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    };
    const SCN_7 = { id: 'scn-7', when: 'an order is paid', then: 'a receipt is sent' };
    const SCN_8 = { id: 'scn-8', when: 'a payment fails', then: 'no receipt is sent' };

    describe('happy path', () => {
      it('asks the director, as themselves, whether the change contradicts the scenarios it touches', () => {
        // Arrange
        const asked = {
          lead: { name: 'Marta', instructions: 'Keep changes small.' },
          floorName: 'orders-api',
          change: '~ req-1 Pay by card or debit card',
          context: 'Checkout\nPaying for an order.',
        };

        // Act
        const instruction = models.specChangeText.contradictionInstruction(asked);

        // Assert
        expect(instruction).toBe(
          [
            `You are Marta, the lead of the floor "orders-api". ${LEAD_ROLE}`,
            'Your own way of working:\nKeep changes small.',
            "A task's lead recorded how the task will change the floor's spec:",
            '<<<',
            '~ req-1 Pay by card or debit card',
            '>>>',
            "What the floor's spec says now, in the capabilities the change touches:",
            '<<<',
            'Checkout\nPaying for an order.',
            '>>>',
            'Say whether the change contradicts a scenario of the spec that it does not itself change or remove: a ' +
              'scenario that could no longer be true once the change is built.',
            'Reply "NONE" when nothing contradicts, or at most 3 lines "CONTRADICTS <scenario id>: <why, in one short ' +
              'sentence>". Reply nothing else.',
          ].join('\n'),
        );
      });

      it('leaves out a way of working the director does not have', () => {
        // Arrange
        const asked = {
          lead: { name: 'Marta', instructions: '  ' },
          floorName: 'orders-api',
          change: 'x',
          context: 'y',
        };

        // Act
        const instruction = models.specChangeText.contradictionInstruction(asked);

        // Assert
        expect(instruction).not.toContain('Your own way of working');
      });

      it('reads the contradictions about scenarios in the context, once each', () => {
        // Arrange
        const reply = [
          'contradicts scn-7: receipts would no longer be sent',
          '  CONTRADICTS scn-7: said twice',
          'CONTRADICTS scn-8 : a failed payment would send one',
          'CONTRADICTS scn-7: again',
          'CONTRADICTS scn-8: and again',
        ].join('\n');

        // Act
        const found = models.specChangeText.parseContradiction(reply, [CHECKOUT], []);

        // Assert
        expect(found).toEqual([
          { scenario: SCN_7, why: 'receipts would no longer be sent' },
          { scenario: SCN_8, why: 'a failed payment would send one' },
        ]);
      });

      it('cuts a long reason to 300 characters', () => {
        // Arrange
        const reply = `CONTRADICTS scn-7: ${'w'.repeat(400)}`;

        // Act
        const [found] = models.specChangeText.parseContradiction(reply, [CHECKOUT], []);

        // Assert
        expect(found?.why).toBe(`${'w'.repeat(300)}…`);
      });

      it('writes the message the lead gets, each scenario with why', () => {
        // Arrange
        const found = [
          { scenario: SCN_7, why: 'receipts would stop' },
          { scenario: SCN_8, why: 'one would be sent' },
        ];

        // Act
        const message = models.specChangeText.contradictionMessage('Marta', found);

        // Assert
        expect(message).toBe(
          "[Marta, the floor director] Your intended change may contradict the floor's spec:\n" +
            '- scn-7 When an order is paid, then a receipt is sent: receipts would stop\n' +
            '- scn-8 When a payment fails, then no receipt is sent: one would be sent\n' +
            'If the change should alter those scenarios, add them to it with spec_intend; otherwise keep to them.',
        );
      });
    });

    describe('error handling', () => {
      it('reads nothing from NONE, a scenario outside the context, one the change itself changes, or a line without why', () => {
        // Arrange
        const reply = [
          'CONTRADICTS scn-1: the change rewrites it',
          'CONTRADICTS scn-99: not in the spec',
          'CONTRADICTS scn-7:',
          'scn-8 contradicts',
        ].join('\n');

        // Act
        const none = models.specChangeText.parseContradiction('NONE', [CHECKOUT], []);
        const dropped = models.specChangeText.parseContradiction(reply, [CHECKOUT], ['req-1']);

        // Assert
        expect({ none, dropped }).toEqual({ none: [], dropped: [] });
      });

      it('keeps at most three contradictions', () => {
        // Arrange
        const many: SpecCapability = {
          ...CHECKOUT,
          requirements: [
            {
              ...BASE,
              scenarios: ['a', 'b', 'c', 'd'].map((id) => ({ id, when: 'w', then: 't' })),
            },
          ],
        };

        // Act
        const found = models.specChangeText.parseContradiction(
          ['a', 'b', 'c', 'd'].map((id) => `CONTRADICTS ${id}: because`).join('\n'),
          [many],
          [],
        );

        // Assert
        expect(found.map((each) => each.scenario.id)).toEqual(['a', 'b', 'c']);
      });
    });
  });
});
