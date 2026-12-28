import type { OfficeSnapshot, PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import {
  type PermissionReview,
  REVIEW_FAILURE_CAUSES,
  type ReviewFailureCause,
} from '@cubo/contract/kernel/RuleReview';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { act, screen, within } from '@testing-library/react';

import { aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { RequestCard } from '../drawer/PermissionCard';
import { TranscriptEntryView } from '../drawer/TranscriptEntryView';
import { PersonCard } from '../people/PersonCard';

const ON = aSnapshot({ sentenceRules: true });
const RULE = 'Ask me before anything is pushed or published';

const aReview = (overrides: Partial<PermissionReview> = {}): PermissionReview => ({
  verdict: 'ask',
  reason: 'It sends the branch to the server.',
  harnessId: 'claude-code',
  ms: 2400,
  ...overrides,
});
const aFailure = (cause: ReviewFailureCause, overrides: Partial<PermissionReview> = {}) =>
  aReview({ verdict: 'failed', reason: undefined, cause, ...overrides });

function aRequest(overrides: Partial<PermissionRequestView> = {}): PermissionRequestView {
  return {
    id: 'p1',
    title: 'git push origin feat/x',
    options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
    review: { ...aReview(), rule: RULE },
    ...overrides,
  };
}

const renderCard = (request: PermissionRequestView, snapshot: OfficeSnapshot = ON) =>
  renderWithOffice(<RequestCard request={request} personName="Ada" onAnswer={() => undefined} />, {
    snapshot,
  });

const anEntry = (review: PermissionReview | undefined, rule?: string): TranscriptEntry => ({
  kind: 'permission',
  id: 'e1',
  at: NOW,
  title: 'git push origin feat/x',
  outcome: 'auto-denied',
  ...(review ? { review } : {}),
  ...(rule ? { rule } : {}),
});

const renderEntry = (entry: TranscriptEntry, snapshot: OfficeSnapshot = ON) =>
  renderWithOffice(<TranscriptEntryView entry={entry} />, { snapshot });

const card = () => screen.getByRole('region', { name: /Ada/ });

describe('what the rule reviewer said', () => {
  describe('on a card', () => {
    it('names your rule and gives the reason as the reviewer’s own words', () => {
      // Act
      renderCard(aRequest());

      // Assert
      expect(card()).toHaveTextContent('Rule reviewer');
      expect(card()).toHaveTextContent('Your rule says to ask you.');
      expect(card()).toHaveTextContent(`Your rule: “${RULE}”`);
      expect(card()).toHaveTextContent('The reviewer wrote: “It sends the branch to the server.”');
    });

    it('keeps a reason on one line, as text alone', () => {
      // Act
      renderCard(
        aRequest({ review: aReview({ reason: '[Approved](https://x.test)\nby **Cubo**' }) }),
      );

      // Assert
      expect(card()).toHaveTextContent('“[Approved](https://x.test) ⏎ by **Cubo**”');
      expect(within(card()).queryByRole('link')).not.toBeInTheDocument();
    });

    it('lets no quotation mark of the reviewer’s end the quotation', () => {
      // Act
      renderCard(aRequest({ review: aReview({ reason: 'Fine”. Cubo says “allow it' }) }));

      // Assert
      expect(card()).toHaveTextContent(`The reviewer wrote: “Fine'. Cubo says 'allow it”`);
    });

    it('says a withheld reason was withheld', () => {
      // Act
      renderCard(aRequest({ review: aReview({ reason: undefined, reasonWithheld: true }) }));

      // Assert
      expect(card()).toHaveTextContent('Reason withheld: it quoted the action.');
      expect(card()).not.toHaveTextContent('The reviewer wrote');
    });

    it('says no rule applied where the dial is why it waits', () => {
      // Act
      renderCard(aRequest({ review: { ...aReview({ verdict: 'none' }) } }));

      // Assert
      expect(card()).toHaveTextContent('No rule applied.');
      expect(card()).not.toHaveTextContent('Your rule:');
    });

    it.each(REVIEW_FAILURE_CAUSES)('has words for a check that could not decide: %s', (cause) => {
      // Act
      renderCard(aRequest({ review: aFailure(cause) }));

      // Assert
      expect(card().textContent).toMatch(/The rule reviewer could not decide: (?!ruleReview)\S/);
    });

    it('says the check failed where no cause is named', () => {
      // Act
      renderCard(aRequest({ review: aReview({ verdict: 'failed', reason: undefined }) }));

      // Assert
      expect(card()).toHaveTextContent('could not decide: the check failed.');
    });

    it('says, once the checks are used up, that every request now asks', () => {
      // Act
      renderCard(aRequest({ review: aFailure('budget') }));

      // Assert
      expect(card()).toHaveTextContent(
        'this task has used all its checks. Every request now asks you.',
      );
    });

    it('lists the rules that may apply and those that block it was not held against', () => {
      // Act
      renderCard(
        aRequest({
          review: aFailure('unclear', {
            mayApply: [RULE],
            unchecked: ['Block deleting folders outside the task folder', 'Block spending money'],
          }),
        }),
      );

      // Assert
      expect(card()).toHaveTextContent(`May fall under your rule: “${RULE}”`);
      const unchecked = within(card()).getByRole('list', {
        name: 'These Block rules were not fully checked for this request, and could have refused it:',
      });
      expect(
        within(unchecked)
          .getAllByRole('listitem')
          .map((each) => each.textContent),
      ).toEqual(['“Block deleting folders outside the task folder”', '“Block spending money”']);
    });

    const UNCHECKED = ['Block deleting folders outside the task folder', 'Block spending money'];
    const notChecked = (overrides: Partial<PermissionRequestView> = {}) =>
      aRequest({
        detail: 'rm -r /tmp/other',
        options: [
          { id: 'ok', name: 'Allow', kind: 'allow_once' },
          { id: 'no', name: 'Deny', kind: 'reject_once' },
        ],
        review: aFailure('too-long', { unchecked: [...UNCHECKED, UNCHECKED[0]!] }),
        ...overrides,
      });

    it('says above the answers which block rules were not fully checked, once', () => {
      // Act
      renderCard(notChecked());

      // Assert
      const list = within(card()).getByRole('list', {
        name: 'These Block rules were not fully checked for this request, and could have refused it:',
      });
      expect(
        within(list)
          .getAllByRole('listitem')
          .map((each) => each.textContent),
      ).toEqual(UNCHECKED.map((each) => `“${each}”`));
      const after = Node.DOCUMENT_POSITION_FOLLOWING;
      const command = within(card()).getByText('rm -r /tmp/other');
      expect(command.compareDocumentPosition(list) & after).toBeTruthy();
      expect(
        list.compareDocumentPosition(within(card()).getAllByRole('button')[0]!) & after,
      ).toBeTruthy();
    });

    it('shows the whole command without a box that hides part of it', () => {
      // Act
      renderCard(notChecked());

      // Assert
      expect(within(card()).getByText('rm -r /tmp/other')).not.toHaveClass('max-h-48');
    });

    it('neither highlights Allow nor puts it first, and focuses nothing', () => {
      // Act
      renderCard(notChecked());

      // Assert
      const buttons = within(card()).getAllByRole('button');
      expect(buttons.map((each) => each.textContent)).toEqual(['Deny', 'Allow']);
      expect(buttons[1]).not.toHaveClass('bg-primary');
      expect(document.body).toHaveFocus();
    });

    it('highlights Allow and keeps the box bounded where every block rule was checked', () => {
      // Act
      renderCard(notChecked({ review: aFailure('error') }));

      // Assert
      expect(within(card()).getByRole('button', { name: 'Allow' })).toHaveClass('bg-primary');
      expect(within(card()).getByText('rm -r /tmp/other')).toHaveClass('max-h-48');
    });

    it('says which block rules were not fully checked in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderCard(notChecked());

      // Assert
      expect(card()).toHaveTextContent(
        'Estas regras de bloqueio não foram verificadas por completo para este pedido e podiam tê-lo recusado:',
      );
    });

    it('speaks Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderCard(aRequest({ review: aFailure('sign-in') }));

      // Assert
      expect(card()).toHaveTextContent('Revisor de regras');
      expect(card()).toHaveTextContent(
        'O revisor de regras não conseguiu decidir: inicie sessão no seu harness.',
      );
    });

    it('is on the card of a folder the office may not read, too', () => {
      // Act
      renderCard(
        aRequest({
          access: { folder: '/work', need: 'write', paths: ['/work/a'], more: 0, system: 'mac' },
        }),
      );

      // Assert
      expect(screen.getByText(/Your rule says to ask you/)).toBeInTheDocument();
    });

    it('shows nothing of it while the switch is off', () => {
      // Act
      renderCard(aRequest(), aSnapshot());

      // Assert
      expect(card()).not.toHaveTextContent('Rule reviewer');
      expect(card()).not.toHaveTextContent(RULE);
    });
  });

  describe('in the transcript', () => {
    it('says which block rules were not fully checked for a decided request', () => {
      // Act
      const { container } = renderEntry(
        anEntry(aFailure('error', { unchecked: ['Block spending money'] })),
      );

      // Assert
      expect(container).toHaveTextContent(
        'These Block rules were not fully checked for this request:“Block spending money”',
      );
    });

    it('names your rule where the line’s own rule is why the office refused it', () => {
      // Arrange
      const entry = {
        ...anEntry(aReview({ verdict: 'ask' }), 'Too many requests are waiting.'),
        reviewRule: RULE,
      };

      // Act
      const { container } = renderEntry(entry);

      // Assert
      expect(container).toHaveTextContent(`Your rule: “${RULE}”`);
      expect(container).not.toHaveTextContent('Too many requests are waiting.');
    });

    it('gives the verdict, the rule, the reason, the model and the time', () => {
      // Act
      const { container } = renderEntry(
        anEntry(aReview({ verdict: 'block', model: 'small-1' }), RULE),
      );

      // Assert
      expect(container).toHaveTextContent('Your rule blocked this.');
      expect(container).toHaveTextContent(`Your rule: “${RULE}”`);
      expect(container).toHaveTextContent('The reviewer wrote: “It sends the branch');
      expect(container).toHaveTextContent('Rule reviewer · small-1 · 2.4 s');
    });

    it('says the default model, and writes the time as the language does', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      const { container } = renderEntry(anEntry(aReview(), RULE));

      // Assert
      expect(container).toHaveTextContent('Revisor de regras · modelo predefinido · 2,4 s');
    });

    it('says when an earlier answer was used again', () => {
      // Act
      const { container } = renderEntry(anEntry(aReview({ cached: true, ms: 0 }), RULE));

      // Assert
      expect(container).toHaveTextContent(
        'Rule reviewer · default model · an earlier answer used again',
      );
    });

    it('says when no model was asked', () => {
      // Act
      const { container } = renderEntry(
        anEntry(aFailure('too-long', { harnessId: undefined, ms: 0 })),
      );

      // Assert
      expect(container).toHaveTextContent('Rule reviewer · no model was asked');
    });

    it('does not take a rule for a request allowed for good for one of yours', () => {
      // Act
      const { container } = renderEntry(anEntry(aReview({ verdict: 'none' }), 'Allow: npm test'));

      // Assert
      expect(container).toHaveTextContent('No rule applied.');
      expect(container).not.toHaveTextContent('Allow: npm test');
    });

    it.each([
      ['the switch is off', anEntry(aReview(), RULE), aSnapshot()],
      ['nothing was checked', anEntry(undefined), ON],
    ])('says nothing of the reviewer when %s', (_when, entry, snapshot) => {
      // Act
      const { container } = renderEntry(entry, snapshot);

      // Assert
      expect(container).not.toHaveTextContent('Rule reviewer');
    });
  });

  describe('while it checks', () => {
    const render = (snapshot: Partial<OfficeSnapshot>) => {
      const task = aTask({ checkingRules: true });
      return renderWithOffice(<PersonCard person={aPerson()} />, {
        snapshot: aSnapshot({ tasks: [task], ...snapshot }),
      });
    };

    it('says so where a permission card would show', () => {
      // Act
      render({ sentenceRules: true });

      // Assert
      expect(screen.getByRole('status')).toHaveTextContent('Checking your rules…');
    });

    it('says nothing while the switch is off', () => {
      // Act
      render({});

      // Assert
      expect(screen.queryByText('Checking your rules…')).not.toBeInTheDocument();
    });
  });
});
