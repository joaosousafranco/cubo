import { DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aHarness, anAgentType, aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { SKILL_FILTER_FROM, SKILLS_PER_PAGE } from './CatalogDialogs';
import { type DialogRequest, useDialogs } from './DialogsContext';

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

const gemini = aHarness({
  id: 'gemini',
  name: 'Gemini',
  description: 'Gemini CLI.',
  launch: { kind: 'command', command: 'npx', args: ['@google/gemini-cli', '--experimental-acp'] },
  env: { GEMINI_HOME: '/tmp/gemini' },
  modeMap: { yolo: 'auto' },
  builtIn: false,
  probe: {
    agentName: 'gemini',
    models: [],
    modes: [
      { id: 'default', name: 'Default' },
      { id: 'auto', name: 'Auto' },
    ],
    authMethods: [],
    supportsResume: false,
    needsSignIn: false,
    probedAt: NOW,
  },
});

describe('AgentTypeDialog', () => {
  const snapshot = aSnapshot({ harnesses: [aHarness(), gemini] });

  it('proposes an office-wide type when there is no floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot: aSnapshot({ floors: [] }),
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(JSON.stringify(client.commands[0]?.input).includes('floorId')).toBe(false);
  });

  it('opens a proposal for a new agent type, in place of the form', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    const asked = ['Title', 'Description', 'Harness'].filter(
      (label) => screen.queryByLabelText(label) !== null,
    );

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Balanced');
    await user.click(screen.getByRole('switch', { name: 'Test browser' }));
    await user.click(screen.getByRole('switch', { name: 'Floor terminal' }));
    await user.click(screen.getByRole('switch', { name: 'Its work repeats' }));
    await user.click(screen.getByRole('switch', { name: 'Run commands' }));
    const warned = screen.getByText(/A harness set never to ask/) !== null;
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect({
      asked,
      warned,
      commands: client.commands,
      form: screen.queryByRole('dialog', { name: 'New agent type' }),
    }).toEqual({
      asked: [],
      warned: true,
      commands: [
        {
          name: 'workshops.start',
          input: {
            kind: 'agentType',
            text: 'Write tests.',
            floorId: 'floor-1',
            preferences: {
              defaultRunMode: 'streamlined',
              tools: ['browser', 'web'],
              recurrent: true,
              mayRun: false,
            },
          },
        },
      ],
      form: null,
    });
  });

  it('hands the workshop what the user chose: Balanced, terminal off, two skills', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot: aSnapshot({
        harnesses: [aHarness(), gemini],
        skills: [skill('lint'), skill('review')],
      }),
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Balanced');
    await user.click(screen.getByRole('switch', { name: 'Floor terminal' }));
    await user.click(screen.getByRole('switch', { name: 'lint' }));
    await user.click(screen.getByRole('switch', { name: 'review' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands[0]?.input).toMatchObject({
      preferences: {
        defaultRunMode: 'streamlined',
        tools: ['web'],
        skills: ['lint', 'review'],
      },
    });
  });

  it('hands the workshop the model, effort and write limit the user chose', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.selectOptions(screen.getByLabelText('Model'), 'Lite');
    await user.selectOptions(screen.getByLabelText('Effort'), 'Another effort…');
    await user.type(screen.getByLabelText('Effort id'), ' high ');
    await user.click(screen.getByRole('switch', { name: /Write/ }));
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands[0]?.input).toMatchObject({
      preferences: { model: 'tier:lite', effort: 'high', mayWrite: false },
    });
  });

  it('hands the workshop no settings when the user changed none of them', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands[0]?.input).toEqual({
      kind: 'agentType',
      text: 'Write tests.',
      floorId: 'floor-1',
    });
  });

  it('keeps the form open when the proposal cannot start', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Fail(new OfficeFailure({ name: 'BusyFailure' }));
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'New agent type' })).toBeInTheDocument();
  });

  it('starts a new agent type in the office run mode, with no harness to pick', async () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      snapshot: aSnapshot({
        harnesses: [gemini],
        settings: {
          maxWorking: 3,
          autoHire: true,
          defaultRunMode: 'plan',
          officeHarnessId: 'claude-code',
          teamwork: 'share',
          finishOnItsOwn: true,
          compaction: DEFAULT_COMPACTION,
        },
      }),
    });

    // Assert
    expect(await screen.findByRole('combobox', { name: 'Run mode' })).toHaveValue('plan');
    expect(screen.queryByLabelText('Harness')).toBeNull();
  });

  it('edits an agent type', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.type(screen.getByLabelText('Title'), ' II');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'agentTypes.update',
        input: {
          agentTypeId: 'software-engineer',
          title: 'Software Engineer II',
          description: 'Builds things.',
          instructions: 'Write good code.',
          harnessId: 'claude-code',
          defaultRunMode: 'manual',
          tools: ['terminal', 'web'],
          skills: [],
          recurrent: false,
          mayWrite: true,
          mayRun: true,
        },
      },
    ]);
  });

  it('picks the library skills a type’s people use', async () => {
    // Arrange
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({
          agentTypes: [anAgentType({ skills: ['review'] })],
          skills: [skill('plan'), skill('review')],
        }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const skills = screen.getByRole('group', { name: /Skills/ });

    // Act
    await user.click(within(skills).getByRole('switch', { name: 'review' }));
    await user.click(within(skills).getByRole('switch', { name: 'plan' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands.map((command) => command.input)).toEqual([
      expect.objectContaining({ skills: ['plan'] }),
    ]);
  });

  it('ticks the skills the office suggests, and says when none fits', async () => {
    // Arrange
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const client = new FakeOfficeClient();
    client.commandResults['skills.suggest'] = Ok({ skillIds: ['review'] });
    const { user } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        client,
        snapshot: aSnapshot({
          agentTypes: [anAgentType({ skills: ['plan'] })],
          skills: [skill('plan'), skill('review')],
        }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const skills = screen.getByRole('group', { name: /Skills/ });

    // Act
    await user.click(within(skills).getByRole('button', { name: 'Suggest skills' }));
    const ticked = within(skills)
      .getAllByRole('switch')
      .map((box) => box.getAttribute('aria-checked') === 'true');
    client.commandResults['skills.suggest'] = Ok({ skillIds: [] });
    await user.click(within(skills).getByRole('button', { name: 'Suggest skills' }));
    const none = within(skills).queryByText('No skill in the library fits this type.') !== null;
    client.commandResults['skills.suggest'] = Fail(
      new OfficeFailure({ name: 'OracleFailure', message: 'busy' }),
    );
    await user.click(within(skills).getByRole('button', { name: 'Suggest skills' }));

    // Assert
    expect({ ticked, none, asked: client.commands.map((command) => command.input) }).toEqual({
      ticked: [true, true],
      none: true,
      asked: [
        {
          title: 'Software Engineer',
          description: 'Builds things.',
          instructions: 'Write good code.',
        },
        {
          title: 'Software Engineer',
          description: 'Builds things.',
          instructions: 'Write good code.',
        },
        {
          title: 'Software Engineer',
          description: 'Builds things.',
          instructions: 'Write good code.',
        },
      ],
    });
  });

  it('shows a type’s skills as chips to take away, those the library lacks apart, and filters a long library', async () => {
    // Arrange
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const many = Array.from({ length: SKILL_FILTER_FROM + 1 }, (_, index) =>
      skill(`skill-${index}`),
    );
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({
          agentTypes: [anAgentType({ skills: ['skill-1', 'gone'] })],
          skills: [skill('plan'), ...many],
        }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const skills = screen.getByRole('group', { name: /Skills/ });
    const chips = () =>
      within(skills)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent);

    // Act
    const before = chips();
    await user.type(within(skills).getByRole('searchbox', { name: 'Filter skills' }), 'PLA');
    const filtered = within(skills)
      .getAllByRole('switch')
      .map((box) => box.id.replace('type-skill-', ''));
    await user.click(within(skills).getByRole('button', { name: 'Take gone away' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      before,
      filtered,
      after: chips(),
      sent: client.commands.map((command) => command.input),
    }).toEqual({
      before: ['skill-1', 'gone(not in the library)'],
      filtered: ['plan'],
      after: ['skill-1'],
      sent: [expect.objectContaining({ skills: ['skill-1'] })],
    });
  });

  it('pages the skill list, a page at a time', async () => {
    // Arrange
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const library = Array.from({ length: SKILLS_PER_PAGE + 2 }, (_, index) =>
      skill(`skill-${index}`),
    );
    const { user } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType({ skills: [] })], skills: library }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const skills = screen.getByRole('group', { name: /Skills/ });
    const shown = () =>
      within(skills)
        .getAllByRole('switch')
        .map((box) => box.id.replace('type-skill-', ''));

    // Act
    const first = shown();
    await user.click(within(skills).getByRole('button', { name: 'Next' }));
    const second = shown();
    await user.click(within(skills).getByRole('button', { name: 'Previous' }));
    const back = shown();

    // Assert
    expect({ first: first.length, second, back: back.length }).toEqual({
      first: SKILLS_PER_PAGE,
      second: ['skill-6', 'skill-7'],
      back: SKILLS_PER_PAGE,
    });
  });

  it('says where to add skills when the library has none', async () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'agentType' }} />, { snapshot });

    // Assert
    expect(await screen.findByText(/The library has no skills yet/)).toBeInTheDocument();
  });

  it('shows the office tools a type uses, its defaults until it was given some', async () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'agentType', agentTypeId: 'tester' }} />, {
      snapshot: aSnapshot({
        agentTypes: [anAgentType({ id: 'tester', builtIn: true, tools: ['browser'] })],
      }),
    });

    // Assert
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    expect(
      ['Floor terminal', 'Floor browser', 'Test browser'].map((name) =>
        screen.getByRole('switch', { name }).getAttribute('aria-checked'),
      ),
    ).toEqual(['false', 'false', 'true']);
  });

  it('proposes a new agent type from its instructions to iterate on, instead of creating it unseen', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Keep the changelog.');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands.map((command) => command.name)).toEqual(['workshops.start']);
  });

  it('proposes an agent type from its instructions alone, on any harness', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['workshops.start'] = Ok({ id: 'w-1' });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'New agent type' });
    const create = () => screen.getByRole('button', { name: 'Create' });
    const before = create().hasAttribute('disabled');

    // Act
    await user.type(screen.getByLabelText('Instructions'), '   ');
    const blank = create().hasAttribute('disabled');
    await user.clear(screen.getByLabelText('Instructions'));
    await user.type(screen.getByLabelText('Instructions'), 'Keep the changelog.');
    await user.click(create());
    const input = client.commands[0]?.input;

    // Assert
    expect({
      before,
      blank,
      input,
      named: ['title', 'description', 'harnessId'].filter((key) =>
        JSON.stringify(input).includes(`"${key}"`),
      ),
    }).toEqual({
      before: true,
      blank: true,
      input: expect.objectContaining({ kind: 'agentType', text: 'Keep the changelog.' }),
      named: [],
    });
  });

  it('asks for the title, description and harness only when a type is edited, in English and Portuguese', async () => {
    // Arrange
    const labels = (names: readonly string[]) =>
      names.filter((name) => screen.queryByLabelText(name) !== null);
    const { unmount } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const english = labels(['Title', 'Description', 'Harness']);
    const placeholders = [screen.getByLabelText('Title'), screen.getByLabelText('Description')].map(
      (input) => input.getAttribute('placeholder'),
    );

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });
    const portuguese = labels(['Título', 'Descrição', 'Harness']);
    const any =
      screen.queryByRole('option', { name: 'Qualquer harness (o do escritório: Claude Code)' }) !==
      null;
    unmount();
    await i18n.changeLanguage('en');
    renderWithOffice(<Open request={{ kind: 'agentType' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New agent type' });
    const onNew = labels(['Title', 'Description', 'Harness']);
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });
    const onNewPortuguese = labels(['Título', 'Descrição', 'Harness', 'Instruções']);

    // Assert
    expect({ english, placeholders, portuguese, any, onNew, onNewPortuguese }).toEqual({
      english: ['Title', 'Description', 'Harness'],
      placeholders: [null, null],
      portuguese: ['Título', 'Descrição', 'Harness'],
      any: true,
      onNew: [],
      onNewPortuguese: ['Instruções'],
    });
  });

  it('suggests skills for a new type from its instructions alone', async () => {
    // Arrange
    const skill = (id: string) => ({
      id,
      description: `Does ${id}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    });
    const client = new FakeOfficeClient();
    client.commandResults['skills.suggest'] = Ok({ skillIds: ['review'] });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      client,
      snapshot: aSnapshot({ skills: [skill('plan'), skill('review')] }),
    });
    await screen.findByRole('dialog', { name: 'New agent type' });
    const skills = screen.getByRole('group', { name: /Skills/ });
    const suggest = () => within(skills).getByRole('button', { name: 'Suggest skills' });
    const before = suggest().hasAttribute('disabled');

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Review changes.');
    await user.click(suggest());

    // Assert
    expect({ before, asked: client.commands.map((command) => command.input) }).toEqual({
      before: true,
      asked: [{ title: '', description: '', instructions: 'Review changes.' }],
    });
  });

  it('keeps a type on any harness when it is edited', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({
          harnesses: [aHarness(), gemini],
          agentTypes: [anAgentType({ anyHarness: true })],
        }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(JSON.stringify(client.commands[0]?.input).includes('harnessId')).toBe(false);
  });

  it('moves an edited type to another harness and gives it a new description', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.selectOptions(screen.getByLabelText('Harness'), 'Gemini');
    await user.clear(screen.getByLabelText('Description'));
    await user.type(screen.getByLabelText('Description'), 'Tests things.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands.map((command) => command.input)).toEqual([
      expect.objectContaining({
        title: 'Software Engineer',
        description: 'Tests things.',
        harnessId: 'gemini',
      }),
    ]);
  });

  it('saves an edited type with a title and no instructions, naming an office harness it does not know by its id', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({
          harnesses: [gemini],
          agentTypes: [anAgentType({ instructions: '', anyHarness: true })],
        }),
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const save = () => screen.getByRole('button', { name: 'Save' });
    const titled = save().hasAttribute('disabled');

    // Act
    await user.clear(screen.getByLabelText('Title'));

    // Assert
    expect({
      titled,
      untitled: save().hasAttribute('disabled'),
      any:
        screen.queryByRole('option', { name: 'Any harness (the office’s: claude-code)' }) !== null,
    }).toEqual({ titled: false, untitled: true, any: true });
  });

  it('stays open when the agent type cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType()] }),
      },
    );
    client.commandResults['agentTypes.update'] = Fail(
      new OfficeFailure({ name: 'InvalidAgentTypeFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Edit agent type' })).toBeInTheDocument();
  });
});

describe('models', () => {
  const snapshot = aSnapshot({ harnesses: [aHarness(), gemini] });

  it("sets an agent type's default model", async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Lite');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'agentTypes.update',
        input: expect.objectContaining({ agentTypeId: 'software-engineer', model: 'tier:lite' }),
      },
    ]);
  });

  it("lists a never-probed harness's models from an agent type and sets one as its default", async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    const listed = aSnapshot({
      harnesses: [
        aHarness({
          probe: {
            agentName: 'claude',
            models: [{ id: 'opus', name: 'Opus' }],
            modes: [],
            authMethods: [],
            supportsResume: true,
            needsSignIn: false,
            probedAt: NOW,
          },
        }),
        gemini,
      ],
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));
    await act(async () => client.emit({ type: 'snapshot', snapshot: listed }));
    await user.selectOptions(screen.getByLabelText('Model'), 'Opus');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'harnesses.probe', input: { harnessId: 'claude-code' } },
      {
        name: 'agentTypes.update',
        input: expect.objectContaining({ agentTypeId: 'software-engineer', model: 'opus' }),
      },
    ]);
  });

  it("sets an agent type's default effort", async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), 'Another effort…');
    await user.type(screen.getByLabelText('Effort id'), ' high ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'agentTypes.update',
        input: expect.objectContaining({ agentTypeId: 'software-engineer', effort: 'high' }),
      },
    ]);
  });

  it('maps tiers to models on a built-in harness', async () => {
    // Arrange
    const claude = aHarness({ tierMap: { lite: 'haiku' } });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'claude-code' }} />,
      {
        snapshot: aSnapshot({ harnesses: [claude] }),
      },
    );
    await screen.findByRole('dialog', { name: 'Claude Code settings' });

    // Act
    await user.type(screen.getByLabelText('Pro'), 'opus');
    await user.clear(screen.getByLabelText('Lite'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'harnesses.setTierMap',
        input: { harnessId: 'claude-code', tierMap: { pro: 'opus' } },
      },
    ]);
  });

  it('maps tiers on a custom harness after saving it, and stays open when the map is refused', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'gemini' }} />,
      {
        snapshot,
      },
    );
    client.commandResults['harnesses.setTierMap'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Edit harness' });

    // Act
    await user.type(screen.getByLabelText('Standard'), 'gemini-pro');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      sent: client.commands.map((c) => c.name),
      open: screen.queryByRole('dialog') !== null,
    }).toEqual({
      sent: ['harnesses.update', 'harnesses.setTierMap'],
      open: true,
    });
  });

  it('offers no tier map while a harness is being created', async () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'harness' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New harness' });

    // Assert
    expect(screen.queryByLabelText('Pro')).not.toBeInTheDocument();
  });
});

describe('HarnessDialog', () => {
  const snapshot = aSnapshot({ harnesses: [aHarness(), gemini] });

  it('creates a harness from its command, arguments, environment and run modes', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New harness' });

    // Act
    // Pasted, not typed key by key: dozens of keystrokes each cost a render, and ran past the timeout under load.
    const paste = async (label: string, text: string) => {
      await user.click(screen.getByLabelText(label));
      await user.paste(text);
    };
    await paste('Name', 'Codex');
    await paste('Command', 'npx');
    await paste('Description', 'OpenAI Codex.');
    await paste('Arguments', ' codex-acp \n\n--verbose');
    await paste('Environment', 'API_KEY=a=b\nDEBUG\n LEVEL = 2');
    await paste('Careful', 'ask');
    await paste('Plan first', '   ');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect({ commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [
        {
          name: 'harnesses.create',
          input: {
            name: 'Codex',
            description: 'OpenAI Codex.',
            command: 'npx',
            args: ['codex-acp', '--verbose'],
            env: { API_KEY: 'a=b', DEBUG: '', LEVEL: ' 2' },
            modeMap: { manual: 'ask' },
          },
        },
      ],
      dialog: null,
    });
  });

  it('shows the compact command a built-in harness advertises and keeps one the user names instead', async () => {
    // Arrange
    const claude = aHarness({
      probe: {
        agentName: 'Agent',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        commands: [{ name: 'review' }, { name: 'compact' }],
        probedAt: '2026-12-16T10:00:00.000Z',
      },
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'claude-code' }} />,
      {
        snapshot: aSnapshot({ harnesses: [claude] }),
      },
    );
    await screen.findByRole('dialog', { name: 'Claude Code settings' });
    const detected = screen.getByText('Detected: /compact').textContent;

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Compaction' }), 'This command');
    await user.type(screen.getByLabelText('Compact command'), 'squash');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      detected,
      commands: client.commands.map((command) => command.name),
      last: client.commands.at(-1),
    }).toEqual({
      detected: 'Detected: /compact',
      commands: ['harnesses.setCompaction'],
      last: {
        name: 'harnesses.setCompaction',
        input: { harnessId: 'claude-code', compaction: { mode: 'command', command: 'squash' } },
      },
    });
  });

  it('turns compaction off on a custom harness that advertises no compact command', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'gemini' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit harness' });
    const shown = screen.getByText('No compact command advertised').textContent;

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Compaction' }), 'Off');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, last: client.commands.at(-1) }).toEqual({
      shown: 'No compact command advertised',
      last: {
        name: 'harnesses.setCompaction',
        input: { harnessId: 'gemini', compaction: { mode: 'off' } },
      },
    });
  });

  it('shows the command a harness was given and stays open when the change is refused', async () => {
    // Arrange
    const claude = aHarness({ compaction: { mode: 'command', command: 'squash' } });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'claude-code' }} />,
      {
        snapshot: aSnapshot({ harnesses: [claude] }),
      },
    );
    client.commandResults['harnesses.setCompaction'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Claude Code settings' });
    const shown = (screen.getByLabelText('Compact command') as HTMLInputElement).value;

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Compaction' }), 'Automatic');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      shown,
      last: client.commands.at(-1)?.input,
      open: screen.queryByRole('dialog') !== null,
    }).toEqual({
      shown: 'squash',
      last: { harnessId: 'claude-code', compaction: { mode: 'auto' } },
      open: true,
    });
  });

  it('edits a harness, suggesting the modes its agent offers', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'gemini' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit harness' });
    const suggested = [...document.querySelectorAll('#harness-modes option')].map(
      (option) => option.textContent,
    );

    // Act
    await user.type(screen.getByLabelText('Plan first'), 'default');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ suggested, commands: client.commands }).toEqual({
      suggested: ['Default', 'Auto'],
      commands: [
        {
          name: 'harnesses.update',
          input: {
            harnessId: 'gemini',
            name: 'Gemini',
            description: 'Gemini CLI.',
            command: 'npx',
            args: ['@google/gemini-cli', '--experimental-acp'],
            env: { GEMINI_HOME: '/tmp/gemini' },
            modeMap: { yolo: 'auto', plan: 'default' },
          },
        },
      ],
    });
  });

  it('keeps the environment of a built-in harness out of its settings, which the card sets, and saves nothing unchanged', async () => {
    // Arrange
    const builtInGemini = aHarness({
      id: 'gemini-cli',
      name: 'Gemini CLI',
      launch: { kind: 'command', command: 'gemini', args: ['--acp'] },
      env: { GEMINI_API_KEY: 'secret' },
      builtIn: true,
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'gemini-cli' }} />,
      {
        snapshot: aSnapshot({ harnesses: [builtInGemini] }),
      },
    );
    const dialog = await screen.findByRole('dialog', { name: 'Gemini CLI settings' });
    const shown = {
      launch: within(dialog).getByText('gemini --acp').tagName,
      command: within(dialog).queryByLabelText('Command'),
      environment: within(dialog).queryByLabelText('Environment'),
    };

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      shown: { launch: 'CODE', command: null, environment: null },
      commands: [],
      dialog: null,
    });
  });

  it('stays open when the harness cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'harness', harnessId: 'gemini' }} />,
      {
        snapshot,
      },
    );
    client.commandResults['harnesses.update'] = Fail(
      new OfficeFailure({ name: 'InvalidHarnessFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Edit harness' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Edit harness' })).toBeInTheDocument();
  });
});

describe('CopyAgentTypeDialog', () => {
  it('shows nothing for a type that is gone', () => {
    // Act
    renderWithOffice(
      <Open request={{ kind: 'copyAgentType', agentTypeId: 'gone', fromFloorId: 'floor-1' }} />,
      {
        snapshot: aSnapshot(),
      },
    );

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('copies to the floor picked, and cannot copy with no other floor', async () => {
    // Arrange
    const floors = [
      aFloor(),
      aFloor({ id: 'floor-2', name: 'billing' }),
      aFloor({ id: 'floor-3', name: 'search' }),
    ];
    const lonely = renderWithOffice(
      <Open
        request={{
          kind: 'copyAgentType',
          agentTypeId: 'software-engineer',
          fromFloorId: 'floor-1',
        }}
      />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType()] }),
      },
    );
    const disabled = (await screen.findByRole('button', { name: 'Copy' })).hasAttribute('disabled');
    lonely.unmount();
    const { user, client } = renderWithOffice(
      <Open
        request={{
          kind: 'copyAgentType',
          agentTypeId: 'software-engineer',
          fromFloorId: 'floor-1',
        }}
      />,
      { snapshot: aSnapshot({ floors, agentTypes: [anAgentType()] }) },
    );

    // Act
    await user.selectOptions(await screen.findByLabelText('Floor'), 'search');
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    // Assert
    expect({ disabled, commands: client.commands }).toEqual({
      disabled: true,
      commands: [
        {
          name: 'agentTypes.copy',
          input: { agentTypeId: 'software-engineer', floorId: 'floor-3' },
        },
      ],
    });
  });
});
