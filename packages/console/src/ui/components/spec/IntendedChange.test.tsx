import type {
  ScenarioMark,
  SpecChangeView,
  SpecDelta,
  SpecRequirement,
} from '@cubo/contract/kernel/Spec';
import { act, screen, within } from '@testing-library/react';

import { aCapability, aSnapshot, aSpecChange } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { IntendedChange } from './IntendedChange';

const BASE: SpecRequirement = {
  id: 'req-2',
  title: 'Refunds',
  statement: 'A refund is paid within a week.',
  scenarios: [{ id: 'scenario-8', when: 'a refund is asked', then: 'it is paid in a week' }],
};

const ADD = {
  id: 'delta-1',
  kind: 'add',
  capability: 'Checkout',
  capabilityId: 'capability-1',
  title: 'A paid order is confirmed',
  statement: 'The shopper gets a confirmation once the payment is accepted.',
  scenarios: [
    { id: 'scenario-1', when: 'the payment is accepted', then: 'the order is confirmed' },
    { id: 'scenario-2', when: 'the payment is declined', then: 'the order stays open' },
  ],
} as const satisfies SpecDelta;

const REMOVE = {
  id: 'delta-3',
  kind: 'remove',
  capabilityId: 'capability-1',
  requirementId: 'req-3',
  why: 'Coupons are gone.',
  base: { ...BASE, id: 'req-3', title: 'Coupons' },
} as const satisfies SpecDelta;

/** One of each delta: an add (two scenarios), a change of Refunds (one scenario) and a removal of Coupons. */
const EVERY_KIND: SpecChangeView = aSpecChange({
  deltas: [
    ADD,
    {
      id: 'delta-2',
      kind: 'change',
      capabilityId: 'capability-1',
      requirementId: 'req-2',
      title: 'Refunds',
      statement: 'A refund is paid within a day.',
      scenarios: [{ id: 'scenario-3', when: 'a refund is asked', then: 'it is paid in a day' }],
      base: BASE,
    },
    REMOVE,
  ],
});

const mark = (scenarioId: string, outcome: ScenarioMark['outcome']): ScenarioMark => ({
  scenarioId,
  outcome,
  evidence: `test ${scenarioId}`,
  by: 'Ada',
  taskId: 'task-1',
  at: '2026-12-11T10:00:00.000Z',
});

function renderChange(change: SpecChangeView, marks?: boolean) {
  return renderWithOffice(<IntendedChange change={change} marks={marks} />, {
    snapshot: aSnapshot({ spec: [aCapability()], specChanges: [change] }),
  });
}

/** What a delta's item says, its parts joined. */
const itemText = (name: string) => screen.getByRole('listitem', { name }).textContent;

describe('IntendedChange', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  describe('happy path', () => {
    it('shows each delta with its badge, capability, title, statement, reason and scenarios, and the tally', () => {
      // Act
      renderChange(EVERY_KIND);

      // Assert
      expect({
        added: itemText('A paid order is confirmed'),
        changed: itemText('Refunds'),
        removed: itemText('Coupons'),
        tally: screen.getByText('0 of 3 scenarios verified').tagName,
        changedAfterApproval: screen.queryByText('Changed after approval'),
        marks: screen.queryByText('Not checked yet'),
      }).toEqual({
        added: [
          'Added',
          'Checkout',
          'A paid order is confirmed',
          'The shopper gets a confirmation once the payment is accepted.',
          'When the payment is accepted Then the order is confirmed',
          'When the payment is declined Then the order stays open',
        ].join(''),
        changed: [
          'Changed',
          'Checkout',
          'Refunds',
          'A refund is paid within a week. → A refund is paid within a day.',
          'When a refund is asked Then it is paid in a day',
        ].join(''),
        removed: ['Removed', 'Checkout', 'Coupons', 'Why: Coupons are gone.'].join(''),
        tally: 'P',
        changedAfterApproval: null,
        marks: null,
      });
    });

    it('shows each scenario’s latest mark and evidence when asked to', () => {
      // Arrange
      const change = aSpecChange({
        marks: [mark('scenario-1', 'verified'), mark('scenario-2', 'failed')],
        deltas: [
          {
            ...ADD,
            scenarios: [
              { id: 'scenario-1', when: 'paid', then: 'confirmed' },
              { id: 'scenario-2', when: 'declined', then: 'open' },
              { id: 'scenario-3', when: 'refunded', then: 'closed' },
            ],
          },
        ],
      });

      // Act
      renderChange(change, true);

      // Assert
      expect({
        scenarios: within(screen.getByRole('listitem', { name: 'A paid order is confirmed' }))
          .getAllByRole('listitem')
          .map((item) => item.textContent),
        tally: screen.getByText('1 of 3 scenarios verified').tagName,
      }).toEqual({
        scenarios: [
          'When paid Then confirmedVerifiedtest scenario-1',
          'When declined Then openFailedtest scenario-2',
          'When refunded Then closedNot checked yet',
        ],
        tally: 'P',
      });
    });

    it('says when the change was replaced after its plan was approved, and counts one scenario as one', () => {
      // Arrange
      const change = aSpecChange({
        changedAfterApproval: true,
        deltas: [
          {
            ...ADD,
            scenarios: [{ id: 'scenario-1', when: 'paid', then: 'confirmed' }],
          },
        ],
      });

      // Act
      renderChange(change);

      // Assert
      expect({
        badge: screen.getByText('Changed after approval').dataset.slot,
        tally: screen.getByText('0 of 1 scenario verified').tagName,
      }).toEqual({ badge: 'badge', tally: 'P' });
    });

    it('shows a change’s statement alone when only its scenarios changed', () => {
      // Arrange
      const change = aSpecChange({
        deltas: [
          {
            id: 'delta-2',
            kind: 'change',
            capabilityId: 'capability-1',
            requirementId: 'req-2',
            title: 'Refunds',
            statement: BASE.statement,
            scenarios: [{ id: 'scenario-3', when: 'a refund is asked', then: 'it is paid' }],
            base: BASE,
          },
        ],
      });

      // Act
      renderChange(change);

      // Assert
      expect(itemText('Refunds')).toBe(
        [
          'Changed',
          'Checkout',
          'Refunds',
          'A refund is paid within a week.',
          'When a refund is asked Then it is paid',
        ].join(''),
      );
    });

    it('puts what the caller adds under each delta, and leaves the badge and tally to it', () => {
      // Arrange
      const change: SpecChangeView = { ...EVERY_KIND, changedAfterApproval: true };

      // Act
      renderWithOffice(
        <IntendedChange
          change={change}
          summary={false}
          deltaExtra={(delta) => <span>{`extra ${delta.id}`}</span>}
        />,
        { snapshot: aSnapshot({ spec: [aCapability()], specChanges: [change] }) },
      );

      // Assert
      expect({
        extra: within(screen.getByRole('listitem', { name: 'Coupons' })).getByText('extra delta-3')
          .tagName,
        extras: screen.getAllByText(/^extra delta-/).length,
        badge: screen.queryByText('Changed after approval'),
        tally: screen.queryByText(/scenarios? verified/),
      }).toEqual({ extra: 'SPAN', extras: 3, badge: null, tally: null });
    });

    it('speaks European Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderChange(
        { ...EVERY_KIND, changedAfterApproval: true, marks: [mark('scenario-1', 'verified')] },
        true,
      );

      // Assert
      expect(
        [
          'Adicionado',
          'Alterado',
          'Removido',
          'Porquê: Coupons are gone.',
          'Alterada depois da aprovação',
          'Verificado',
          '1 de 3 cenários verificados',
        ].map((text) => screen.getAllByText(text).length > 0),
      ).toEqual([true, true, true, true, true, true, true]);
      expect(screen.getAllByText('Por verificar')).toHaveLength(2);
    });
  });

  describe('error handling', () => {
    it('leaves out the capability that is gone, and the tally when no scenario is left', () => {
      // Arrange
      const change = aSpecChange({ deltas: [REMOVE] });

      // Act
      renderWithOffice(<IntendedChange change={change} />, {
        snapshot: aSnapshot({ spec: [], specChanges: [change] }),
      });

      // Assert
      expect({
        removed: itemText('Coupons'),
        tally: screen.queryByText(/scenarios? verified/),
      }).toEqual({ removed: 'RemovedCouponsWhy: Coupons are gone.', tally: null });
    });
  });
});
