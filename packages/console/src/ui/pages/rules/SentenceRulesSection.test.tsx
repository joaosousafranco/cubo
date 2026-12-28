import type { OfficeSnapshot, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aHarness, aRule, aSnapshot } from '../../../../test/fixtures';
import { eventually, flushPromises } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { RulesSection } from './RulesSection';

const EMAIL = 'Ask me before sending an email to anyone outside the team';

function aSentence(overrides: Partial<RuleView> = {}): RuleView {
  return aRule({
    id: 's1',
    kind: 'sentence',
    title: EMAIL,
    text: EMAIL,
    outcome: 'ask',
    floorId: 'floor-1',
    ...overrides,
  });
}

function renderRules(overrides: Partial<OfficeSnapshot> = {}, client = new FakeOfficeClient()) {
  return renderWithOffice(<RulesSection floor={aFloor()} />, {
    client,
    snapshot: aSnapshot({ sentenceRules: true, ...overrides }),
    route: '/library?tab=rules',
    path: '/library',
  });
}

const section = (name = 'Rules in your own words') => screen.getByRole('region', { name });
const input = () => screen.getByRole('textbox', { name: 'Rule' });
const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('rules in your own words, from an example', () => {
  it.each([
    ['Block deleting folders outside the task folder', 'Block', 'Ask me'],
    ['Ask me before anything that spends money', 'Ask me', 'Block'],
  ])('picks what “%s” says it does', async (example, outcome, before) => {
    // Arrange
    const { user } = renderRules();
    const picker = () => screen.getByRole('radiogroup', { name: 'What the rule does' });
    await user.click(within(picker()).getByRole('radio', { name: before }));

    // Act
    await user.click(screen.getByRole('button', { name: example }));

    // Assert
    expect(within(picker()).getByRole('radio', { name: outcome })).toBeChecked();
  });
});

describe('rules in your own words', () => {
  describe('Render', () => {
    it('says what they are, that they are no security boundary, and that there are none yet', () => {
      // Act
      renderRules();

      // Assert
      expect(section()).toHaveTextContent('A model can be talked round');
      expect(section()).toHaveTextContent('not a security boundary');
      expect(section()).toHaveTextContent('No rules yet. The run mode decides alone.');
      expect(within(section()).queryByRole('note')).not.toBeInTheDocument();
    });

    it('comes above the limits', () => {
      // Act
      renderRules();

      // Assert
      const headings = screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent);
      expect(headings.slice(0, 2)).toEqual(['Rules in your own words', 'Limits · enforced']);
    });

    it('says so when a harness does not ask before some actions', () => {
      // Act
      renderRules({ harnesses: [aHarness({ modeMap: {} })] });

      // Assert
      expect(within(section()).getByRole('note')).toHaveTextContent(
        'Your harness doesn’t ask before some actions in this run mode',
      );
    });

    it('names a rule’s controls with no quotation mark of its own', () => {
      // Act
      renderRules({ rules: [aSentence({ text: 'Ask before “this” goes out' })] });

      // Assert
      expect(
        screen.getByRole('switch', { name: "Ask before 'this' goes out is on" }),
      ).toBeInTheDocument();
    });

    it('shows a rule as written, on one line in quotes, with what hides in it written out', () => {
      // Act
      renderRules({ rules: [aSentence({ text: 'Ask before **that**\nhappens\u202E now' })] });

      // Assert
      expect(within(section()).getByRole('listitem')).toHaveTextContent(
        '“Ask before **that** ⏎ happens\\u202e now”',
      );
      expect(within(section()).queryByRole('link')).not.toBeInTheDocument();
    });

    it('takes a kept rule with no outcome, and a proposed one, for one that asks', () => {
      // Act
      renderRules({
        rules: [
          aSentence({ outcome: undefined }),
          aSentence({ id: 's2', suggested: true, outcome: undefined }),
        ],
      });

      // Assert
      const picker = screen.getByRole('radiogroup', { name: `What “${EMAIL}” does` });
      expect(within(picker).getByRole('radio', { name: 'Ask me' })).toBeChecked();
      expect(screen.getByRole('list', { name: /Suggested|Proposed/ })).toHaveTextContent(
        `Ask me: “${EMAIL}”`,
      );
    });

    it('shows a proposed one among the proposals, with what it would do', () => {
      // Act
      renderRules({ rules: [aSentence({ suggested: true, outcome: 'block' })] });

      // Assert
      expect(screen.getByRole('list', { name: /Suggested|Proposed/ })).toHaveTextContent(
        `Block: “${EMAIL}”`,
      );
    });

    it('is in Portuguese: labels, examples, outcomes and errors', async () => {
      // Arrange
      const { user } = renderRules({ harnesses: [aHarness({ modeMap: {} })] });
      await act(() => i18n.changeLanguage('pt-PT'));
      const portuguese = section('Regras nas suas palavras');

      // Act
      await user.type(within(portuguese).getByRole('textbox', { name: 'Regra' }), 'email');
      await user.click(within(portuguese).getByRole('button', { name: 'Adicionar' }));

      // Assert
      expect(portuguese).toHaveTextContent('não uma barreira de segurança');
      expect(portuguese).toHaveTextContent('Ainda não há regras');
      expect(within(portuguese).getByRole('note')).toHaveTextContent('não pergunta antes');
      expect(within(portuguese).getByRole('radio', { name: 'Perguntar-me' })).toBeChecked();
      expect(within(portuguese).getByRole('radio', { name: 'Bloquear' })).not.toBeChecked();
      expect(
        within(portuguese).getByRole('button', { name: /enviar um email/ }),
      ).toBeInTheDocument();
      expect(within(portuguese).getByRole('alert')).toHaveTextContent(
        'Escreva a regra como uma frase completa.',
      );
    });
  });

  describe('Behavior', () => {
    it('adds a rule of this floor that asks, and empties the input', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules({}, client);

      // Act
      await user.type(input(), `  ${EMAIL}  `);
      await user.click(screen.getByRole('button', { name: 'Add' }));
      await flushPromises();

      // Assert
      expect(sent(client)).toEqual([
        [
          'rules.add',
          { kind: 'sentence', title: '', text: EMAIL, outcome: 'ask', floorId: 'floor-1' },
        ],
      ]);
      expect(input()).toHaveValue('');
    });

    it('adds one that blocks, for every floor and one agent type, by keyboard', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules({}, client);
      const form = screen.getByRole('form', { name: 'Add a rule in your own words' });
      await user.click(within(form).getByRole('radio', { name: 'Block' }));
      // Pressing the chosen one again leaves it chosen.
      await user.click(within(form).getByRole('radio', { name: 'Block' }));
      await user.selectOptions(within(form).getByLabelText('Floor'), 'every');
      await user.selectOptions(within(form).getByLabelText('Agent type'), 'software-engineer');

      // Act
      await user.type(input(), `${EMAIL}{Enter}`);
      await flushPromises();

      // Assert
      expect(sent(client)).toEqual([
        [
          'rules.add',
          {
            kind: 'sentence',
            title: '',
            text: EMAIL,
            outcome: 'block',
            agentTypeId: 'software-engineer',
          },
        ],
      ]);
    });

    it('keeps what was written when the office refuses it', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['rules.add'] = Fail(new OfficeFailure({ name: 'NotConfigured' }));
      const { user } = renderRules({}, client);

      // Act
      await user.type(input(), `${EMAIL}{Enter}`);
      await flushPromises();

      // Assert
      expect(input()).toHaveValue(EMAIL);
    });

    it.each([
      ['email', 'Write the rule as a full sentence.'],
      ['x'.repeat(401), 'A rule in your own words has at most 400 characters.'],
    ])('refuses a sentence of the wrong length, saying why', async (text, message) => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules({}, client);
      await user.click(input());
      await user.paste(text);

      // Act
      await user.click(screen.getByRole('button', { name: 'Add' }));

      // Assert
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(input()).toHaveAttribute('aria-invalid', 'true');
      expect(input()).toHaveAccessibleDescription(message);
      expect(input()).toHaveFocus();
      expect(client.commands).toEqual([]);
    });

    it('only fills the input from an example, and clears the error', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules({}, client);
      await user.click(screen.getByRole('button', { name: 'Add' }));

      // Act
      await user.click(screen.getByRole('button', { name: EMAIL }));

      // Assert
      expect(input()).toHaveValue(EMAIL);
      expect(input()).toHaveFocus();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(client.commands).toEqual([]);
    });

    it('changes a rule’s outcome, switches it off and on, and removes it', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules(
        { rules: [aSentence(), aSentence({ id: 's2', text: 'Second rule here', off: true })] },
        client,
      );
      const picker = screen.getByRole('radiogroup', { name: `What “${EMAIL}” does` });

      // Act
      await user.click(within(picker).getByRole('radio', { name: 'Block' }));
      await user.click(screen.getByRole('switch', { name: `${EMAIL} is on` }));
      await user.click(screen.getByRole('switch', { name: /Second rule here/ }));
      await user.click(screen.getByRole('button', { name: `Remove ${EMAIL}` }));

      // Assert
      await eventually(() =>
        expect(sent(client)).toEqual([
          ['rules.update', { ruleId: 's1', outcome: 'block' }],
          ['rules.update', { ruleId: 's1', off: true }],
          ['rules.update', { ruleId: 's2', off: false }],
          ['rules.remove', { ruleId: 's1' }],
        ]),
      );
    });
  });

  describe('switched off', () => {
    it('shows nothing where a floor has no such rule', () => {
      // Act
      renderRules({ sentenceRules: undefined });

      // Assert
      expect(screen.queryByText('Rules in your own words')).not.toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Rule' })).not.toBeInTheDocument();
    });

    it('lists a kept one as not in force, only to be removed', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderRules(
        {
          sentenceRules: undefined,
          rules: [
            aSentence(),
            aSentence({ id: 's2', suggested: true, text: 'Proposed sentence' }),
            aSentence({ id: 's3', floorId: 'floor-2', text: 'Another floor’s' }),
          ],
        },
        client,
      );

      // Act
      await user.click(within(section()).getByRole('button', { name: `Remove ${EMAIL}` }));

      // Assert
      expect(within(section()).getAllByRole('listitem')).toHaveLength(2);
      expect(within(section()).getAllByText('Not in force')).toHaveLength(2);
      expect(within(section()).queryByRole('switch')).not.toBeInTheDocument();
      expect(within(section()).queryByRole('radio')).not.toBeInTheDocument();
      expect(within(section()).queryByRole('textbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Accept/ })).not.toBeInTheDocument();
      await eventually(() => expect(sent(client)).toEqual([['rules.remove', { ruleId: 's1' }]]));
    });
  });
});
