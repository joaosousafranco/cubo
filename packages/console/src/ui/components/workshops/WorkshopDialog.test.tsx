import type { WorkshopView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { type DialogRequest, useDialogs } from '../dialogs/DialogsContext';
import { WorkshopsList } from './WorkshopsList';

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

const aWorkshop = (overrides: Partial<WorkshopView> = {}): WorkshopView => ({
  id: 'w-1',
  kind: 'skill',
  title: 'lint',
  startedAt: NOW,
  working: false,
  ...overrides,
});

const DRAFT = '---\nname: lint\ndescription: Lints\n---\nRun the linter.';

describe('WorkshopDialog', () => {
  it('starts a workshop on the floor shown with the first message, then shows it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill' }} />,
      { client },
    );
    await screen.findByRole('dialog', { name: 'New skill with an agent' });

    // Act
    await user.type(screen.getByLabelText('What should this skill teach?'), 'A lint skill{Enter}');
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ workshops: [aWorkshop()] }) }));

    // Assert
    expect({
      sent: client.commands[0],
      title: (await screen.findByRole('dialog', { name: 'lint' })) !== null,
      nothing: screen.getByText(/Nothing written yet/) !== null,
    }).toEqual({
      sent: {
        name: 'workshops.start',
        input: { kind: 'skill', text: 'A lint skill', floorId: 'floor-1' },
      },
      title: true,
      nothing: true,
    });
  });

  it('starts a change of a type office-wide, and stays put on an answer it does not know', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({});
    const { user } = renderWithOffice(
      <Open
        request={{ kind: 'workshop', workshopKind: 'agentType', targetId: 'software-engineer' }}
      />,
      { client, snapshot: aSnapshot({ floors: [] }) },
    );
    await screen.findByRole('dialog', { name: 'Change an agent type with an agent' });

    // Act
    await user.type(screen.getByLabelText('What should change?'), 'Shorter{Enter}');

    // Assert
    expect({
      sent: client.commands[0]?.input,
      kept: (screen.getByLabelText('What should change?') as HTMLTextAreaElement).value,
    }).toEqual({
      sent: { kind: 'agentType', text: 'Shorter', targetId: 'software-engineer' },
      kept: 'Shorter',
    });
  });

  it('shows how full the workshop’s context is, and says when the office compacts it', async () => {
    // Act
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      {
        snapshot: aSnapshot({
          workshops: [
            aWorkshop({
              working: true,
              compacting: true,
              usage: { used: 50_000, size: 200_000 },
              compactions: [
                {
                  at: '2026-12-11T09:00:00.000Z',
                  reason: 'mid-turn',
                  before: 180_000,
                  after: 40_000,
                },
              ],
            }),
          ],
        }),
      },
    );

    // Assert
    expect({
      meter: (await screen.findByRole('progressbar', { name: 'Context in use' })).getAttribute(
        'aria-valuenow',
      ),
      compacting: screen.getByText('Compacting…'),
      writing: screen.queryByText('Writing…'),
    }).toEqual({ meter: '25', compacting: expect.anything(), writing: null });
  });

  it('talks to the agent, stops it, and shows the draft while it writes', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['w-1'] = [{ kind: 'agent', id: 'e1', text: 'Which linter?', at: NOW }];
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      { client, snapshot: aSnapshot({ workshops: [aWorkshop({ working: true, draft: DRAFT })] }) },
    );
    await screen.findByText('Which linter?');

    // Act
    await user.click(screen.getByRole('button', { name: 'Stop the answer' }));
    await user.type(screen.getByLabelText('Reply to the agent'), 'ESLint{Enter}');

    // Assert
    const draft = within(screen.getByRole('region', { name: 'Written so far' }));
    expect({
      sent: client.commands.map((command) => command.name),
      draft: draft.getByText(/Run the linter/).textContent,
      writing: screen.getByText('Writing…') !== null,
      save: draft.getByRole('button', { name: 'Save in the library' }).hasAttribute('disabled'),
    }).toEqual({
      sent: ['workshops.stop', 'workshops.send'],
      draft: DRAFT,
      writing: true,
      save: true,
    });
  });

  it.each([
    ['a draft the office reads as an allow rule', { coversByTitle: true as const }, true],
    ['any other draft', {}, false],
  ])('says what saving %s covers', async (_, read, warned) => {
    // Act
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'rule', workshopId: 'w-1' }} />,
      { snapshot: aSnapshot({ workshops: [aWorkshop({ kind: 'rule', draft: 'x', ...read })] }) },
    );
    await screen.findByRole('dialog', { name: 'lint' });

    // Assert
    expect(
      screen.queryByText(
        'This covers any request with exactly this title, upper and lower case and spacing included, whatever it would run or change. Agents choose their own titles. It never starts a terminal command.',
      ) !== null,
    ).toBe(warned);
  });

  it('saves the draft and closes, or stays open when the library refuses it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.save'] = Fail(
      new OfficeFailure({ name: 'InvalidSkillFailure', message: 'bad' }),
    );
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      { client, snapshot: aSnapshot({ workshops: [aWorkshop({ draft: DRAFT })] }) },
    );
    await screen.findByRole('dialog', { name: 'lint' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save in the library' }));
    const open = screen.queryByRole('dialog') !== null;
    client.commandResults['workshops.save'] = Ok({ id: 'lint' });
    await user.click(screen.getByRole('button', { name: 'Save in the library' }));

    // Assert
    expect({ open, closed: screen.queryByRole('dialog') }).toEqual({ open: true, closed: null });
  });

  it('asks for the secrets a draft needs, sends only the ones typed, and keeps them in the fields after a refusal', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.save'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure', message: 'bad' }),
    );
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'harness', workshopId: 'w-1' }} />,
      {
        client,
        snapshot: aSnapshot({
          workshops: [
            aWorkshop({
              kind: 'harness',
              title: 'Gateway',
              targetId: 'h-1',
              base: '---\nname: Gateway\n---',
              draft: '---\nname: Gateway\n---\n## Environment\nAPI_KEY\nBASE_URL',
              secretFields: [
                { name: 'API_KEY', kept: false },
                { name: 'BASE_URL', kept: true },
              ],
            }),
          ],
        }),
      },
    );
    const dialog = within(await screen.findByRole('dialog', { name: 'Gateway' }));
    const secrets = within(
      dialog.getByRole('group', { name: 'Typed here, never shown to the agent' }),
    );

    // Act
    await user.type(secrets.getByLabelText('API_KEY'), 'key-1');
    await user.click(dialog.getByRole('button', { name: 'Save the change' }));

    // Assert
    expect({
      fields: secrets
        .getAllByLabelText(/API_KEY|BASE_URL/)
        .map((input) => [
          (input as HTMLInputElement).labels?.[0]?.classList.contains('font-mono'),
          input.getAttribute('type'),
          input.getAttribute('placeholder'),
          (input as HTMLInputElement).value,
        ]),
      sent: client.commands.filter((one) => one.name === 'workshops.save').map((one) => one.input),
    }).toEqual({
      fields: [
        [true, 'password', null, 'key-1'],
        [true, 'password', 'Leave blank to keep the current value', ''],
      ],
      sent: [{ workshopId: 'w-1', secrets: { API_KEY: 'key-1' } }],
    });
  });

  it('sends no blank value, and after a refusal sends the values still in the fields only when saved again', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.save'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure', message: 'bad' }),
    );
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'harness', workshopId: 'w-1' }} />,
      {
        client,
        snapshot: aSnapshot({
          workshops: [
            aWorkshop({
              kind: 'harness',
              title: 'Gateway',
              draft: '---\nname: Gateway\n---\n## Environment\nAPI_KEY\nBASE_URL',
              secretFields: [
                { name: 'API_KEY', kept: false },
                { name: 'BASE_URL', kept: true },
              ],
            }),
          ],
        }),
      },
    );
    const dialog = within(await screen.findByRole('dialog', { name: 'Gateway' }));
    await user.type(dialog.getByLabelText('API_KEY'), 'key-1');
    await user.type(dialog.getByLabelText('BASE_URL'), '   ');

    // Act
    await user.click(dialog.getByRole('button', { name: 'Save in the library' }));
    const afterRefusal = client.commands.filter((one) => one.name === 'workshops.save').length;
    client.commandResults['workshops.save'] = Ok({ id: 'h-1' });
    await user.click(dialog.getByRole('button', { name: 'Save in the library' }));

    // Assert
    expect({
      afterRefusal,
      sent: client.commands.filter((one) => one.name === 'workshops.save').map((one) => one.input),
      closed: screen.queryByRole('dialog'),
    }).toEqual({
      afterRefusal: 1,
      sent: [
        { workshopId: 'w-1', secrets: { API_KEY: 'key-1' } },
        { workshopId: 'w-1', secrets: { API_KEY: 'key-1' } },
      ],
      closed: null,
    });
  });

  it('marks a harness variable with no kept value as required and blocks Save until it is typed', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'harness', workshopId: 'w-1' }} />,
      {
        snapshot: aSnapshot({
          workshops: [
            aWorkshop({
              kind: 'harness',
              title: 'Gateway',
              draft: '---\nname: Gateway\n---\n## Environment\nAPI_KEY\nBASE_URL\nREGION',
              secretFields: [
                { name: 'API_KEY', kept: false },
                { name: 'BASE_URL', kept: true },
                { name: 'REGION', kept: false },
              ],
            }),
          ],
        }),
      },
    );
    const dialog = within(await screen.findByRole('dialog', { name: 'Gateway' }));
    const save = () => dialog.getByRole('button', { name: 'Save in the library' });
    const required = ['API_KEY', 'BASE_URL', 'REGION'].map((name) =>
      dialog.getByLabelText(name).hasAttribute('required'),
    );
    const blockedAtFirst = save().hasAttribute('disabled');

    // Act
    await user.type(dialog.getByLabelText('API_KEY'), 'key-1');
    const blockedWithOne = save().hasAttribute('disabled');
    await user.type(dialog.getByLabelText('REGION'), '  ');
    const blockedWithBlank = save().hasAttribute('disabled');
    await user.type(dialog.getByLabelText('REGION'), 'eu');

    // Assert
    expect({
      required,
      blockedAtFirst,
      blockedWithOne,
      blockedWithBlank,
      blockedWithAll: save().hasAttribute('disabled'),
    }).toEqual({
      required: [true, false, true],
      blockedAtFirst: true,
      blockedWithOne: true,
      blockedWithBlank: true,
      blockedWithAll: false,
    });
  });

  it('leaves a new connection’s sign-in optional, as the office adds it signed out', async () => {
    // Arrange
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'connection', workshopId: 'w-1' }} />,
      {
        snapshot: aSnapshot({
          workshops: [
            aWorkshop({
              kind: 'connection',
              title: 'Issues',
              draft: '---\nname: Issues\n---',
              secretFields: [{ name: 'sign-in', kept: false }],
            }),
          ],
        }),
      },
    );

    // Act
    const field = await screen.findByLabelText('Token, key or password');

    // Assert
    expect({
      required: field.hasAttribute('required'),
      save: screen.getByRole('button', { name: 'Save in the library' }).hasAttribute('disabled'),
    }).toEqual({ required: false, save: false });
  });

  it('names a connection’s secret as its sign-in in plain type, in Portuguese too', async () => {
    // Arrange
    const snapshot = aSnapshot({
      workshops: [
        aWorkshop({
          kind: 'connection',
          title: 'Issues',
          draft: '---\nname: Issues\n---',
          secretFields: [{ name: 'sign-in', kept: false }],
        }),
      ],
    });
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'connection', workshopId: 'w-1' }} />,
      { snapshot },
    );
    const english = (await screen.findByLabelText('Token, key or password')).isConnected;
    const mono = screen.getByText('Token, key or password').classList.contains('font-mono');

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getByLabelText('Token, chave ou palavra-passe').isConnected;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ english, portuguese, mono }).toEqual({
      english: true,
      portuguese: true,
      mono: false,
    });
  });

  it('discards a workshop', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'rule', workshopId: 'w-1' }} />,
      { snapshot: aSnapshot({ workshops: [aWorkshop({ kind: 'rule' })] }) },
    );
    await screen.findByRole('dialog');

    // Act
    await user.click(screen.getByRole('button', { name: 'Discard' }));

    // Assert
    expect({ sent: client.commands, closed: screen.queryByRole('dialog') }).toEqual({
      sent: [{ name: 'workshops.close', input: { workshopId: 'w-1' } }],
      closed: null,
    });
  });

  it("shows the agent's question as a card and sends the answer picked", async () => {
    // Arrange
    const question = {
      id: 'q',
      title: 'Which linter?',
      question: true,
      requestedAt: NOW,
      options: [
        { id: 'choice:0', name: 'Biome', kind: 'allow_once' },
        { id: 'decline', name: 'Decline', kind: 'reject_once' },
      ],
    };
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      { snapshot: aSnapshot({ workshops: [aWorkshop({ working: true, question })] }) },
    );
    const card = await screen.findByRole('region', { name: 'The agent asks you to choose' });

    // Act
    await user.click(within(card).getByRole('button', { name: 'Biome' }));

    // Assert
    expect({ sent: client.commands, writing: screen.queryByText('Writing…') }).toEqual({
      sent: [
        {
          name: 'workshops.answer',
          input: { workshopId: 'w-1', cardId: 'q', optionId: 'choice:0' },
        },
      ],
      writing: null,
    });
  });

  it('stars the choice the agent recommends in its question', async () => {
    // Arrange
    const question = {
      id: 'q',
      title: 'Which linter?',
      question: true,
      requestedAt: NOW,
      options: [
        { id: 'choice:0', name: 'Biome', kind: 'allow_once', recommended: true },
        { id: 'choice:1', name: 'Other', kind: 'allow_once' },
      ],
    };

    // Act
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      {
        snapshot: aSnapshot({ workshops: [aWorkshop({ working: true, question })] }),
      },
    );

    // Assert
    const card = await screen.findByRole('region', { name: 'The agent asks you to choose' });
    const recommended = within(card).getByRole('button', { name: 'Biome' });
    expect({
      choices: within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
      note: document.getElementById(recommended.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    }).toEqual({
      choices: ['★Biome', 'Other'],
      note: '★ The agent recommends this one.',
    });
  });

  it('shows a change line by line, says when nothing changed yet, and when the workshop is gone', async () => {
    // Arrange
    const changed = aWorkshop({
      targetId: 'lint',
      base: DRAFT,
      draft: DRAFT.replace('Run', 'Always run'),
    });
    const same = aWorkshop({ id: 'w-2', targetId: 'lint', base: DRAFT, draft: DRAFT });
    const view = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-1' }} />,
      {
        snapshot: aSnapshot({ workshops: [changed, same] }),
      },
    );
    await screen.findByRole('dialog');
    const lines = [...document.querySelectorAll('[data-diff]')].map((line) =>
      line.getAttribute('data-diff'),
    );
    const description = screen.getByText(/changes a copy of the file/) !== null;
    const saveLabel = screen.getByRole('button', { name: 'Save the change' }) !== null;
    view.unmount();
    const second = renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'w-2' }} />,
      {
        snapshot: aSnapshot({ workshops: [changed, same] }),
      },
    );
    await screen.findByText('Nothing changed yet.');
    second.unmount();

    // Act
    renderWithOffice(
      <Open request={{ kind: 'workshop', workshopKind: 'skill', workshopId: 'gone' }} />,
    );

    // Assert
    expect({
      lines,
      description,
      saveLabel,
      gone: (await screen.findByText(/This workshop is gone/)) !== null,
    }).toEqual({
      lines: ['same', 'same', 'same', 'same', 'removed', 'added'],
      description: true,
      saveLabel: true,
      gone: true,
    });
  });
});

describe('WorkshopDialog for a playbook', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  it.each([
    [
      'en',
      'New playbook with an agent',
      /writes the PLAYBOOK.md with you/,
      'How should this work go?',
    ],
    [
      'pt-PT',
      'Novo procedimento com um agente',
      /escreve o PLAYBOOK.md consigo/,
      'Como deve correr este trabalho?',
    ],
  ])(
    'names a new playbook and asks how the work goes (%s)',
    async (language, title, hint, first) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderWithOffice(<Open request={{ kind: 'workshop', workshopKind: 'playbook' }} />);
      const dialog = await screen.findByRole('dialog', { name: title });

      // Assert
      expect({
        hint: within(dialog).getByText(hint) !== null,
        first: within(dialog).getByLabelText(first) !== null,
      }).toEqual({ hint: true, first: true });
    },
  );
});

describe('WorkshopDialog for a change', () => {
  afterEach(() => act(() => i18n.changeLanguage('en')));

  it.each([
    ['en', 'playbook', 'Change a playbook with an agent'],
    ['en', 'skill', 'Change a skill with an agent'],
    ['pt-PT', 'playbook', 'Alterar um procedimento com um agente'],
    ['pt-PT', 'agentType', 'Alterar um tipo de agente com um agente'],
  ] as const)('names a change before it starts (%s, %s)', async (language, workshopKind, title) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));

    // Act
    renderWithOffice(<Open request={{ kind: 'workshop', workshopKind, targetId: 'brief' }} />);
    const dialog = await screen.findByRole('dialog', { name: title });

    // Assert
    expect(dialog).not.toBeNull();
  });
});

describe('WorkshopsList', () => {
  it('lists the workshops of its kind to open again, and nothing without any', async () => {
    // Arrange
    const workshops = [
      aWorkshop({ working: true }),
      aWorkshop({ id: 'w-2', kind: 'rule', title: 'No force push' }),
    ];
    const empty = renderWithOffice(<WorkshopsList kind="agentType" />, {
      snapshot: aSnapshot({ workshops }),
    });
    const nothing = empty.container.innerHTML;
    empty.unmount();
    const { user } = renderWithOffice(<WorkshopsList kind="skill" />, {
      snapshot: aSnapshot({ workshops }),
    });
    const list = screen.getByRole('region', { name: 'Being written' });
    const shown = list.textContent;

    // Act
    await user.click(within(list).getByRole('button', { name: 'Open' }));

    // Assert
    expect({
      nothing,
      shown,
      dialog: (await screen.findByRole('dialog', { name: 'lint' })) !== null,
    }).toEqual({
      nothing: '',
      shown: 'Being writtenlintWriting…Open',
      dialog: true,
    });
  });
});
