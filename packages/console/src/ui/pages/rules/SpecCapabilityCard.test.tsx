import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import {
  MAX_REQUIREMENTS,
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
  type SpecRequirement,
} from '@cubo/contract/kernel/Spec';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aCapability, aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { RulesSection } from './RulesSection';

const CONFIRMED: SpecRequirement = {
  id: 'confirmed',
  title: 'A paid order is confirmed',
  statement: 'The shopper gets a confirmation once the payment is accepted.',
  scenarios: [
    { id: 'accepted', when: 'the payment is accepted', then: 'the order is confirmed' },
    { id: 'declined', when: 'the payment is declined', then: 'the cart stays as it was' },
  ],
};
const BARE: SpecRequirement = {
  id: 'bare',
  title: 'Totals are in cents',
  statement: 'Every total is kept in cents.',
  scenarios: [],
};
const CHECKOUT = aCapability({ requirements: [CONFIRMED, BARE] });
const REFUNDS = aCapability({
  id: 'refunds',
  name: 'Refunds',
  description: 'Gives the money back.',
  kept: false,
  source: { kind: 'task', taskId: 'task-1', title: 'Add refunds' },
});

function renderSpec(overrides: Partial<OfficeSnapshot> = {}, client = new FakeOfficeClient()) {
  const snapshot = aSnapshot({ spec: [REFUNDS, CHECKOUT], ...overrides });
  const floor = new OfficeSelectors(new TaskStates()).floorById(snapshot, 'floor-1') ?? aFloor();
  return {
    ...renderWithOffice(<RulesSection floor={floor} />, {
      client,
      snapshot,
      route: '/library?tab=rules&rules=spec',
      path: '/library',
    }),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const item = (name: string) => screen.getByRole('listitem', { name });

const scenario = (form: HTMLElement, n: number) =>
  within(within(form).getByRole('group', { name: `Scenario ${n}` }));

describe('SpecCapabilityCard', () => {
  describe('happy path', () => {
    it('shows each requirement with its when/then scenarios', () => {
      // Arrange
      const requirements = () =>
        within(item('Checkout'))
          .getAllByRole('listitem')
          .filter((each) => each.getAttribute('aria-label'))
          .map((each) => each.textContent);

      // Act
      renderSpec();

      // Assert
      expect(requirements()).toEqual([
        'A paid order is confirmedThe shopper gets a confirmation once the payment is accepted.When the payment is accepted Then the order is confirmedWhen the payment is declined Then the cart stays as it was',
        'Totals are in centsEvery total is kept in cents.',
      ]);
    });

    it('adds a requirement with two scenarios, leaving out a blank row, within the limits', async () => {
      // Arrange
      const { user, client } = renderSpec({ spec: [REFUNDS] });
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Add a requirement' }));
      const form = screen.getByRole('form', { name: 'Add a requirement' });
      const title = within(form).getByRole('textbox', { name: 'Title' });
      const statement = within(form).getByRole('textbox', { name: 'What must be true' });

      // Act
      await user.type(title, 'A refund returns the money');
      await user.type(statement, 'The shopper is paid back in full.');
      await user.type(scenario(form, 1).getByRole('textbox', { name: 'When' }), 'a refund is made');
      await user.type(
        scenario(form, 1).getByRole('textbox', { name: 'Then' }),
        'the money is back',
      );
      await user.click(within(form).getByRole('button', { name: 'Add a scenario' }));
      await user.type(scenario(form, 2).getByRole('textbox', { name: 'When' }), 'it is refused');
      await user.type(scenario(form, 2).getByRole('textbox', { name: 'Then' }), 'nothing moves');
      await user.click(within(form).getByRole('button', { name: 'Add a scenario' }));
      const limits = [
        title.getAttribute('maxLength'),
        statement.getAttribute('maxLength'),
        scenario(form, 1).getByRole('textbox', { name: 'When' }).getAttribute('maxLength'),
        scenario(form, 1).getByRole('textbox', { name: 'Then' }).getAttribute('maxLength'),
      ];
      await user.click(within(form).getByRole('button', { name: 'Save' }));

      // Assert
      expect({ limits, sent: sent(client), form: screen.queryByRole('form') }).toEqual({
        limits: [
          String(REQUIREMENT_TITLE_MAX),
          String(REQUIREMENT_STATEMENT_MAX),
          String(SCENARIO_PART_MAX),
          String(SCENARIO_PART_MAX),
        ],
        sent: [
          [
            'spec.addRequirement',
            {
              capabilityId: 'refunds',
              title: 'A refund returns the money',
              statement: 'The shopper is paid back in full.',
              scenarios: [
                { when: 'a refund is made', then: 'the money is back' },
                { when: 'it is refused', then: 'nothing moves' },
              ],
            },
          ],
        ],
        form: null,
      });
    });

    it('edits a requirement, keeping the ids of the scenarios it keeps', async () => {
      // Arrange
      const { user, client } = renderSpec();
      await user.click(
        within(item('A paid order is confirmed')).getByRole('button', {
          name: 'Edit the requirement',
        }),
      );
      const form = screen.getByRole('form', { name: 'Edit the requirement' });

      // Act
      const when = scenario(form, 1).getByRole('textbox', { name: 'When' });
      await user.clear(when);
      await user.type(when, 'the card is accepted');
      await user.click(scenario(form, 2).getByRole('button', { name: 'Remove scenario 2' }));
      await user.click(within(form).getByRole('button', { name: 'Add a scenario' }));
      await user.type(scenario(form, 2).getByRole('textbox', { name: 'When' }), 'it times out');
      await user.type(scenario(form, 2).getByRole('textbox', { name: 'Then' }), 'it is retried');
      await user.click(within(form).getByRole('button', { name: 'Save' }));

      // Assert
      expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
        sent: [
          [
            'spec.updateRequirement',
            {
              capabilityId: 'capability-1',
              requirementId: 'confirmed',
              title: 'A paid order is confirmed',
              statement: 'The shopper gets a confirmation once the payment is accepted.',
              scenarios: [
                { id: 'accepted', when: 'the card is accepted', then: 'the order is confirmed' },
                { when: 'it times out', then: 'it is retried' },
              ],
            },
          ],
        ],
        form: null,
      });
    });

    it('adds no more scenarios or requirements than a requirement and a capability may have', async () => {
      // Arrange
      const full = aCapability({
        requirements: Array.from({ length: MAX_REQUIREMENTS }, (_, index) => ({
          ...BARE,
          id: `requirement-${index}`,
          title: `Requirement ${index}`,
          scenarios: Array.from({ length: MAX_SCENARIOS }, (__, n) => ({
            id: `scenario-${n}`,
            when: `when ${n}`,
            then: `then ${n}`,
          })),
        })),
      });
      const { user } = renderSpec({ spec: [full] });

      // Act
      await user.click(
        within(item('Requirement 0')).getByRole('button', { name: 'Edit the requirement' }),
      );
      const form = screen.getByRole('form', { name: 'Edit the requirement' });

      // Assert
      expect({
        scenario: within(form)
          .getByRole('button', { name: 'Add a scenario' })
          .hasAttribute('disabled'),
        requirement: within(item('Checkout'))
          .getByRole('button', { name: 'Add a requirement' })
          .hasAttribute('disabled'),
      }).toEqual({ scenario: true, requirement: true });
    });

    it('edits a capability and leaves a requirement as it was on cancel', async () => {
      // Arrange
      const { user, client } = renderSpec();
      await user.click(
        within(item('Checkout')).getByRole('button', { name: 'Edit the capability' }),
      );
      const form = screen.getByRole('form', { name: 'Edit the capability' });
      const name = within(form).getByRole('textbox', { name: 'Name' });

      // Act
      await user.clear(name);
      await user.type(name, 'Paying');
      await user.click(within(form).getByRole('button', { name: 'Save' }));
      await user.click(
        within(item('Totals are in cents')).getByRole('button', { name: 'Edit the requirement' }),
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(within(item('Checkout')).getByRole('button', { name: 'Add a requirement' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      // Assert
      expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
        sent: [
          [
            'spec.updateCapability',
            {
              capabilityId: 'capability-1',
              name: 'Paying',
              description: 'Turns a cart into a paid order.',
            },
          ],
        ],
        form: null,
      });
    });

    it('asks before removing a requirement or a kept capability', async () => {
      // Arrange
      const { user, client } = renderSpec();
      const requirement = () => within(item('Totals are in cents'));

      // Act
      await user.click(requirement().getByRole('button', { name: 'Remove the requirement' }));
      const askedRequirement = requirement().getByText(/New tasks stop reading it/).textContent;
      await user.click(requirement().getByRole('button', { name: 'Cancel' }));
      const sentAfterCancel = sent(client).length;
      await user.click(requirement().getByRole('button', { name: 'Remove the requirement' }));
      await user.click(requirement().getByRole('button', { name: 'Remove' }));
      await user.click(
        within(item('Checkout')).getByRole('button', { name: 'Remove the capability' }),
      );
      const asked = within(item('Checkout')).getByText(/New tasks stop reading it/).textContent;
      await user.click(within(item('Checkout')).getByRole('button', { name: 'Cancel' }));
      await user.click(
        within(item('Checkout')).getByRole('button', { name: 'Remove the capability' }),
      );
      await user.click(within(item('Checkout')).getByRole('button', { name: 'Remove' }));

      // Assert
      expect({ askedRequirement, sentAfterCancel, asked, sent: sent(client) }).toEqual({
        askedRequirement: 'Remove this requirement and its scenarios? New tasks stop reading it.',
        sentAfterCancel: 0,
        asked: 'Remove this capability and its requirements? New tasks stop reading it.',
        sent: [
          ['spec.removeRequirement', { capabilityId: 'capability-1', requirementId: 'bare' }],
          ['spec.removeCapability', { capabilityId: 'capability-1' }],
        ],
      });
    });

    it('gives the fields of two requirement forms open at once their own ids', async () => {
      // Arrange
      const { user } = renderSpec();

      // Act
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Add a requirement' }));
      await user.click(within(item('Checkout')).getByRole('button', { name: 'Add a requirement' }));

      // Assert
      const titles = screen
        .getAllByRole('form', { name: 'Add a requirement' })
        .map((form) => within(form).getByRole('textbox', { name: 'Title' }).id);
      expect(new Set(titles).size).toBe(2);
    });

    it('keeps a proposal, and drops one at once', async () => {
      // Arrange
      const { user, client } = renderSpec();

      // Act
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Keep' }));
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Drop' }));

      // Assert
      expect(sent(client)).toEqual([
        ['spec.keep', { capabilityId: 'refunds' }],
        ['spec.removeCapability', { capabilityId: 'refunds' }],
      ]);
    });
  });

  describe('error handling', () => {
    it('shows a refused keep on its capability, and clears it once one goes through', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['spec.keep'] = Fail(
        new OfficeFailure({ name: 'SpecNotFoundFailure', capabilityId: 'refunds' }),
      );
      const { user } = renderSpec({}, client);

      // Act
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Keep' }));
      const refused = within(item('Refunds')).getByRole('alert').textContent;
      delete client.commandResults['spec.keep'];
      await user.click(within(item('Refunds')).getByRole('button', { name: 'Keep' }));

      // Assert
      expect({ refused, after: screen.queryByRole('alert') }).toEqual({
        refused: 'That part of the spec is gone.',
        after: null,
      });
    });

    it('shows a refused requirement in its form and keeps the form open, apart from a refused removal', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['spec.updateRequirement'] = Fail(
        new OfficeFailure({ name: 'InvalidSpecFailure', message: 'A scenario needs a then.' }),
      );
      client.commandResults['spec.updateCapability'] = Fail(
        new OfficeFailure({ name: 'InvalidSpecFailure', message: 'That name is taken.' }),
      );
      client.commandResults['spec.removeRequirement'] = Fail(
        new OfficeFailure({ name: 'SpecNotFoundFailure', capabilityId: 'capability-1' }),
      );
      const { user } = renderSpec({}, client);

      // Act
      await user.click(
        within(item('Totals are in cents')).getByRole('button', {
          name: 'Remove the requirement',
        }),
      );
      await user.click(within(item('Totals are in cents')).getByRole('button', { name: 'Remove' }));
      const removal = within(item('Totals are in cents')).getByRole('alert').textContent;
      await user.click(
        within(item('Totals are in cents')).getByRole('button', { name: 'Edit the requirement' }),
      );
      const editAfterRemoval = within(
        screen.getByRole('form', { name: 'Edit the requirement' }),
      ).queryByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(
        within(item('A paid order is confirmed')).getByRole('button', {
          name: 'Edit the requirement',
        }),
      );
      const requirementForm = screen.getByRole('form', { name: 'Edit the requirement' });
      await user.click(within(requirementForm).getByRole('button', { name: 'Save' }));
      const requirement = within(requirementForm).getByRole('alert').textContent;
      await user.click(
        within(item('Checkout')).getByRole('button', { name: 'Edit the capability' }),
      );
      const capabilityForm = screen.getByRole('form', { name: 'Edit the capability' });
      await user.click(within(capabilityForm).getByRole('button', { name: 'Save' }));
      const capability = within(capabilityForm).getByRole('alert').textContent;

      // Assert
      expect({ removal, editAfterRemoval, requirement, capability }).toEqual({
        removal: 'That part of the spec is gone.',
        editAfterRemoval: null,
        requirement: 'A scenario needs a then.',
        capability: 'That name is taken.',
      });
    });
  });
});
