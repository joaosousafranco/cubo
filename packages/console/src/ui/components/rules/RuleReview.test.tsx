import type {
  OfficeSnapshot,
  PermissionRequestView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import {
  type PermissionReview,
  REVIEW_FAILURE_CAUSES,
  type ReviewFailureCause,
} from '@cubo/contract/kernel/RuleReview';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { act, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { RequestCard } from '../drawer/PermissionCard';
import { TranscriptEntryView } from '../drawer/TranscriptEntryView';
import { PersonCard } from '../people/PersonCard';
import { Sheet, SheetContent, SheetTitle } from '../primitives/sheet';
import { CheckingRules } from './CheckingRules';
import { CHECKING_SETTLE_MS } from './CheckingRulesAnnouncer';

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

/** A card whose request is replaced by the next one, as when the first is answered elsewhere. */
function Replaced({ request }: { request: PermissionRequestView }) {
  const [id, setId] = useState(request.id);
  return (
    <>
      <button type="button" onClick={() => setId('next')}>
        Next request
      </button>
      <RequestCard request={{ ...request, id }} personName="Ada" onAnswer={() => undefined} />
    </>
  );
}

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

    it.each([
      ['en', 'it may hold a password, so it was left to you.'],
      ['pt-PT', 'pode conter uma palavra-passe, por isso ficou para si.'],
    ])(
      'says why what may hold a password was left to the person, in %s',
      async (language, reason) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));

        // Act
        renderCard(aRequest({ review: aFailure('password') }));

        // Assert
        expect(screen.getByRole('region', { name: /Ada/ })).toHaveTextContent(reason);
      },
    );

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

    const QUESTION = 'Allow although these rules were not fully checked?';
    const answering = (request = notChecked()) => {
      const onAnswer = vi.fn();
      const rendered = renderWithOffice(
        <RequestCard request={request} personName="Ada" onAnswer={onAnswer} />,
        { snapshot: ON },
      );
      return { ...rendered, onAnswer };
    };
    const allow = () => within(card()).getByRole('button', { name: 'Allow' });
    const confirmation = () => screen.queryByRole('alertdialog', { name: QUESTION });

    it('asks a second time before it allows, with Cancel focused', async () => {
      // Arrange
      const { user, onAnswer } = answering();

      // Act
      await user.click(allow());

      // Assert
      expect(confirmation()).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
      expect(onAnswer).not.toHaveBeenCalled();
    });

    it('allows on the second confirmation', async () => {
      // Arrange
      const { user, onAnswer } = answering();
      await user.click(allow());

      // Act
      await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

      // Assert
      expect(onAnswer.mock.calls).toEqual([['ok']]);
    });

    it('goes back to Allow on Cancel, by keyboard', async () => {
      // Arrange
      const { user, onAnswer } = answering();
      allow().focus();
      await user.keyboard('{Enter}');

      // Act
      await user.keyboard('{Enter}');

      // Assert
      expect(confirmation()).not.toBeInTheDocument();
      expect(allow()).toHaveFocus();
      expect(onAnswer).not.toHaveBeenCalled();
    });

    it('allows nothing for a key held on Allow', async () => {
      // Arrange
      const { user, onAnswer } = answering();
      allow().focus();

      // Act
      await user.keyboard('{Enter>3/}');

      // Assert
      expect(confirmation()).toBeInTheDocument();
      expect(onAnswer).not.toHaveBeenCalled();
    });

    it('denies at once', async () => {
      // Arrange
      const { user, onAnswer } = answering();

      // Act
      await user.click(screen.getByRole('button', { name: 'Deny' }));

      // Assert
      expect(onAnswer.mock.calls).toEqual([['no']]);
    });

    it('drops the confirmation when another request takes the card', async () => {
      // Arrange
      const { user } = renderWithOffice(<Replaced request={notChecked()} />, { snapshot: ON });
      await user.click(allow());

      // Act
      await user.click(screen.getByRole('button', { name: 'Next request' }));

      // Assert
      expect(confirmation()).not.toBeInTheDocument();
    });

    it('allows at once where every block rule was checked', async () => {
      // Arrange
      const { user, onAnswer } = answering(notChecked({ review: aFailure('error') }));

      // Act
      await user.click(allow());

      // Assert
      expect(onAnswer.mock.calls).toEqual([['ok']]);
    });

    it('asks a second time in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const { user } = answering();

      // Act
      // The answers, with the one that denies first.
      await user.click(within(card()).getAllByRole('button')[1]!);

      // Assert
      expect(
        screen.getByRole('alertdialog', {
          name: 'Autorizar apesar de estas regras não terem sido verificadas por completo?',
        }),
      ).toHaveTextContent('CancelarAutorizar mesmo assim');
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

    it.each([
      ['en', 'Deny', 'This request is too long to show in full, so it cannot be allowed.'],
      [
        'pt-PT',
        'Recusar',
        'Este pedido é demasiado longo para ser mostrado por inteiro, por isso não pode ser autorizado.',
      ],
    ])('offers only %s-language Deny on a cut card, and says why', async (language, deny, why) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderCard(notChecked({ detail: 'startend', detailCut: 9, detailCutAt: 5 }));

      // Assert
      const region = screen.getByRole('region', { name: /Ada/ });
      expect(
        within(region)
          .getAllByRole('button')
          .map((each) => each.textContent),
      ).toEqual([deny]);
      expect(region).toHaveTextContent(why);
    });

    it.each([
      ['en', 'Deny', 'This request was not read in full, so it cannot be allowed.'],
      [
        'pt-PT',
        'Recusar',
        'Este pedido não foi lido por inteiro, por isso não pode ser autorizado.',
      ],
    ])(
      'offers only %s-language Deny on a card not read in full, and says why',
      async (language, deny, why) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));

        // Act
        renderCard(notChecked({ partlyUnread: true }));

        // Assert
        const region = screen.getByRole('region', { name: /Ada/ });
        expect(
          within(region)
            .getAllByRole('button')
            .map((each) => each.textContent),
        ).toEqual([deny]);
        expect(region).toHaveTextContent(why);
      },
    );

    it('still offers to allow a card not read in full where every block rule was checked', () => {
      // Act
      renderCard(aRequest({ partlyUnread: true }));

      // Assert
      expect(within(card()).getByRole('button', { name: 'Allow' })).toBeInTheDocument();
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

    it.each<[string, Partial<PermissionReview>, string]>([
      ['no model was asked', { harnessId: undefined, ms: 0 }, 'no model was asked'],
      ['one was asked earlier', { model: 'small-1', ms: 700 }, 'small-1 · 0.7 s'],
    ])('tells truly of a password prompt where %s', (_case, asked, footer) => {
      // Act
      const { container } = renderEntry(anEntry(aFailure('password', asked)));

      // Assert
      expect(container).toHaveTextContent('it may hold a password, so it was left to you.');
      expect(container).toHaveTextContent(`Rule reviewer · ${footer}`);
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
    const CHECKING = 'Checking your rules…';
    const checking = aTask({ checkingRules: true });
    const render = (snapshot: Partial<OfficeSnapshot>) =>
      renderWithOffice(<PersonCard person={aPerson()} />, {
        snapshot: aSnapshot({ tasks: [checking], ...snapshot }),
      });
    const announced = () =>
      screen.queryAllByRole('status').filter((each) => each.textContent === CHECKING);

    it('says so where a permission card would show', () => {
      // Act
      render({ sentenceRules: true });

      // Assert
      expect(
        screen.getAllByText(CHECKING).filter((each) => !announced().includes(each)),
      ).toHaveLength(1);
    });

    it('announces it once, however many places show it', () => {
      // Act
      renderWithOffice(
        <>
          <CheckingRules task={checking} />
          <CheckingRules task={checking} />
        </>,
        { snapshot: aSnapshot({ sentenceRules: true, tasks: [checking] }) },
      );

      // Assert
      expect(announced()).toHaveLength(1);
    });

    it('keeps the announcement over requests that follow closely, and drops it after', () => {
      // Arrange
      vi.useFakeTimers();
      const { client } = render({ sentenceRules: true });
      const emit = (task: TaskView) =>
        act(() => {
          client.emit({
            type: 'snapshot',
            snapshot: aSnapshot({ sentenceRules: true, tasks: [task] }),
          });
        });

      // Act
      emit(aTask());
      act(() => vi.advanceTimersByTime(CHECKING_SETTLE_MS - 1));
      const between = announced().length;
      emit(checking);
      emit(aTask());
      act(() => vi.advanceTimersByTime(CHECKING_SETTLE_MS - 1));
      const again = announced().length;
      act(() => vi.advanceTimersByTime(1));

      // Assert
      expect([between, again, announced().length]).toEqual([1, 1, 0]);
    });

    it('announces nothing of a check that no part of the page shows', () => {
      // Act
      renderWithOffice(<p>Another page</p>, {
        snapshot: aSnapshot({ sentenceRules: true, tasks: [checking] }),
      });

      // Assert
      expect(announced()).toHaveLength(0);
    });

    it('is still heard while a drawer is open', () => {
      // Arrange
      const drawer = (
        <Sheet open>
          <SheetContent aria-describedby={undefined}>
            <SheetTitle>Ada</SheetTitle>
            <CheckingRules task={checking} />
          </SheetContent>
        </Sheet>
      );

      // Act
      renderWithOffice(drawer, {
        snapshot: aSnapshot({ sentenceRules: true, tasks: [checking] }),
      });

      // Assert
      expect(announced()).toHaveLength(1);
    });

    it('says nothing while the switch is off', () => {
      // Act
      render({});

      // Assert
      expect(screen.queryByText(CHECKING)).not.toBeInTheDocument();
    });
  });
});
