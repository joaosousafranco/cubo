import type {
  OfficeSnapshot,
  PermissionRequestView,
  RuleView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { ACCESS_OPTIONS } from '@cubo/contract/kernel/FolderAccess';
import { QUESTION_DECLINE } from '@cubo/contract/kernel/Questions';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { aFloor, aPerson, aSnapshot, aTask, aToolProposal, NOW } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { Attention } from '../../../domain/models/Attention';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import i18n from '../../i18n/i18n';
import { DecideList } from './DecideList';

const EARLIER = '2026-12-11T09:55:00.000Z';

const ATTENTION = new Attention(
  new OfficeSelectors(new TaskStates()),
  new Review(new TaskStates()),
  new SentenceRules(new OfficeSelectors(new TaskStates())),
);

function aRequest(overrides: Partial<PermissionRequestView> = {}): PermissionRequestView {
  const request: PermissionRequestView = {
    id: 'perm-1',
    title: 'Run the tests',
    detail: 'npm test',
    options: [
      { id: 'yes', name: 'Allow once', kind: 'allow_once' },
      { id: 'yes-always', name: 'Always', kind: 'allow_always' },
      { id: 'no', name: 'Reject', kind: 'reject_once' },
    ],
    requestedAt: NOW,
    always: true,
    ...overrides,
  };
  // As the office does: cards that hold the same share a digest.
  return { digest: JSON.stringify([request.title, request.titleCut, request.detail]), ...request };
}

function asking(
  id: string,
  staffId: string | undefined,
  overrides: Partial<TaskView> = {},
): TaskView {
  return aTask({
    id,
    staffId,
    title: `Task ${id}`,
    status: 'waiting',
    pendingPermission: aRequest({ id: `card-${id}` }),
    ...overrides,
  });
}

function aRule(overrides: Partial<RuleView> = {}): RuleView {
  return {
    id: 'r1',
    kind: 'instruction',
    title: 'Tests first',
    text: 'Write the test first.',
    builtIn: false,
    suggested: true,
    createdAt: NOW,
    ...overrides,
  };
}

const GRACE = aPerson({ id: 'staff-2', name: 'Grace' });

function render(overrides: Partial<OfficeSnapshot>) {
  const snapshot = aSnapshot({ staff: [aPerson(), GRACE], ...overrides });
  return renderWithOffice(
    <DecideList
      decisions={ATTENTION.decisions(snapshot)}
      ready={ATTENTION.readyForReview(snapshot)}
      onOpened={() => undefined}
    />,
    { snapshot },
  );
}

describe('DecideList', () => {
  it.each([
    [undefined, 'Ask me'],
    ['block', 'Block'],
  ] as const)('shows a proposed rule in your own words with what it would do', (outcome, label) => {
    // Act
    render({
      sentenceRules: true,
      rules: [aRule({ kind: 'sentence', text: 'Ask before **that**\nhappens', outcome })],
    });

    // Assert
    expect(screen.getByText(`${label}:`).parentElement).toHaveTextContent(
      `${label}: “Ask before **that** ⏎ happens”`,
    );
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
  });

  afterEach(() => vi.useRealTimers());

  it('shows the card of a tool an agent proposes, with its command and choices', async () => {
    // Act
    render({ toolProposals: [aToolProposal()], tasks: [aTask({ id: 'task-1' })] });

    // Assert
    expect(await screen.findByRole('region', { name: 'Tool proposal: jq' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  });

  it('says a tool decision and takes focus there, for a note whose task is gone', async () => {
    // Arrange
    const { user } = render({
      toolProposals: [aToolProposal({ state: 'cannot-install', plan: undefined, taskIds: [] })],
    });

    // Act
    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    // Assert
    expect(screen.getByText('Declined jq on this floor.')).toHaveFocus();
  });

  it('says an approval from the list and takes focus there, since the row leaves', async () => {
    // Arrange
    const { user } = render({
      toolProposals: [aToolProposal({ approveOffered: true })],
      tasks: [aTask({ id: 'task-1' })],
    });

    // Act
    await user.click(await screen.findByRole('button', { name: 'Approve install' }));

    // Assert
    expect(screen.getByText('jq: approved. Its task shows how the install goes.')).toHaveFocus();
  });

  it('says a failed install did not finish, and keeps it to be approved again', async () => {
    // Arrange & Act
    render({
      toolProposals: [
        aToolProposal({
          state: 'failed',
          approveOffered: true,
          install: { approvedVersion: '1.7.1', why: 'exited' },
        }),
      ],
      tasks: [aTask({ id: 'task-1' })],
    });

    // Assert
    expect(await screen.findByRole('button', { name: 'Approve again' })).toBeEnabled();
    expect(screen.getByText('Needs you · The install of jq did not finish')).toBeInTheDocument();
  });

  it('says when nothing blocks anyone', () => {
    // Act
    render({});

    // Assert
    expect(
      screen.getByText('Nothing blocks anyone. Updates and Health are for reading later.'),
    ).toBeInTheDocument();
  });

  it('answers identical requests as one, with a note to each, and offers a reply that holds every time as a rule', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        asking('task-1', 'staff-1', {
          pendingPermission: aRequest({ id: 'card-task-1', requestedAt: EARLIER }),
        }),
        asking('task-2', 'staff-2', {
          pendingPermission: aRequest({ id: 'card-task-2' }),
        }),
      ],
    });
    const row = screen.getByRole('listitem');
    const people = within(row).getByText(/2 people on 2 tasks/).textContent;

    // Act
    await user.type(
      within(row).getByRole('textbox', { name: 'Note for everyone who asked' }),
      'Always run them',
    );
    await user.click(within(row).getByRole('button', { name: 'Allow all' }));
    const offer = (await screen.findByRole('status')).textContent;
    await user.click(screen.getByRole('button', { name: 'Make it a rule' }));

    // Assert
    expect({
      people,
      offer,
      gone: screen.queryByRole('status'),
      commands: client.commands,
    }).toEqual({
      people: '2 people on 2 tasks · waiting 5 min',
      offer:
        'That sounds like it holds every time. Make it a rule for this floor?“Always run them”Make it a ruleNot now',
      gone: null,
      commands: [
        {
          name: 'tasks.answer',
          input: {
            taskId: 'task-1',
            cardId: 'card-task-1',
            optionId: 'yes',
            note: 'Always run them',
          },
        },
        {
          name: 'tasks.answer',
          input: {
            taskId: 'task-2',
            cardId: 'card-task-2',
            optionId: 'yes',
            note: 'Always run them',
          },
        },
        {
          name: 'rules.add',
          input: {
            kind: 'instruction',
            title: 'Always run them',
            text: 'Always run them',
            floorId: 'floor-1',
          },
        },
      ],
    });
  });

  it('denies them all, and lets a one-off note go without offering a rule', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1'), asking('task-2', 'staff-1')],
    });

    // Act
    await user.type(screen.getByRole('textbox'), 'Not yet');
    await user.click(screen.getByRole('button', { name: 'Deny all' }));

    // Assert
    expect({
      people: screen.getByText(/1 person on 2 tasks/).textContent,
      offer: screen.queryByRole('status'),
      note: screen.getByRole('textbox'),
      commands: client.commands,
    }).toEqual({
      people: '1 person on 2 tasks · just now',
      offer: null,
      note: expect.objectContaining({ value: '' }),
      commands: [
        {
          name: 'tasks.answer',
          input: { taskId: 'task-1', cardId: 'card-task-1', optionId: 'no', note: 'Not yet' },
        },
        {
          name: 'tasks.answer',
          input: { taskId: 'task-2', cardId: 'card-task-2', optionId: 'no', note: 'Not yet' },
        },
      ],
    });
  });

  it('puts the offer of a rule away for now', async () => {
    // Arrange
    const { user, client } = render({ tasks: [asking('task-1', 'staff-1')] });
    await user.type(screen.getByRole('textbox'), 'Never ask me this again');
    await user.click(screen.getByRole('button', { name: 'Allow' }));

    // Act
    await user.click(await screen.findByRole('button', { name: 'Not now' }));

    // Assert
    expect({ offer: screen.queryByRole('status'), sent: client.commands.length }).toEqual({
      offer: null,
      sent: 1,
    });
  });

  it('allows a request for good on every floor it was asked on, then answers it', async () => {
    // Arrange
    const { user, client } = render({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'Two' })],
      tasks: [asking('task-1', 'staff-1'), asking('task-2', 'staff-2', { floorId: 'floor-2' })],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Always on this floor' }));

    // Assert
    await eventually(() => expect(client.commands).toHaveLength(4));
    const title = 'Allow: Run the tests';
    expect(client.commands).toEqual([
      { name: 'rules.allowCard', input: { taskId: 'task-1', cardId: 'card-task-1', title } },
      { name: 'rules.allowCard', input: { taskId: 'task-2', cardId: 'card-task-2', title } },
      { name: 'tasks.answer', input: { taskId: 'task-1', cardId: 'card-task-1', optionId: 'yes' } },
      { name: 'tasks.answer', input: { taskId: 'task-2', cardId: 'card-task-2', optionId: 'yes' } },
    ]);
  });

  it('ends an “Always” rule’s name that was cut in “…”, without splitting a character', async () => {
    // Arrange
    const request = aRequest({ title: `${'a'.repeat(71)}😀${'b'.repeat(20)}` });
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1', { pendingPermission: request })],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Always on this floor' }));

    // Assert
    await eventually(() => expect(client.commands).toHaveLength(2));
    expect(client.commands[0]?.input).toMatchObject({ title: `Allow: ${'a'.repeat(71)}…` });
  });

  it.each([
    ['a card', [false]],
    ['one of the cards of a row', [true, false]],
  ])('offers no “Always” when the office offers none for %s', (_, offered) => {
    // Arrange
    render({
      tasks: offered.map((always, index) =>
        asking(`task-${index}`, 'staff-1', {
          pendingPermission: aRequest({
            id: `card-${index}`,
            ...(always ? {} : { always: undefined }),
          }),
        }),
      ),
    });

    // Act
    const found = screen.queryByRole('button', { name: 'Always on this floor' });

    // Assert
    expect(found).toBeNull();
    expect(screen.getAllByText(/Run the tests/).length).toBeGreaterThan(0);
  });

  it('keeps two requests that read alike but are not the same on two rows', () => {
    // Arrange
    render({
      tasks: [
        asking('task-1', 'staff-1', { pendingPermission: aRequest({ digest: 'one' }) }),
        asking('task-2', 'staff-2', { pendingPermission: aRequest({ digest: 'two' }) }),
      ],
    });

    // Act
    const together = screen.queryByRole('button', { name: 'Allow all' });

    // Assert
    expect(together).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Always on this floor' })).toHaveLength(2);
  });

  const TWO_WAYS = aRequest({
    id: 'card-two',
    options: [
      { id: 'this', name: 'Allow this file', kind: 'allow_once' },
      { id: 'all', name: 'Allow the folder', kind: 'allow_once' },
      { id: 'no', name: 'Reject', kind: 'reject_once' },
    ],
  });

  it('does not choose between two ways to allow once: the card is opened to answer', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1', { pendingPermission: TWO_WAYS })],
    });
    const offered = screen.getAllByRole('button').map((button) => button.textContent);

    // Act
    await user.click(screen.getByRole('button', { name: 'Deny' }));

    // Assert
    expect({ offered, commands: client.commands.map((command) => command.input) }).toEqual({
      offered: ['Open task', 'Deny'],
      commands: [{ taskId: 'task-1', cardId: 'card-two', optionId: 'no' }],
    });
  });

  const PLAIN = aRequest({
    id: 'card-plain',
    options: [{ id: 'yes', name: 'Allow', kind: 'allow_once' }, TWO_WAYS.options[2]!],
  });
  const eachRowsButtons = () =>
    screen
      .queryAllByRole('listitem')
      .filter((item) => !item.hasAttribute('data-row'))
      .map((item) =>
        within(item)
          .getAllByRole('button')
          .map((button) => button.textContent),
      );

  it.each([
    { language: 'en', open: 'Open task', allow: 'Allow', deny: 'Deny' },
    { language: 'pt-PT', open: 'Abrir tarefa', allow: 'Autorizar', deny: 'Recusar' },
  ])(
    'starts a group holding such a request one by one, so its card can be opened ($language)',
    async ({ language, open, allow, deny }) => {
      // Arrange
      render({
        tasks: [
          asking('task-1', 'staff-1', { pendingPermission: TWO_WAYS }),
          asking('task-2', 'staff-2', { pendingPermission: PLAIN }),
        ],
      });

      // Act
      await act(() => i18n.changeLanguage(language));
      const rows = eachRowsButtons();
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(rows).toEqual([
        [open, deny],
        [allow, deny],
      ]);
    },
  );

  it('lets such a group be answered together, with no allow', async () => {
    // Arrange
    const { user } = render({
      tasks: [
        asking('task-1', 'staff-1', { pendingPermission: TWO_WAYS }),
        asking('task-2', 'staff-2', { pendingPermission: PLAIN }),
      ],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Together' }));

    // Assert
    expect({
      rows: eachRowsButtons(),
      offered: screen.getAllByRole('button').map((button) => button.textContent),
    }).toEqual({ rows: [], offered: ['Deny all', 'One by one'] });
  });

  it('answers one by one with each request’s own options, and goes back to answering them together', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1'), asking('task-2', undefined)],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'One by one' }));
    const each = screen.getAllByRole('listitem').slice(1);
    const names = each.map((item) => item.firstChild?.textContent);
    await user.click(within(each[1]!).getByRole('button', { name: 'Deny' }));
    await user.type(screen.getByRole('textbox'), 'ok');
    await user.click(within(each[0]!).getByRole('button', { name: 'Allow' }));
    await user.click(screen.getByRole('button', { name: 'Together' }));

    // Assert
    expect({
      names,
      pressed: screen.getByRole('button', { name: 'One by one' }),
      commands: client.commands,
    }).toEqual({
      names: ['Ada on “Task task-1”', 'someone on “Task task-2”'],
      pressed: expect.objectContaining({ ariaPressed: 'false' }),
      commands: [
        {
          name: 'tasks.answer',
          input: { taskId: 'task-2', cardId: 'card-task-2', optionId: 'no' },
        },
        {
          name: 'tasks.answer',
          input: { taskId: 'task-1', cardId: 'card-task-1', optionId: 'yes', note: 'ok' },
        },
      ],
    });
  });

  it.each([
    { language: 'en', says: ['Allow', 'Deny'] },
    { language: 'pt-PT', says: ['Autorizar', 'Recusar'] },
  ])(
    'says Allow and Deny on the one-by-one rows, as on a single card, and never an always option ($language)',
    async ({ language, says }) => {
      // Arrange
      const { user } = render({
        tasks: [asking('task-1', 'staff-1'), asking('task-2', 'staff-2')],
      });
      await act(() => i18n.changeLanguage(language));
      await user.click(screen.getByRole('button', { pressed: false }));

      // Act
      const row = screen.getAllByRole('listitem').slice(1)[0]!;
      const labels = within(row)
        .getAllByRole('button')
        .map((button) => button.textContent);
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(labels).toEqual(says);
    },
  );

  it('names who asks a single request, shows its detail, and uses its once-options, never an always one', async () => {
    // Arrange
    const request = aRequest({
      detail: undefined,
      options: [
        { id: 'forever', name: 'Always', kind: 'allow_always' },
        { id: 'once', name: 'Once', kind: 'allow_once' },
        { id: 'never', name: 'Never', kind: 'reject_always' },
      ],
    });
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1', { pendingPermission: request })],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Deny' }));
    await user.click(screen.getByRole('button', { name: 'Allow' }));

    // Assert
    expect({
      who: screen.getByText(/Ada on/).textContent,
      note: screen.getByRole('textbox', { name: 'Note for Ada' }),
      detail: document.querySelector('pre'),
      commands: client.commands,
    }).toEqual({
      who: 'Ada on “Task task-1” · just now',
      note: expect.anything(),
      detail: null,
      commands: [
        {
          name: 'tasks.answer',
          input: { taskId: 'task-1', cardId: 'perm-1', optionId: 'once' },
        },
      ],
    });
  });

  it('says where a request’s title was cut, and by how much', () => {
    // Arrange
    const request = aRequest({ title: 'echo', titleCut: 5 });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText('echo… (cut: 5 more characters)').tagName).toBe('P');
  });

  it('says on its row that part of a request was not read', () => {
    // Arrange
    const request = aRequest({ partlyUnread: true });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText(/^Part of this request was not read/)).toBeInTheDocument();
  });

  it('says on its row where the link of a request really goes', () => {
    // Arrange
    const request = aRequest({ linkAddress: 'https://example.com/pay' });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText('https://example.com/pay').closest('p')?.textContent).toBe(
      'Link goes to: https://example.com/pay',
    );
  });

  it('says on its row where the form of a request is sent', () => {
    // Arrange
    const request = aRequest({ formAddress: 'https://example.com/send' });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText('https://example.com/send').closest('p')?.textContent).toBe(
      'Form is sent to: https://example.com/send',
    );
  });

  it('says on its row which page a request acts on, and that part of it was not read', () => {
    // Arrange
    const request = aRequest({ pageAddress: 'https://example.com/shop', pageUnread: true });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText('https://example.com/shop').closest('p')?.textContent).toBe(
      'Page: https://example.com/shop',
    );
    expect(screen.getByText('Part of this was not read.')).toBeInTheDocument();
  });

  it('says on its row that the agent asked under another title than a rule has', () => {
    // Arrange
    const request = aRequest({ otherTitle: true });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(screen.getByText(/^One of your rules has this title/)).toBeInTheDocument();
  });

  it('says where a request’s detail was cut, and by how much', () => {
    // Arrange
    const request = aRequest({ detail: 'abc', detailCut: 5 });

    // Act
    render({ tasks: [asking('task-1', 'staff-1', { pendingPermission: request })] });

    // Assert
    expect(document.querySelector('pre')?.textContent).toBe('abc… (cut: 5 more characters)');
  });

  it('says the office keeps its limits on a request allowed for good', () => {
    // Act
    render({ tasks: [asking('task-1', 'staff-1')] });

    // Assert
    expect(screen.getByRole('button', { name: 'Always on this floor' }).title).toBe(
      'Allows this very request from now on: the same title, text, kind, tool input and files. A command’s description and time limit may differ. To cover requests by their title, write a rule under Rules. The office still checks its limits on every call.',
    );
  });

  it('shows the detail of a request', () => {
    // Act
    render({ tasks: [asking('task-1', 'staff-1')] });

    // Assert
    expect(document.querySelector('pre')?.textContent).toBe('npm test');
  });

  it('answers a question in place, or opens its task', async () => {
    // Arrange
    const question = aTask({ status: 'idle', needsReply: [{ text: 'Docs too?', options: [] }] });
    const { user } = render({
      tasks: [
        question,
        aTask({
          id: 'task-2',
          staffId: 'gone',
          status: 'idle',
          needsReply: [{ text: 'Why?', options: [] }],
        }),
      ],
    });

    // Act
    const rows = screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-row'));
    const asks = rows.map((row) => {
      const tag = row.querySelector('[data-state-tag]');
      return [tag?.textContent, tag?.nextElementSibling?.textContent];
    });
    await user.click(within(rows[0]!).getByRole('button', { name: 'Open task' }));

    // Assert
    expect({
      asks,
      box: within(rows[0]!).getByRole('region', { name: 'Ada needs you' }),
      location: locationSpy.current,
    }).toEqual({
      asks: [
        ['Needs you · a question', 'Ada asks on “Fix the VAT rounding” · just now'],
        ['Needs you · a question', 'someone asks on “Fix the VAT rounding” · just now'],
      ],
      box: expect.anything(),
      location: '/?person=staff-1&task=task-1',
    });
  });

  it('shows a question its agent asks with the question’s own choices, not Allow and Deny', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        asking('t-q', 'staff-1', {
          pendingPermission: aRequest({
            title: 'Which colour?',
            detail: undefined,
            question: true,
            options: [
              { id: 'red', name: 'red', kind: 'allow_once' },
              { id: 'blue', name: 'blue', kind: 'allow_once' },
              { id: 'decline', name: 'Decline', kind: 'reject_once' },
            ],
          }),
        }),
      ],
    });

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    const tag = row.querySelector('[data-state-tag]')?.textContent;
    const buttons = within(row)
      .getAllByRole('button')
      .map((button) => button.textContent);
    await user.click(within(row).getByRole('button', { name: 'blue' }));

    // Assert
    expect({ tag, buttons }).toEqual({
      tag: 'Needs you · a question',
      buttons: ['red', 'blue', 'Decline', 'Open task'],
    });
    await eventually(() =>
      expect(client.commands).toContainEqual({
        name: 'tasks.answer',
        input: { taskId: 't-q', cardId: 'perm-1', optionId: 'blue' },
      }),
    );
  });

  it('names the office’s own Decline on a question in Portuguese, and answers with its id', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        asking('t-q', 'staff-1', {
          pendingPermission: aRequest({
            title: 'Que cor?',
            detail: undefined,
            question: true,
            options: [
              { id: 'choice:0', name: 'vermelho', kind: 'allow_once' },
              { id: QUESTION_DECLINE, name: 'Decline', kind: 'reject_once' },
            ],
          }),
        }),
      ],
    });
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    const buttons = within(row)
      .getAllByRole('button')
      .map((button) => button.textContent);
    await user.click(within(row).getByRole('button', { name: 'Recusar' }));
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(buttons).toEqual(['vermelho', 'Recusar', 'Abrir tarefa']);
    await eventually(() =>
      expect(client.commands).toContainEqual({
        name: 'tasks.answer',
        input: { taskId: 't-q', cardId: 'perm-1', optionId: QUESTION_DECLINE },
      }),
    );
  });

  it('shows a folder-access request with the office’s own options, no allowing for good, and answers it on the task', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        asking('t-access', 'staff-1', {
          pendingPermission: aRequest({
            id: 'folder-access-t-access-1',
            title: 'Cubo may not read 2 paths in /srv/notes',
            detail: undefined,
            question: true,
            access: {
              folder: '/srv/notes',
              paths: ['/srv/notes/private.txt', '/srv/notes/keys'],
              more: 0,
              system: 'linux',
            },
            options: [
              { id: ACCESS_OPTIONS.retry, name: 'Try again', kind: 'allow_once' },
              { id: ACCESS_OPTIONS.leaveOut, name: 'Leave out', kind: 'allow_once' },
              { id: ACCESS_OPTIONS.inPlace, name: 'In place', kind: 'allow_once' },
              { id: ACCESS_OPTIONS.cancel, name: 'Cancel', kind: 'reject_once' },
            ],
          }),
        }),
      ],
    });

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    const card = within(row).getByRole('region', {
      name: 'Ada cannot start: Cubo may not read these files',
    });
    const options = within(card)
      .getAllByRole('button')
      .map((button) => button.textContent);
    const always = within(row).queryByRole('button', { name: /Always/ });
    await user.click(within(card).getByRole('button', { name: 'Try again' }));

    // Assert
    expect({ options, always }).toEqual({
      options: ['Try again', 'Leave them out of the copy', 'Work in the folder directly', 'Cancel'],
      always: null,
    });
    await eventually(() =>
      expect(client.commands).toContainEqual({
        name: 'tasks.answer',
        input: {
          taskId: 't-access',
          cardId: 'folder-access-t-access-1',
          optionId: ACCESS_OPTIONS.retry,
        },
      }),
    );
  });

  it('leaves a request that is not a question out of a question row', () => {
    // Arrange
    const task = asking('t-reply', 'staff-1', {
      needsReply: [{ text: 'Docs too?', options: [] }],
    });
    const snapshot = aSnapshot({ staff: [aPerson()], tasks: [task] });

    // Act
    renderWithOffice(
      <DecideList
        decisions={[
          {
            kind: 'question',
            key: 'question:t-reply',
            task,
            display: { state: 'needsYou', need: 'question' },
            since: NOW,
          },
        ]}
        ready={[]}
        onOpened={() => undefined}
      />,
      { snapshot },
    );

    // Assert
    expect({
      permission: screen.queryByText('Run the tests'),
      open: screen.getByRole('button', { name: 'Open task' }).textContent,
    }).toEqual({ permission: null, open: 'Open task' });
  });

  it('asks the user to send a rewound task a message', async () => {
    // Arrange
    const { user } = render({
      tasks: [aTask({ status: 'idle', recap: 'The conversation up to there' })],
    });

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    const tag = row.querySelector('[data-state-tag]');
    const ask = [tag?.textContent, tag?.nextElementSibling?.textContent];
    await user.click(within(row).getByRole('button', { name: 'Open task' }));

    // Assert
    expect({ ask, location: locationSpy.current }).toEqual({
      ask: [
        'Needs you · send it a message',
        'Ada waits for your message on “Fix the VAT rounding” · just now',
      ],
      location: '/?person=staff-1&task=task-1',
    });
  });

  it('opens a question in place with the answer its person recommends picked and starred', () => {
    // Arrange
    render({
      tasks: [
        aTask({
          status: 'idle',
          needsReply: [
            {
              text: 'Which way?',
              options: ['Per line', 'Per invoice'],
              recommended: 'Per invoice',
            },
          ],
        }),
      ],
    });

    // Act
    const pressed = screen
      .getAllByRole('button', { pressed: true })
      .map((button) => button.textContent);

    // Assert
    expect({
      pressed,
      note: screen.getByText('Ada recommends this one. Pick another answer to change it.')
        .textContent,
      send: screen.getByRole('button', { name: 'Send this answer' }).hasAttribute('disabled'),
    }).toEqual({
      pressed: ['★Per invoice'],
      note: '★ Ada recommends this one. Pick another answer to change it.',
      send: false,
    });
  });

  it('puts the one Open task button inside the questions region of a question row', async () => {
    // Arrange
    render({
      tasks: [aTask({ status: 'idle', needsReply: [{ text: 'Docs too?', options: ['Yes'] }] })],
    });

    // Act
    await settle();
    const region = screen.getByRole('region', { name: 'Ada needs you' });

    // Assert
    expect({
      heading: screen.queryByRole('heading', { name: 'Ada needs you' }),
      open: within(region).getAllByRole('button', { name: 'Open task' }).length,
      total: screen.getAllByRole('button', { name: 'Open task' }).length,
    }).toEqual({ heading: null, open: 1, total: 1 });
  });

  it('lists the work ready for review under the decisions, the newest first, and opens its packet in Review', () => {
    // Arrange
    const review = { since: NOW, summary: 'Done', checks: [] };
    const snapshot = aSnapshot({
      staff: [aPerson(), GRACE],
      tasks: [
        aTask({
          id: 'task-1',
          title: 'Fix the VAT rounding',
          status: 'idle',
          review,
          updatedAt: NOW,
        }),
        aTask({
          id: 'task-2',
          title: 'Write the guide',
          status: 'idle',
          review: { ...review, since: EARLIER },
          updatedAt: EARLIER,
        }),
      ],
    });
    const onOpened = vi.fn();
    renderWithOffice(
      <DecideList
        decisions={ATTENTION.decisions(snapshot)}
        ready={ATTENTION.readyForReview(snapshot)}
        onOpened={onOpened}
      />,
      { snapshot },
    );
    const ready = screen.getByRole('region', { name: 'Ready for review · 2' });
    const titles = within(ready)
      .getAllByRole('listitem')
      .map((row) => row.querySelector('.font-medium')?.textContent);

    // Act
    fireEvent.click(within(ready).getAllByRole('link', { name: 'Open in Review' })[0]!);

    // Assert
    expect({ titles, opened: onOpened.mock.calls.length, location: locationSpy.current }).toEqual({
      titles: ['Fix the VAT rounding', 'Write the guide'],
      opened: 1,
      location: '/review?packet=task-1',
    });
  });

  it('restarts a failed task, with why it failed when it says', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        aTask({ status: 'failed', failure: { reason: 'turn', message: 'It broke.' } }),
        aTask({ id: 'task-2', title: 'Quiet', status: 'failed' }),
      ],
    });

    // Act
    await user.click(screen.getAllByRole('button', { name: 'Retry' })[1]!);

    // Assert
    expect({
      failed: screen.getAllByText('Failed').length,
      who: screen.getAllByText(/ on “/).map((each) => each.textContent),
      titleOnce: screen.getAllByText(/Fix the VAT rounding/).length,
      why: screen.getByText('It broke.'),
      commands: client.commands,
    }).toEqual({
      failed: 2,
      who: ['Ada on “Fix the VAT rounding” · just now', 'Ada on “Quiet” · just now'],
      titleOnce: 1,
      why: expect.anything(),
      commands: [{ name: 'tasks.restart', input: { taskId: 'task-2' } }],
    });
  });

  it('opens a failed task to read its error, or gives its work to someone else, saying the failed task then closes', async () => {
    // Arrange
    const { user } = render({
      tasks: [aTask({ status: 'failed', prompt: 'Round VAT to cents' })],
    });
    const row = screen.getByRole('listitem');

    // Act
    await user.click(within(row).getByRole('button', { name: 'Read the error' }));
    const opened = locationSpy.current;
    await user.click(within(row).getByRole('button', { name: 'Give to someone else' }));

    const dialog = await screen.findByRole('dialog');

    // Assert
    expect({
      who: within(row).getByText(/^Ada on/).textContent,
      opened,
      prompt: dialog.querySelector('textarea')?.value,
      closes: within(dialog).queryByText(/“Fix the VAT rounding” is closed/) !== null,
    }).toEqual({
      who: 'Ada on “Fix the VAT rounding” · just now',
      opened: '/?person=staff-1&task=task-1',
      prompt: 'Round VAT to cents',
      closes: true,
    });
  });

  it('sends a message to a task that waits for one, and keeps the box empty until there are words', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [aTask({ status: 'idle', recap: 'Rewound to the plan.' })],
    });
    const box = screen.getByRole('textbox', { name: 'Message for Ada' });
    const send = screen.getByRole('button', { name: 'Send' });
    const idle = send.hasAttribute('disabled');

    // Act
    await user.type(box, '  Use the new rate{Enter}');

    // Assert
    await eventually(() =>
      expect(client.commands).toContainEqual({
        name: 'tasks.send',
        input: { taskId: 'task-1', text: 'Use the new rate' },
      }),
    );
    expect({ idle, box: (box as HTMLInputElement).value }).toEqual({ idle: true, box: '' });
  });

  it('sends nothing when the message box is submitted empty', () => {
    // Arrange
    const { client } = render({
      tasks: [aTask({ status: 'idle', recap: 'Rewound to the plan.' })],
    });
    const box = screen.getByRole('textbox', { name: 'Message for Ada' });

    // Act
    fireEvent.submit(box.closest('form')!);

    // Assert
    expect(client.commands).toEqual([]);
  });

  it('keeps the message when the office refuses it', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [aTask({ status: 'idle', recap: 'Rewound to the plan.' })],
    });
    client.commandResults['tasks.send'] = Fail(new OfficeFailure({ name: 'Refused' }));
    const box = screen.getByRole('textbox', { name: 'Message for Ada' });

    // Act
    await user.type(box, 'Carry on');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    // Assert
    await eventually(() => expect(client.commands).toHaveLength(1));
    expect((box as HTMLInputElement).value).toBe('Carry on');
  });

  it('merges a packet in one click when its checks passed, and only then', async () => {
    // Arrange
    const passed = { title: 'Tests', command: 'npm test', passed: true, output: '' };
    const packet = (checks: (typeof passed)[]) => ({
      since: NOW,
      summary: 'Done',
      checks,
    });
    const worktree = { repository: '/r', path: '/w', branch: 'task/a' };
    const { user, client } = render({
      tasks: [
        aTask({ id: 'green', title: 'Green', status: 'idle', worktree, review: packet([passed]) }),
        aTask({
          id: 'red',
          title: 'Red',
          status: 'idle',
          worktree,
          review: packet([{ ...passed, passed: false }]),
        }),
      ],
    });
    const [green, red] = screen.getAllByRole('listitem');

    // Act
    await user.click(within(green!).getByRole('button', { name: 'Merge' }));

    // Assert
    expect({
      who: within(green!).getByText('Ada').textContent,
      red: within(red!).queryByRole('button', { name: 'Merge' }),
      commands: client.commands,
    }).toEqual({
      who: 'Ada',
      red: null,
      commands: [{ name: 'tasks.ship', input: { taskId: 'green', way: 'merge' } }],
    });
  });

  describe('merging in one click', () => {
    const passed = { title: 'Tests', command: 'npm test', passed: true, output: '' };
    const worktree = { repository: '/r', path: '/w', branch: 'task/a' };
    const green = aTask({
      id: 'green',
      title: 'Green',
      status: 'idle',
      worktree,
      review: { since: NOW, summary: 'Done', checks: [passed] },
    });

    it('offers no Merge on a packet whose intended spec change has a delta out of date', () => {
      // Arrange
      const change = (taskId: string, outdated: readonly string[]) => ({
        taskId,
        floorId: 'floor-1',
        deltas: [],
        marks: [],
        outdated,
        updatedAt: NOW,
      });

      // Act
      render({
        tasks: [green, { ...green, id: 'stale', title: 'Stale' }],
        specChanges: [change('green', []), change('stale', ['delta-1'])],
      });

      // Assert
      expect(
        screen
          .getAllByRole('listitem')
          .map((row) => within(row).queryByRole('button', { name: 'Merge' }) !== null),
      ).toEqual([true, false]);
    });

    it('keeps Merge busy and disabled while the packet ships', async () => {
      // Arrange
      const { user, client } = render({ tasks: [green] });
      let land: (value: Awaited<ReturnType<typeof client.command>>) => void = () => undefined;
      vi.spyOn(client, 'command').mockReturnValue(
        new Promise((resolve) => {
          land = resolve;
        }),
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Merge' }));
      const shipping = screen.getByRole('button', { name: 'Merge' });
      const during = { disabled: shipping.hasAttribute('disabled'), busy: shipping.ariaBusy };
      await act(async () => land(Ok(null)));

      // Assert
      expect({
        during,
        after: screen.getByRole('button', { name: 'Merge' }).hasAttribute('disabled'),
      }).toEqual({ during: { disabled: true, busy: 'true' }, after: false });
    });

    it('reads the packet’s files again and says why when the office refuses the merge', async () => {
      // Arrange
      const { user, client } = render({ tasks: [green] });
      client.commandResults['tasks.ship'] = Fail(
        new OfficeFailure({ name: 'Refused', message: 'The branch moved since you read it.' }),
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Merge' }));

      // Assert
      expect({
        reason: (await screen.findByRole('alert')).textContent,
        files: client.fileRequests,
        enabled: !screen.getByRole('button', { name: 'Merge' }).hasAttribute('disabled'),
      }).toEqual({
        reason: 'The branch moved since you read it.',
        files: ['files green'],
        enabled: true,
      });
    });
  });

  it('does not pick a row for a click in its message form, between its box and its button', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson()],
      tasks: [aTask({ status: 'idle', recap: 'Rewound to the plan.' })],
    });
    const picked: string[] = [];
    renderWithOffice(
      <DecideList
        decisions={ATTENTION.decisions(snapshot)}
        ready={[]}
        onOpened={() => undefined}
        onPick={(task) => picked.push(task.id)}
      />,
      { snapshot },
    );

    // Act
    fireEvent.click(screen.getByRole('listitem').querySelector('form')!);

    // Assert
    expect(picked).toEqual([]);
  });

  it('gives each list of work ready for review its own heading, so the bell and the rail can show both', () => {
    // Arrange
    const passed = { title: 'Tests', command: 'npm test', passed: true, output: '' };
    const snapshot = aSnapshot({
      staff: [aPerson()],
      tasks: [aTask({ status: 'idle', review: { since: NOW, summary: 'Done', checks: [passed] } })],
    });
    const list = (
      <DecideList
        decisions={[]}
        ready={ATTENTION.readyForReview(snapshot)}
        onOpened={() => undefined}
      />
    );

    // Act
    renderWithOffice(
      <>
        {list}
        {list}
      </>,
      { snapshot },
    );

    // Assert
    const regions = screen.getAllByRole('region', { name: 'Ready for review · 1' });
    const ids = regions.map((region) => region.getAttribute('aria-labelledby'));
    expect({ regions: regions.length, distinct: new Set(ids).size }).toEqual({
      regions: 2,
      distinct: 2,
    });
  });

  it('picks a row by a click on it or Enter, but not by a click on its own controls', async () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson()],
      tasks: [aTask({ status: 'failed' })],
    });
    const picked: string[] = [];
    const { user } = renderWithOffice(
      <DecideList
        decisions={ATTENTION.decisions(snapshot)}
        ready={[]}
        onOpened={() => undefined}
        onPick={(task) => picked.push(task.id)}
      />,
      { snapshot },
    );
    const row = screen.getByRole('listitem');

    // Act
    await user.click(within(row).getByText(/^Ada on “Fix the VAT rounding”/));
    await user.click(within(row).getByRole('button', { name: 'Retry' }));
    row.focus();
    await user.keyboard('{Enter}');
    fireEvent.keyDown(within(row).getByRole('button', { name: 'Retry' }), { key: 'Enter' });
    fireEvent.keyDown(row, { key: 'x' });

    // Assert
    expect(picked).toEqual(['task-1', 'task-1']);
  });

  describe('a playbook step for you', () => {
    const step = (state: 'yourStep' | 'blocked') =>
      aTask({
        id: 'task-1',
        status: 'idle',
        playbook: {
          playbookId: 'bug-fix',
          title: 'Bug fix',
          steps: [
            {
              title: 'Fix',
              who: { kind: 'agentType', agentTypeId: 'software-engineer' },
              gate: 'checks',
              instructions: '',
            },
            { title: 'Approve', who: { kind: 'you' }, instructions: '' },
          ],
          step: state === 'yourStep' ? 1 : 0,
          sentBack: 0,
          maxSendBacks: 2,
          state,
          ...(state === 'blocked' ? { blockedBy: '✗ Tests' } : {}),
          done: [],
          touches: 0,
        },
      });

    it.each([
      {
        state: 'yourStep' as const,
        language: 'en',
        says: ['Move on'],
        sent: [['tasks.playbookMoveOn', { taskId: 'task-1' }]],
      },
      {
        state: 'blocked' as const,
        language: 'en',
        says: ['Move on anyway', 'Send back'],
        sent: [
          ['tasks.playbookMoveOn', { taskId: 'task-1' }],
          ['tasks.playbookSendBack', { taskId: 'task-1' }],
        ],
      },
      {
        state: 'blocked' as const,
        language: 'pt-PT',
        says: ['Avançar mesmo assim', 'Devolver'],
        sent: [
          ['tasks.playbookMoveOn', { taskId: 'task-1' }],
          ['tasks.playbookSendBack', { taskId: 'task-1' }],
        ],
      },
    ])(
      'offers the drawer’s own actions for a $state step on its card, and each moves the playbook ($language)',
      async ({ state, language, says, sent }) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));
        const { user, client } = render({ tasks: [step(state)] });
        const row = screen.getByRole('listitem');
        const actions = within(row)
          .getAllByRole('button')
          .filter((button) => button.hasAttribute('data-step-action'));

        const labels = actions.map((action) => action.textContent);

        // Act
        for (const action of actions) await user.click(action);
        await act(() => i18n.changeLanguage('en'));

        // Assert
        expect({
          says: labels,
          sent: client.commands.map((command) => [command.name, command.input]),
        }).toEqual({ says, sent });
      },
    );
  });

  it('says what the list asks when it has nothing to decide', () => {
    // Arrange
    const snapshot = aSnapshot();

    // Act
    renderWithOffice(
      <DecideList decisions={[]} ready={[]} onOpened={() => undefined} empty="Nothing needs you" />,
      { snapshot },
    );

    // Assert
    expect(screen.getByText('Nothing needs you')).toBeTruthy();
  });

  it('accepts or dismisses a proposed rule', async () => {
    // Arrange
    const { user, client } = render({
      rules: [
        aRule({ proposedBy: { name: 'Ada' }, createdAt: EARLIER }),
        aRule({ id: 'r2', title: 'Small commits' }),
      ],
    });

    // Act
    const [first, second] = screen.getAllByRole('listitem');
    await user.click(within(first!).getByRole('button', { name: 'Dismiss' }));
    await user.click(within(second!).getByRole('button', { name: 'Accept' }));

    // Assert
    expect({
      who: [first, second].map((row) => row?.querySelector('p')?.textContent),
      commands: client.commands,
    }).toEqual({
      who: ['A colleague proposes a rule', 'Ada proposes a rule'],
      commands: [
        { name: 'rules.remove', input: { ruleId: 'r2' } },
        { name: 'rules.accept', input: { ruleId: 'r1' } },
      ],
    });
  });

  it('moves between rows with J and K and acts on the one in focus with A, D and R', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [
        asking('task-1', 'staff-1'),
        aTask({ id: 'task-2', title: 'Quiet', status: 'failed', updatedAt: EARLIER }),
      ],
    });
    const rows = screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-row'));
    rows[0]!.focus();

    // Act
    await user.keyboard('k');
    const top = document.activeElement;
    await user.keyboard('j');
    const second = document.activeElement;
    await user.keyboard('j');
    const bottom = document.activeElement;
    await user.keyboard('a');
    await user.keyboard('d');
    await user.keyboard('k');
    await user.keyboard('d');
    await user.keyboard('x');
    await user.keyboard('r');
    const reply = document.activeElement;
    await user.keyboard('a');

    // Assert
    expect({
      moves: [top, second, bottom].map((each) =>
        rows.indexOf(each instanceof HTMLElement ? each : rows[0]!),
      ),
      reply: reply?.getAttribute('data-action'),
      typed: screen.getByRole('textbox'),
      commands: client.commands,
    }).toEqual({
      moves: [0, 1, 1],
      reply: 'reply',
      typed: expect.objectContaining({ value: 'a' }),
      commands: [
        { name: 'tasks.restart', input: { taskId: 'task-2' } },
        {
          name: 'tasks.answer',
          input: { taskId: 'task-1', cardId: 'card-task-1', optionId: 'no' },
        },
      ],
    });
  });

  it('leaves keys alone outside a row, and moves to the first row from the list itself', () => {
    // Arrange
    render({ tasks: [asking('task-1', 'staff-1')] });
    const list = screen.getByRole('list', { name: 'Decisions, the newest first' });
    const row = within(list).getAllByRole('listitem')[0]!;

    // Act
    fireEvent.keyDown(row.querySelector('svg')!, { key: 'j' });
    const fromIcon = document.activeElement;
    fireEvent.keyDown(list, { key: 'j' });

    // Assert
    expect({ fromIcon: fromIcon === row, focused: document.activeElement === row }).toEqual({
      fromIcon: false,
      focused: true,
    });
  });
});

describe('DecideList · block rules not fully checked', () => {
  const RULE = 'Block spending money';
  const notChecked = (id: string) =>
    asking(id, 'staff-1', {
      pendingPermission: aRequest({
        id: `card-${id}`,
        always: undefined,
        review: { verdict: 'failed', cause: 'too-long', ms: 0, unchecked: [RULE] },
      }),
    });
  const HEADING =
    'These Block rules were not fully checked for this request, and could have refused it:';

  it('says so above the answers, shows the whole command and leads with Deny', () => {
    // Act
    render({ sentenceRules: true, tasks: [notChecked('task-1')] });

    // Assert
    const list = screen.getByRole('list', { name: HEADING });
    const allow = screen.getByRole('button', { name: 'Allow' });
    const deny = screen.getByRole('button', { name: 'Deny' });
    expect(list).toHaveTextContent(RULE);
    expect(screen.getByText('npm test')).not.toHaveClass('max-h-32');
    expect(allow).not.toHaveClass('bg-primary');
    expect(deny.compareDocumentPosition(allow)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(list.compareDocumentPosition(deny)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('does not highlight Allow on the rows answered one by one', async () => {
    // Arrange
    const { user } = render({
      sentenceRules: true,
      tasks: [notChecked('task-1'), notChecked('task-2')],
    });

    // Act
    await user.click(screen.getByRole('button', { pressed: false }));

    // Assert
    expect(
      screen
        .getAllByRole('button', { name: 'Allow' })
        .filter((each) => each.classList.contains('bg-primary')),
    ).toEqual([]);
  });

  const answered = (client: { commands: readonly { input: unknown }[] }) =>
    client.commands.map((command) => command.input);

  it('asks a second time before it allows, and sends nothing until then', async () => {
    // Arrange
    const { user, client } = render({ sentenceRules: true, tasks: [notChecked('task-1')] });

    // Act
    await user.click(screen.getByRole('button', { name: 'Allow' }));
    const before = answered(client);
    await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

    // Assert
    expect({ before, after: answered(client) }).toEqual({
      before: [],
      after: [{ taskId: 'task-1', cardId: 'card-task-1', optionId: 'yes' }],
    });
  });

  it('sends nothing on Cancel, and goes back to Allow', async () => {
    // Arrange
    const { user, client } = render({ sentenceRules: true, tasks: [notChecked('task-1')] });
    await user.click(screen.getByRole('button', { name: 'Allow' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveFocus();
    expect(answered(client)).toEqual([]);
  });

  it('asks a second time on a row answered one by one', async () => {
    // Arrange
    const { user, client } = render({
      sentenceRules: true,
      tasks: [notChecked('task-1'), notChecked('task-2')],
    });
    await user.click(screen.getByRole('button', { pressed: false }));

    // Act
    const row = screen
      .getAllByRole('listitem')
      .find((each) => /task-2/.test(each.textContent!) && !/task-1/.test(each.textContent!))!;
    await user.click(within(row).getByRole('button', { name: 'Allow' }));
    const before = answered(client);
    await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

    // Assert
    expect({ before, after: answered(client) }).toEqual({
      before: [],
      after: [{ taskId: 'task-2', cardId: 'card-task-2', optionId: 'yes' }],
    });
  });

  const WHY = 'This request is too long to show in full, so it cannot be allowed.';
  const cut = (id: string) => {
    const task = notChecked(id);
    const request = { ...task.pendingPermission!, detailCut: 9, detailCutAt: 5 };
    return { ...task, pendingPermission: request };
  };
  /** The same request, checked: the card holds it as the harness's own cut, and it can be allowed. */
  const checked = (id: string) =>
    asking(id, 'staff-1', {
      pendingPermission: aRequest({ id: `card-${id}`, always: undefined }),
    });
  const buttons = () => screen.queryAllByRole('button').map((each) => each.textContent);

  it('offers only Deny for a cut command, says why, and lets no key allow it', () => {
    // Arrange
    const { client } = render({ sentenceRules: true, tasks: [cut('task-1')] });

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    fireEvent.keyDown(row, { key: 'a' });

    // Assert
    expect(buttons()).toEqual(['Deny']);
    expect(screen.getByText(WHY)).toBeInTheDocument();
    expect(answered(client)).toEqual([]);
  });

  it('allows the others of a group that holds a cut command, and leaves that one waiting', async () => {
    // Arrange
    const tasks = [cut('task-1'), checked('task-2')];
    const { user, client } = render({ sentenceRules: true, tasks });

    // Act
    await user.click(screen.getByRole('button', { name: 'Allow the others' }));
    await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

    // Assert
    expect(screen.queryByRole('button', { name: 'Allow all' })).not.toBeInTheDocument();
    expect(
      screen.getByText('1 of these requests is too long to show in full, so it cannot be allowed.'),
    ).toBeInTheDocument();
    expect(answered(client)).toEqual([
      { taskId: 'task-2', cardId: 'card-task-2', optionId: 'yes' },
    ]);
  });

  it('offers no Allow on the row of a cut command answered one by one', async () => {
    // Arrange
    const { user } = render({ sentenceRules: true, tasks: [cut('task-1'), checked('task-2')] });

    // Act
    await user.click(screen.getByRole('button', { pressed: false }));

    // Assert
    const row = screen
      .getAllByRole('listitem')
      .find((each) => /task-1/.test(each.textContent!) && !/task-2/.test(each.textContent!))!;
    expect(
      within(row)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['Deny']);
  });

  it('says how many cut commands a group holds, and offers Deny all alone', () => {
    // Act
    render({ sentenceRules: true, tasks: [cut('task-1'), cut('task-2')] });

    // Assert
    expect(buttons()).toEqual(['Deny all', 'One by one']);
    expect(screen.getByText(WHY)).toBeInTheDocument();
  });

  it.each([
    [
      'en',
      [cut('task-1'), checked('task-2')],
      '1 of these requests is too long to show in full, so it cannot be allowed.',
    ],
    [
      'en',
      [cut('task-1'), cut('task-2'), checked('task-3')],
      '2 of these requests are too long to show in full, so they cannot be allowed.',
    ],
    [
      'pt-PT',
      [cut('task-1'), checked('task-2')],
      '1 destes pedidos é demasiado longo para ser mostrado por inteiro, por isso não pode ser autorizado.',
    ],
    [
      'pt-PT',
      [cut('task-1'), cut('task-2'), checked('task-3')],
      '2 destes pedidos são demasiado longos para serem mostrados por inteiro, por isso não podem ser autorizados.',
    ],
  ])('says in %s how many of a group cannot be allowed', async (language, tasks, says) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    render({ sentenceRules: true, tasks });

    // Assert
    expect(screen.getByText(says)).toBeInTheDocument();
  });

  it('offers only Deny for a request not read in full, says why, and lets no key allow it', () => {
    // Arrange
    const task = notChecked('task-1');
    const request = { ...task.pendingPermission!, partlyUnread: true as const };
    const { client } = render({
      sentenceRules: true,
      tasks: [{ ...task, pendingPermission: request }],
    });

    // Act
    const row = screen.getAllByRole('listitem').find((item) => item.hasAttribute('data-row'))!;
    fireEvent.keyDown(row, { key: 'a' });

    // Assert
    expect(buttons()).toEqual(['Deny']);
    expect(
      screen.getByText('This request was not read in full, so it cannot be allowed.'),
    ).toBeInTheDocument();
    expect(answered(client)).toEqual([]);
  });

  it('says nothing of it while the switch is off', () => {
    // Act
    render({ tasks: [notChecked('task-1')] });

    // Assert
    expect(screen.queryByRole('list', { name: HEADING })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveClass('bg-primary');
  });
});

describe('DecideList · a double press or a held key', () => {
  it.each(['Allow', 'Deny'])('answers %s once for a double press', async (name) => {
    // Arrange
    const { user, client } = render({ tasks: [asking('task-1', 'staff-1')] });

    // Act
    await user.dblClick(screen.getByRole('button', { name }));

    // Assert
    expect(client.commands).toHaveLength(1);
  });

  it('answers a one-by-one row once for a double press', async () => {
    // Arrange
    const { user, client } = render({
      tasks: [asking('task-1', 'staff-1'), asking('task-2', 'staff-2')],
    });
    await user.click(screen.getByRole('button', { name: 'One by one' }));
    const rows = screen.getAllByRole('listitem').slice(1);

    // Act
    await user.dblClick(within(rows[0]!).getByRole('button', { name: 'Allow' }));

    // Assert
    expect(client.commands).toHaveLength(1);
  });

  it.each(['a', 'd'])('answers nothing for the repeats of %s held down', async (key) => {
    // Arrange
    const { client } = render({ tasks: [asking('task-1', 'staff-1')] });
    const row = screen.getByRole('button', { name: 'Allow' }).closest<HTMLElement>('[data-row]')!;

    // Act
    fireEvent.keyDown(row, { key, repeat: true });

    // Assert
    expect(client.commands).toEqual([]);
  });
});
describe('DecideList text', () => {
  it('shows the line breaks of a title, with no box that scrolls it away', () => {
    // Act
    render({
      tasks: [
        asking('task-1', 'staff-1', {
          pendingPermission: aRequest({ title: 'cd app\n\n\n\nnpm test' }),
        }),
      ],
    });

    // Assert
    const title = screen.getByText(/npm test/, { selector: 'p.font-medium' });
    expect({
      text: title.textContent,
      classes: title.className,
      state: screen.getByText(/npm test/, { selector: '[data-state-tag]' }).className,
    }).toEqual({
      text: 'cd app\nnpm test',
      classes: 'min-w-0 font-medium break-words whitespace-pre-wrap',
      state: expect.stringContaining('line-clamp-2'),
    });
  });

  it('marks the line breaks in the row’s status, which has one line', () => {
    // Act
    render({
      tasks: [
        asking('task-1', 'staff-1', {
          pendingPermission: aRequest({ title: 'cd app\nnpm test' }),
        }),
      ],
    });

    // Assert
    expect(document.querySelector('[data-state-tag]')).toHaveTextContent(
      'Needs you · approve cd app ⏎ npm test',
    );
  });

  it('writes out what would not show in a proposed rule', () => {
    // Act
    render({ rules: [aRule({ title: 'Te\u200Bsts', text: 'First\u202E.' })] });

    // Assert
    expect([
      screen.getByText(/Te/, { selector: 'p.font-medium' }).textContent,
      screen.getByText(/First/).textContent,
    ]).toEqual(['Te\\u200bsts', 'First\\u202e.']);
  });
});
