import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  MAX_CAPABILITIES,
} from '@cubo/contract/kernel/Spec';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aCapability, aFloor, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import i18n from '../../i18n/i18n';
import { RulesSection } from './RulesSection';

const CHECKOUT = aCapability();
const ACCOUNTS = aCapability({
  id: 'accounts',
  name: 'Accounts',
  description: '',
  source: { kind: 'interview' },
});
const REFUNDS = aCapability({
  id: 'refunds',
  name: 'Refunds',
  description: 'Gives the money back.',
  kept: false,
  source: { kind: 'task', taskId: 'task-1', title: 'Add refunds' },
});
const ELSEWHERE = aCapability({ id: 'elsewhere', floorId: 'floor-2', name: 'Another floor' });

function renderSpec(
  overrides: Partial<OfficeSnapshot> = {},
  client = new FakeOfficeClient(),
  route = '/library?tab=rules&rules=spec',
) {
  const snapshot = aSnapshot({ spec: [REFUNDS, CHECKOUT, ACCOUNTS, ELSEWHERE], ...overrides });
  const floor = new OfficeSelectors(new TaskStates()).floorById(snapshot, 'floor-1') ?? aFloor();
  return {
    ...renderWithOffice(<RulesSection floor={floor} />, {
      client,
      snapshot,
      route,
      path: '/library',
    }),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const tabs = () => screen.getByRole('radiogroup', { name: 'Rules sections' });

describe('SpecTab', () => {
  describe('happy path', () => {
    it('shows the proposals first, then the kept capabilities by name, with the proposals counted on the tab', () => {
      // Arrange
      const names = (region: string) =>
        within(screen.getByRole('region', { name: region }))
          .getAllByRole('listitem')
          .map((item) => item.getAttribute('aria-label'))
          .filter(Boolean);

      // Act
      renderSpec();

      // Assert
      expect({
        tab: within(tabs()).getByRole('radio', { name: 'Spec1' }).getAttribute('aria-checked'),
        sections: screen
          .getAllByRole('heading', { level: 2 })
          .map((heading) => heading.textContent),
        proposals: names('Proposed'),
        kept: names('Capabilities'),
        refunds: screen.getByRole('listitem', { name: 'Refunds' }).textContent,
        accounts: screen.getByRole('listitem', { name: 'Accounts' }).textContent,
        checkout: screen.getByRole('listitem', { name: 'Checkout' }).textContent,
        elsewhere: screen.queryByText('Another floor'),
      }).toEqual({
        tab: 'true',
        sections: ['Proposed', 'Capabilities'],
        proposals: ['Refunds'],
        kept: ['Accounts', 'Checkout'],
        refunds:
          'RefundsGives the money back.From Add refundsNo requirements yet.Add a requirementKeep',
        accounts: 'AccountsFound by the interviewNo requirements yet.Add a requirement',
        checkout:
          'CheckoutTurns a cart into a paid order.Written by youNo requirements yet.Add a requirement',
        elsewhere: null,
      });
    });

    it('explains what the spec is when the floor has none, and opens from the tabs', async () => {
      // Arrange
      const { user } = renderSpec({ spec: [] }, new FakeOfficeClient(), '/library?tab=rules');

      // Act
      await user.click(within(tabs()).getByRole('radio', { name: 'Spec' }));

      // Assert
      expect({
        location: locationSpy.current,
        empty: screen.getByText(/This floor has no spec yet/).textContent,
        add: screen.getAllByRole('button', { name: 'Add a capability' }).length,
      }).toEqual({
        location: '/library?tab=rules&rules=spec',
        empty:
          'This floor has no spec yet. The spec says what this floor’s product does: its capabilities, the requirements of each and the when/then scenarios that show them. It is kept in the office’s data and every new task here reads it.',
        add: 1,
      });
    });

    it('adds a capability within the limits and closes the form', async () => {
      // Arrange
      const { user, client } = renderSpec({ spec: [] });
      await user.click(screen.getByRole('button', { name: 'Add a capability' }));
      const form = screen.getByRole('form', { name: 'Add a capability' });
      const name = within(form).getByRole('textbox', { name: 'Name' });
      const description = within(form).getByRole('textbox', { name: 'What it does' });

      // Act
      await user.type(name, ' Search ');
      await user.type(description, 'Finds products by name.');
      const limits = [name.getAttribute('maxLength'), description.getAttribute('maxLength')];
      await user.click(within(form).getByRole('button', { name: 'Save' }));

      // Assert
      expect({ limits, sent: sent(client), form: screen.queryByRole('form') }).toEqual({
        limits: [String(CAPABILITY_NAME_MAX), String(CAPABILITY_DESCRIPTION_MAX)],
        sent: [
          [
            'spec.addCapability',
            { floorId: 'floor-1', name: 'Search', description: 'Finds products by name.' },
          ],
        ],
        form: null,
      });
    });

    it('adds no more capabilities once the floor has the most it may', () => {
      // Arrange
      const many = Array.from({ length: MAX_CAPABILITIES }, (_, index) =>
        aCapability({ id: `capability-${index}`, name: `Capability ${index}` }),
      );

      // Act
      renderSpec({ spec: many });

      // Assert
      expect(
        screen.getByRole('button', { name: 'Add a capability' }).hasAttribute('disabled'),
      ).toBe(true);
    });

    it('says it in Portuguese', async () => {
      // Arrange
      renderSpec({ spec: [REFUNDS] });

      // Act
      await act(() => i18n.changeLanguage('pt-PT'));
      const text = {
        tab: screen.getByRole('radio', { name: 'Especificação1' }).textContent,
        card: screen.getByRole('listitem', { name: 'Refunds' }).textContent,
      };
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(text).toEqual({
        tab: 'Especificação1',
        card: 'RefundsGives the money back.De Add refundsAinda sem requisitos.Adicionar um requisitoGuardar',
      });
    });
  });

  describe('error handling', () => {
    it('shows why a capability was refused in the form, keeps it open, and closes it on cancel', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['spec.addCapability'] = Fail(
        new OfficeFailure({ name: 'InvalidSpecFailure', message: 'That name is taken.' }),
      );
      const { user } = renderSpec({}, client);
      await user.click(screen.getByRole('button', { name: 'Add a capability' }));
      const form = screen.getByRole('form', { name: 'Add a capability' });
      await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Checkout');

      // Act
      await user.click(within(form).getByRole('button', { name: 'Save' }));
      const refused = {
        alert: within(form).getByRole('alert').textContent,
        save: within(form).getByRole('button', { name: 'Save' }).hasAttribute('disabled'),
      };
      await user.click(within(form).getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Add a capability' }));

      // Assert
      expect({ refused, alert: screen.queryByRole('alert') }).toEqual({
        refused: { alert: 'That name is taken.', save: false },
        alert: null,
      });
    });
  });
});
