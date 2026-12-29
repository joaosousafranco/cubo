import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';

import { aSnapshot, aSpecChange, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { ADDRESS_MAX } from './PageAddresses';
import { PermissionCard, RequestCard } from './PermissionCard';

function aQuestion(names: string[], recommended?: string): PermissionRequestView {
  return {
    id: 'question:pick',
    title: 'Which one?',
    question: true,
    options: [
      ...names.map((name, index) => ({
        id: `choice:${index}`,
        name,
        kind: 'allow_once' as const,
        ...(name === recommended ? { recommended: true } : {}),
      })),
      { id: 'office:decline', name: 'Decline', kind: 'reject_once' as const },
    ],
    requestedAt: NOW,
  };
}

function renderCard(request: PermissionRequestView, answers: string[] = []) {
  return renderWithOffice(
    <RequestCard request={request} personName="Ada" onAnswer={(id) => answers.push(id)} />,
    {
      snapshot: aSnapshot(),
    },
  );
}

/** What a person sees on each button: its text, the note it points to and whether it is pressed. */
function buttons() {
  return screen.getAllByRole('button').map((button) => ({
    text: button.textContent,
    note: document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
    pressed: button.getAttribute('aria-pressed'),
  }));
}

describe('RequestCard', () => {
  it('answers once for a held Enter', async () => {
    // Arrange
    const answers: string[] = [];
    const { user } = renderCard(aQuestion(['A', 'B']), answers);
    screen.getByRole('button', { name: 'A' }).focus();

    // Act
    await user.keyboard('{Enter>3/}');

    // Assert
    expect(answers).toEqual(['choice:0']);
  });

  it('embedded, drops its heading, keeps its region name and still answers', async () => {
    // Arrange
    const answers: string[] = [];
    const { user } = renderWithOffice(
      <RequestCard
        embedded
        request={aQuestion(['A', 'B'])}
        personName="Ada"
        onAnswer={(id) => answers.push(id)}
      />,
      { snapshot: aSnapshot() },
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'B' }));

    // Assert
    expect({
      heading: screen.queryByRole('heading'),
      region: screen.getAllByRole('region').length,
      answers,
    }).toEqual({ heading: null, region: 1, answers: ['choice:1'] });
  });

  it.each([
    ['a listed value', ['A', 'B', 'C'], 'B'],
    ['a titled value', ['Small steps', 'One go'], 'One go'],
    ['yes', ['Yes', 'No'], 'Yes'],
    ['no', ['Yes', 'No'], 'No'],
  ])(
    'stars only the recommended choice, %s, and points it to the note, pressing none',
    (_, names, recommended) => {
      // Arrange
      const answers: string[] = [];

      // Act
      renderCard(aQuestion(names, recommended), answers);

      // Assert
      expect({ buttons: buttons(), answers }).toEqual({
        buttons: [
          ...names.map((name) =>
            name === recommended
              ? { text: `★${name}`, note: '★ Ada recommends this one.', pressed: null }
              : { text: name, note: undefined, pressed: null },
          ),
          { text: 'Decline', note: undefined, pressed: null },
        ],
        answers: [],
      });
    },
  );

  it('shows no star and no note when no choice is recommended', () => {
    // Act
    renderCard(aQuestion(['A', 'B']));

    // Assert
    expect({
      stars: screen.queryAllByText('★'),
      note: screen.queryByText(/recommends/),
      buttons: buttons(),
    }).toEqual({
      stars: [],
      note: null,
      buttons: [
        { text: 'A', note: undefined, pressed: null },
        { text: 'B', note: undefined, pressed: null },
        { text: 'Decline', note: undefined, pressed: null },
      ],
    });
  });

  it('sends the choice picked as it is, whether or not it is the recommended one', async () => {
    // Arrange
    const answers: string[] = [];
    const { user } = renderCard(aQuestion(['red', 'blue'], 'blue'), answers);

    // Act
    await user.click(screen.getByRole('button', { name: 'red' }));

    // Assert
    expect(answers).toEqual(['choice:0']);
  });

  it('keeps a gap between the star and a short choice, leaving the name as the plain label', () => {
    // Act
    renderCard(aQuestion(['Allow once', 'Deny'], 'Allow once'));

    // Assert
    const button = screen.getByRole('button', { name: 'Allow once' });
    const star = within(button).getByText('★');
    expect({
      gap: star.classList.contains('mr-1.5'),
      hidden: star.getAttribute('aria-hidden'),
    }).toEqual({
      gap: true,
      hidden: 'true',
    });
  });

  it('lets a long choice wrap inside the card, with the star beside its first word', () => {
    // Arrange
    const long =
      'Allow this once and also remember it for every later edit under the docs folder of this project, please';

    // Act
    renderCard(aQuestion([long], long));

    // Assert
    const button = screen.getByRole('button', { name: long });
    expect({
      wraps: ['h-auto', 'max-w-full', 'whitespace-normal', '[overflow-wrap:anywhere]'].every(
        (name) => button.classList.contains(name),
      ),
      nowrap: button.classList.contains('whitespace-nowrap') || button.classList.contains('h-8'),
      runs: Array.from(button.children, (child) => child.textContent),
    }).toEqual({ wraps: true, nowrap: false, runs: [`★${long}`] });
  });

  it('says who recommends it in Portuguese', async () => {
    // Arrange
    renderCard(aQuestion(['A', 'B'], 'B'));

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const note = await screen.findByText('Ada recomenda esta opção.');
    const described = within(screen.getByRole('region'))
      .getAllByRole('button')[1]!
      .getAttribute('aria-describedby');
    const text = note.textContent;

    // Assert
    expect({ text, described: described === note.id }).toEqual({
      text: '★ Ada recomenda esta opção.',
      described: true,
    });
  });
  it('names the office’s own Decline in the reader’s language, and sends its id', async () => {
    // Arrange
    const answers: string[] = [];
    renderCard(aQuestion(['vermelho']), answers);
    const english = screen.getAllByRole('button').map((button) => button.textContent);

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getAllByRole('button').map((button) => button.textContent);
    await act(() => screen.getByRole('button', { name: 'Recusar' }).click());
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ english, portuguese, answers }).toEqual({
      english: ['vermelho', 'Decline'],
      portuguese: ['vermelho', 'Recusar'],
      answers: ['office:decline'],
    });
  });
});

describe('PermissionCard', () => {
  const plan = (planApproval: boolean): PermissionRequestView => ({
    id: 'perm-plan',
    title: 'Approve the plan',
    options: [
      { id: 'allow', name: 'Approve', kind: 'allow_once' },
      { id: 'reject', name: 'Keep planning', kind: 'reject_once' },
    ],
    requestedAt: NOW,
    ...(planApproval ? { planApproval: true } : {}),
  });

  function renderPermission(request: PermissionRequestView, specChanges = [aSpecChange()]) {
    return renderWithOffice(<PermissionCard taskId="task-1" request={request} personName="Ada" />, {
      snapshot: aSnapshot({ specChanges }),
    });
  }

  describe('happy path', () => {
    it('shows the task’s intended change with a plan to approve, above its answers', () => {
      // Act
      renderPermission(plan(true));

      // Assert
      const card = screen.getByRole('region', { name: 'Ada asks' });
      const change = within(card).getByRole('region', { name: 'Intended spec change' });
      expect({
        requirement: within(change).getByRole('listitem', { name: 'A paid order is confirmed' })
          .textContent,
        tally: within(change).getByText('0 of 2 scenarios verified').tagName,
        beforeAnswers:
          change.compareDocumentPosition(
            within(card).getByRole('button', {
              name: 'Allow',
              description: 'The agent calls it: Approve',
            }),
          ) === Node.DOCUMENT_POSITION_FOLLOWING,
      }).toEqual({
        requirement: expect.stringContaining('A paid order is confirmed'),
        tally: 'P',
        beforeAnswers: true,
      });
    });

    it('names the change by its heading and keeps it in a scrolling box, so the answers stay in reach', () => {
      // Act
      renderPermission(plan(true));

      // Assert
      const change = screen.getByRole('region', { name: 'Intended spec change' });
      const heading = within(change).getByRole('heading', { level: 4 });
      expect({
        labelledBy: change.getAttribute('aria-labelledby') === heading.id,
        label: change.getAttribute('aria-label'),
        bounded: ['max-h-64', 'overflow-y-auto'].every((name) => change.classList.contains(name)),
        focusable: change.tabIndex,
      }).toEqual({ labelledBy: true, label: null, bounded: true, focusable: 0 });
    });

    it('says in Portuguese that no spec change was recorded', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderPermission(plan(true), []);

      // Assert
      expect(screen.getByText('Nenhuma alteração à especificação registada').tagName).toBe('P');
    });
  });

  describe('error handling', () => {
    it.each([
      ['no change', []],
      ['an empty change', [aSpecChange({ deltas: [] })]],
      ['only another task’s change', [aSpecChange({ taskId: 'task-2' })]],
    ])('says no spec change was recorded when the task has %s', (_, specChanges) => {
      // Act
      renderPermission(plan(true), specChanges);

      // Assert
      expect({
        none: screen.getByText('No spec change recorded').tagName,
        change: screen.queryByRole('region', { name: 'Intended spec change' }),
      }).toEqual({ none: 'P', change: null });
    });

    it('shows neither the change nor its absence with a permission that is not a plan', () => {
      // Act
      renderPermission(plan(false));

      // Assert
      expect({
        change: screen.queryByRole('region', { name: 'Intended spec change' }),
        none: screen.queryByText('No spec change recorded'),
      }).toEqual({ change: null, none: null });
    });
  });
});

function aPermission(
  overrides: Partial<PermissionRequestView> = {},
  names: readonly [string, string] = ['Allow', 'Reject'],
): PermissionRequestView {
  return {
    id: 'perm-1',
    title: 'Run the tests',
    options: [
      { id: 'yes', name: names[0], kind: 'allow_once' },
      { id: 'no', name: names[1], kind: 'reject_once' },
    ],
    requestedAt: NOW,
    ...overrides,
  };
}

/** The buttons shown: what each holds, and whether the one of that name and description is it. */
function answersAre(expected: readonly (readonly [name: string, description: string])[]) {
  expect(screen.getAllByRole('button')).toEqual(
    expected.map(([name, description]) => screen.getByRole('button', { name, description })),
  );
}

describe('RequestCard answers', () => {
  describe('Render', () => {
    it('says Allow and Deny by what each answer does, with the harness’s own words second', () => {
      // Act
      renderCard(aPermission({}, ['Reject', 'Allow']));

      // Assert
      answersAre([
        ['Allow', 'The agent calls it: Reject'],
        ['Deny', 'The agent calls it: Allow'],
      ]);
    });

    it.each([
      ['the office’s own words', ['Allow', 'Deny'] as const, 'en'],
      ['the office’s own cards, in Portuguese', ['Allow', 'Reject'] as const, 'pt-PT'],
      ['other capitals and spaces', [' allow ', 'DENY'] as const, 'en'],
    ])('adds nothing for names that say the same: %s', async (_case, names, language) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderCard(aPermission({}, names));
      const shown = screen.getAllByRole('button').map((button) => button.textContent);
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(shown).toEqual(language === 'en' ? ['Allow', 'Deny'] : ['Autorizar', 'Recusar']);
    });

    it('writes out what would not show in the harness’s words, in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderCard(aPermission({}, ['Al\u200Blow', 'Sim\u202E, sempre']));

      // Assert
      answersAre([
        ['Autorizar', 'O agente chama-lhe: Al\\u200blow'],
        ['Recusar', 'O agente chama-lhe: Sim\\u202e, sempre'],
      ]);
      await act(() => i18n.changeLanguage('en'));
    });

    it('says what an answer does though the agent gave it the id of the office’s Decline', () => {
      // Arrange
      const request = aPermission({
        options: [{ id: 'office:decline', name: 'Decline', kind: 'allow_once' }],
      });

      // Act
      renderCard(request);

      // Assert
      answersAre([['Allow', 'The agent calls it: Decline']]);
    });

    it('keeps a question’s own answers as its buttons, with what would not show written out', () => {
      // Act
      renderCard(aQuestion(['Reject', 'A\u200BB']));

      // Assert
      answersAre([
        ['Reject', ''],
        ['A\\u200bB', ''],
        ['Decline', ''],
      ]);
    });

    it('keeps each answer’s description whatever characters the agent put in its id', () => {
      // Arrange
      const request = aPermission({
        options: [
          { id: 'allow once', name: 'Yes', kind: 'allow_once' },
          { id: 'allow once ', name: 'Nope', kind: 'reject_once' },
        ],
      });

      // Act
      renderCard(request);

      // Assert
      answersAre([
        ['Allow', 'The agent calls it: Yes'],
        ['Deny', 'The agent calls it: Nope'],
      ]);
    });

    it('adds no description for a name that is empty', () => {
      // Act
      renderCard(aPermission({}, ['', '   ']));

      // Assert
      answersAre([
        ['Allow', ''],
        ['Deny', ''],
      ]);
    });

    it('shows every line of a title, the later ones marked in one, with nothing scrolled away', () => {
      // Act
      renderCard(aPermission({ title: 'one\n\n\n\n\n\n\n\ntwo\n3\n4\n5\n6\n  7' }));

      // Assert
      const title = screen.getByText(/two/);
      expect({ text: title.textContent, classes: title.className }).toEqual({
        text: 'one\ntwo\n3\n4\n5\n6 ⏎ 7',
        classes: 'text-sm font-medium break-words whitespace-pre-wrap',
      });
    });
  });
});

describe('RequestCard, a text the office cut', () => {
  const cut: PermissionRequestView = {
    id: 'p1',
    title: 'Tracker: create_issue',
    detail: '{"text":"abc',
    detailCut: 7,
    options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
  };

  it.each([
    ['en', '{"text":"abc… (cut: 7 more characters)'],
    ['pt-PT', '{"text":"abc… (cortado: mais 7 caracteres)'],
  ])('says in %s how much of it was left off', async (language, shown) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    renderCard(cut);

    // Assert
    expect(document.querySelector('pre')?.textContent).toBe(shown);
    await act(() => i18n.changeLanguage('en'));
  });
});

describe('RequestCard, a request part of which was not read', () => {
  const unread: PermissionRequestView = {
    id: 'p1',
    title: 'Edit files',
    partlyUnread: true,
    options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
  };

  it.each([
    [
      'en',
      'Part of this request was not read: it was too long, nested too deeply or held too many values. What you see here is not all it would do. It is always asked about, and cannot be saved with “Always on this floor”.',
    ],
    [
      'pt-PT',
      'Parte deste pedido não foi lida: era demasiado longa, tinha demasiados níveis ou tinha demasiados valores. O que vê aqui não é tudo o que ele faria. É sempre perguntado e não pode ser guardado com “Sempre neste piso”.',
    ],
  ])('says so plainly in %s', async (language, note) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    renderCard(unread);

    // Assert
    expect(screen.getByText(note)).toBeInTheDocument();
    await act(() => i18n.changeLanguage('en'));
  });
});

describe('RequestCard, a request its own title does not stand for', () => {
  const otherwise: PermissionRequestView = {
    id: 'p1',
    title: 'Publish',
    otherTitle: true,
    options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
  };

  it.each([
    [
      'en',
      'One of your rules has this title, but the agent asked under another one, so the rule does not cover this request.',
    ],
    [
      'pt-PT',
      'Uma das suas regras tem este título, mas o agente fez o pedido com outro, por isso a regra não abrange este pedido.',
    ],
  ])('says so in %s', async (language, note) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    renderCard(otherwise);

    // Assert
    expect(screen.getByText(note)).toBeInTheDocument();
    await act(() => i18n.changeLanguage('en'));
  });
});

describe('RequestCard, a request that would follow a link', () => {
  const linked: PermissionRequestView = {
    id: 'p1',
    title: 'Click in browser tab 1',
    detail: '- button "Help" [ref=1]',
    linkAddress: 'https://example.com/\u202epay',
    options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
  };

  it.each([
    ['en', 'Link goes to: https://example.com/\\u202epay'],
    ['pt-PT', 'A ligação vai para: https://example.com/\\u202epay'],
  ])(
    'says in %s where the link really goes, its unseen characters written out',
    async (language, shown) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderCard(linked);

      // Assert
      expect(screen.getByText(/example\.com/).closest('p')?.textContent).toBe(shown);
      await act(() => i18n.changeLanguage('en'));
    },
  );
});

describe('RequestCard, a request that would send a form', () => {
  it.each([
    ['en', 'Form is sent to: https://example.com/send'],
    ['pt-PT', 'O formulário é enviado para: https://example.com/send'],
  ])('says in %s where the form is sent', async (language, shown) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    renderCard({
      id: 'p1',
      title: 'Click in browser tab 1',
      formAddress: 'https://example.com/send',
      options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
      requestedAt: NOW,
    });

    // Assert
    expect(screen.getByText(/example\.com/).closest('p')?.textContent).toBe(shown);
    await act(() => i18n.changeLanguage('en'));
  });
});

describe('RequestCard, a request that acts on an element of a page', () => {
  const acting: PermissionRequestView = {
    id: 'p1',
    title: 'Click in browser tab 1',
    detail: '- button "Pay" [ref=1]',
    pageAddress: 'https://example.com/shop',
    pageUnread: true,
    options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
    requestedAt: NOW,
  };

  it.each([
    ['en', 'Page: https://example.com/shop', 'Part of this was not read.'],
    ['pt-PT', 'Página: https://example.com/shop', 'Uma parte disto não foi lida.'],
  ])(
    'says in %s which page it is on, and that part of it was not read',
    async (language, page, unread) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderCard(acting);

      // Assert
      expect(screen.getByText(/example\.com/).closest('p')?.textContent).toBe(page);
      expect(screen.getByText(unread)).toBeInTheDocument();
      await act(() => i18n.changeLanguage('en'));
    },
  );

  it('keeps the host of a very long address in sight, whatever stands before it', () => {
    // Arrange
    const long = `https://bank.example${'a'.repeat(ADDRESS_MAX)}@evil.example/pay`;

    // Act
    renderCard({ ...acting, pageAddress: long, pageUnread: undefined });

    // Assert
    expect(screen.getByText(/evil\.example/).textContent).toBe('https://evil.example/pay');
  });

  it('shows no username or password of an address, short ones included', () => {
    // Arrange
    const signed = {
      pageAddress: 'https://ada:secret@example.com/shop',
      linkAddress: 'https://ada@example.com/go?to=a@b',
      formAddress: 'ftp://:secret@files.example/in',
      pageUnread: undefined,
    };

    // Act
    renderCard({ ...acting, ...signed });

    // Assert
    expect(screen.getAllByText(/:\/\//).map((line) => line.textContent)).toEqual([
      'https://example.com/shop',
      'https://example.com/go?to=a@b',
      'ftp://files.example/in',
    ]);
  });

  it.each(['ssh', 'ftp', 'postgres', 'HTTPS', 'FtP'])(
    'shows no login of a %s page, link or form address',
    (scheme) => {
      // Arrange
      const address = `${scheme}://ada:secret@example.com/x`;

      // Act
      renderCard({
        ...acting,
        pageAddress: address,
        linkAddress: address,
        formAddress: address,
        pageUnread: undefined,
      });

      // Assert
      expect(screen.getAllByText(/:\/\//).map((line) => line.textContent)).toEqual(
        Array(3).fill(`${scheme}://example.com/x`),
      );
    },
  );

  it.each([
    "javascript://a@b%0Aalert('x')",
    'javascript://%0aalert(1)//@x',
    'https://example.com/?to=x://ada:secret@host',
  ])('shows %s whole', (code) => {
    // Arrange
    const acted = { ...acting, linkAddress: code, pageAddress: undefined, pageUnread: undefined };

    // Act
    renderCard(acted);

    // Assert
    expect(screen.getByText(code).textContent).toBe(code);
  });

  it('cuts a very long address that names no host where it stands', () => {
    // Arrange
    const long = `data:text/html,${'a'.repeat(ADDRESS_MAX)}`;

    // Act
    renderCard({ ...acting, pageAddress: long, pageUnread: undefined });

    // Assert
    expect(screen.getByText(/data:text/).textContent).toBe(
      `${long.slice(0, ADDRESS_MAX)}… (cut: 15 more characters)`,
    );
  });

  it('cuts a very long address, and says how much was left off', () => {
    // Arrange
    const long = `https://example.com/${'a'.repeat(ADDRESS_MAX)}`;

    // Act
    renderCard({ ...acting, pageAddress: long, pageUnread: undefined });

    // Assert
    expect(screen.getByText(/example\.com/).textContent).toBe(
      `${long.slice(0, ADDRESS_MAX)}… (cut: 20 more characters)`,
    );
  });
});
