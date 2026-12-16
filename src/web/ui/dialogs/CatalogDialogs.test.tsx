import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { DEFAULT_COMPACTION } from '#shared/kernel/Compaction';

import { OfficeFailure } from '../../domain/models/OfficeFailure';
import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { aFloor, aHarness, anAgentType, aSnapshot, NOW } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import i18n from '../i18n/i18n';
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

  it('creates an office-wide type when there is no floor', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, {
      snapshot: aSnapshot({ floors: [] }),
    });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Title'), 'Tester');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(JSON.stringify(client.commands[0]?.input).includes('floorId')).toBe(false);
  });

  it('creates an agent type', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New agent type' });

    // Act
    await user.type(screen.getByLabelText('Title'), 'Tester');
    await user.selectOptions(screen.getByLabelText('Harness'), 'Gemini');
    await user.type(screen.getByLabelText('Description'), 'Tests things.');
    await user.type(screen.getByLabelText('Instructions'), 'Write tests.');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Balanced');
    await user.click(screen.getByRole('switch', { name: 'Test browser' }));
    await user.click(screen.getByRole('switch', { name: 'Floor terminal' }));
    await user.click(screen.getByRole('switch', { name: 'Its work repeats' }));
    await user.click(screen.getByRole('switch', { name: 'Run commands' }));
    const warned = screen.getByText(/A harness set never to ask/) !== null;
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect({ warned, commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      warned: true,
      commands: [
        {
          name: 'agentTypes.create',
          input: {
            title: 'Tester',
            description: 'Tests things.',
            instructions: 'Write tests.',
            harnessId: 'gemini',
            defaultRunMode: 'streamlined',
            tools: ['browser', 'web'],
            skills: [],
            recurrent: true,
            mayWrite: true,
            mayRun: false,
            floorId: 'floor-1',
          },
        },
      ],
      dialog: null,
    });
  });

  it('starts a new agent type on any harness, the office’s, and the office run mode', async () => {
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
    expect(await screen.findByLabelText('Harness')).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Any harness (the office’s: claude-code)' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Run mode' })).toHaveValue('plan');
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
    const skill = (id: string) => ({ id, description: `Does ${id}`, userInvocable: false, text: '', builtIn: false });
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
    expect(client.commands.map((command) => command.input)).toEqual([expect.objectContaining({ skills: ['plan'] })]);
  });

  it('ticks the skills the office suggests, and says when none fits', async () => {
    // Arrange
    const skill = (id: string) => ({ id, description: `Does ${id}`, userInvocable: false, text: '', builtIn: false });
    const client = new FakeOfficeClient();
    client.commandResults['skills.suggest'] = Ok({ skillIds: ['review'] });
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />, {
      client,
      snapshot: aSnapshot({
        agentTypes: [anAgentType({ skills: ['plan'] })],
        skills: [skill('plan'), skill('review')],
      }),
    });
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
    client.commandResults['skills.suggest'] = Fail(new OfficeFailure({ name: 'OracleFailure', message: 'busy' }));
    await user.click(within(skills).getByRole('button', { name: 'Suggest skills' }));

    // Assert
    expect({ ticked, none, asked: client.commands.map((command) => command.input) }).toEqual({
      ticked: [true, true],
      none: true,
      asked: [
        { title: 'Software Engineer', description: 'Builds things.', instructions: 'Write good code.' },
        { title: 'Software Engineer', description: 'Builds things.', instructions: 'Write good code.' },
        { title: 'Software Engineer', description: 'Builds things.', instructions: 'Write good code.' },
      ],
    });
  });

  it('shows a type’s skills as chips to take away, those the library lacks apart, and filters a long library', async () => {
    // Arrange
    const skill = (id: string) => ({ id, description: `Does ${id}`, userInvocable: false, text: '', builtIn: false });
    const many = Array.from({ length: SKILL_FILTER_FROM + 1 }, (_, index) => skill(`skill-${index}`));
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
    expect({ before, filtered, after: chips(), sent: client.commands.map((command) => command.input) }).toEqual({
      before: ['skill-1', 'gone(not in the library)'],
      filtered: ['plan'],
      after: ['skill-1'],
      sent: [expect.objectContaining({ skills: ['skill-1'] })],
    });
  });

  it('pages the skill list, a page at a time', async () => {
    // Arrange
    const skill = (id: string) => ({ id, description: `Does ${id}`, userInvocable: false, text: '', builtIn: false });
    const library = Array.from({ length: SKILLS_PER_PAGE + 2 }, (_, index) => skill(`skill-${index}`));
    const { user } = renderWithOffice(<Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />, {
      snapshot: aSnapshot({ agentTypes: [anAgentType({ skills: [] })], skills: library }),
    });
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
      snapshot: aSnapshot({ agentTypes: [anAgentType({ id: 'tester', builtIn: true, tools: ['browser'] })] }),
    });

    // Assert
    await screen.findByRole('dialog', { name: 'Edit agent type' });
    expect(
      ['Floor terminal', 'Floor browser', 'Test browser'].map((name) =>
        screen.getByRole('switch', { name }).getAttribute('aria-checked'),
      ),
    ).toEqual(['false', 'false', 'true']);
  });

  it('creates an agent type from its instructions alone, on any harness', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'agentType' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New agent type' });
    const before = screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled');

    // Act
    await user.type(screen.getByLabelText('Instructions'), 'Keep the changelog.');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect({ before, input: client.commands[0]?.input }).toEqual({
      before: true,
      input: expect.objectContaining({ title: '', description: '', instructions: 'Keep the changelog.' }),
    });
    expect(JSON.stringify(client.commands[0]?.input).includes('harnessId')).toBe(false);
  });

  it('says the title and description are inferred from the instructions, in English and Portuguese', async () => {
    // Arrange
    renderWithOffice(<Open request={{ kind: 'agentType' }} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New agent type' });
    const english = [screen.getByLabelText('Title'), screen.getByLabelText('Description')].map((input) =>
      input.getAttribute('placeholder'),
    );

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Assert
    expect({
      english,
      portuguese: [screen.getByLabelText('Título'), screen.getByLabelText('Descrição')].map((input) =>
        input.getAttribute('placeholder'),
      ),
      any: screen.getByRole('option', { name: 'Qualquer harness (o do escritório: Claude Code)' }) !== null,
    }).toEqual({
      english: ['Inferred from the instructions', 'Inferred from the instructions'],
      portuguese: ['Inferido das instruções', 'Inferido das instruções'],
      any: true,
    });
  });

  it('keeps a type on any harness when it is edited', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      { snapshot: aSnapshot({ harnesses: [aHarness(), gemini], agentTypes: [anAgentType({ anyHarness: true })] }) },
    );
    await screen.findByRole('dialog', { name: 'Edit agent type' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(JSON.stringify(client.commands[0]?.input).includes('harnessId')).toBe(false);
  });

  it('stays open when the agent type cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'agentType', agentTypeId: 'software-engineer' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType()] }),
      },
    );
    client.commandResults['agentTypes.update'] = Fail(new OfficeFailure({ name: 'InvalidAgentTypeFailure' }));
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

  it('maps tiers to models on a built-in harness after its environment', async () => {
    // Arrange
    const claude = aHarness({ tierMap: { lite: 'haiku' } });
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'claude-code' }} />, {
      snapshot: aSnapshot({ harnesses: [claude] }),
    });
    await screen.findByRole('dialog', { name: 'Environment for Claude Code' });

    // Act
    await user.type(screen.getByLabelText('Pro'), 'opus');
    await user.clear(screen.getByLabelText('Lite'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'harnesses.setEnvironment', input: { harnessId: 'claude-code', env: {} } },
      { name: 'harnesses.setTierMap', input: { harnessId: 'claude-code', tierMap: { pro: 'opus' } } },
    ]);
  });

  it('maps tiers on a custom harness after saving it, and stays open when the map is refused', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'gemini' }} />, {
      snapshot,
    });
    client.commandResults['harnesses.setTierMap'] = Fail(new OfficeFailure({ name: 'InvalidHarnessFailure' }));
    await screen.findByRole('dialog', { name: 'Edit harness' });

    // Act
    await user.type(screen.getByLabelText('Standard'), 'gemini-pro');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ sent: client.commands.map((c) => c.name), open: screen.queryByRole('dialog') !== null }).toEqual({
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
    await user.type(screen.getByLabelText('Name'), 'Codex');
    await user.type(screen.getByLabelText('Command'), 'npx');
    await user.type(screen.getByLabelText('Description'), 'OpenAI Codex.');
    await user.type(screen.getByLabelText('Arguments'), ' codex-acp {Enter}{Enter}--verbose');
    await user.type(screen.getByLabelText('Environment'), 'API_KEY=a=b{Enter}DEBUG{Enter} LEVEL = 2');
    await user.type(screen.getByLabelText('Careful'), 'ask');
    await user.type(screen.getByLabelText('Plan first'), '   ');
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
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'claude-code' }} />, {
      snapshot: aSnapshot({ harnesses: [claude] }),
    });
    await screen.findByRole('dialog', { name: 'Environment for Claude Code' });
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
      commands: ['harnesses.setEnvironment', 'harnesses.setCompaction'],
      last: {
        name: 'harnesses.setCompaction',
        input: { harnessId: 'claude-code', compaction: { mode: 'command', command: 'squash' } },
      },
    });
  });

  it('turns compaction off on a custom harness that advertises no compact command', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'gemini' }} />, {
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'Edit harness' });
    const shown = screen.getByText('No compact command advertised').textContent;

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Compaction' }), 'Off');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, last: client.commands.at(-1) }).toEqual({
      shown: 'No compact command advertised',
      last: { name: 'harnesses.setCompaction', input: { harnessId: 'gemini', compaction: { mode: 'off' } } },
    });
  });

  it('shows the command a harness was given and stays open when the change is refused', async () => {
    // Arrange
    const claude = aHarness({ compaction: { mode: 'command', command: 'squash' } });
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'claude-code' }} />, {
      snapshot: aSnapshot({ harnesses: [claude] }),
    });
    client.commandResults['harnesses.setCompaction'] = Fail(new OfficeFailure({ name: 'InvalidHarnessFailure' }));
    await screen.findByRole('dialog', { name: 'Environment for Claude Code' });
    const shown = (screen.getByLabelText('Compact command') as HTMLInputElement).value;

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Compaction' }), 'Automatic');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, last: client.commands.at(-1)?.input, open: screen.queryByRole('dialog') !== null }).toEqual({
      shown: 'squash',
      last: { harnessId: 'claude-code', compaction: { mode: 'auto' } },
      open: true,
    });
  });

  it('edits a harness, suggesting the modes its agent offers', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'gemini' }} />, {
      snapshot,
    });
    await screen.findByRole('dialog', { name: 'Edit harness' });
    const suggested = [...document.querySelectorAll('#harness-modes option')].map((option) => option.textContent);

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

  it('sets only the environment of the built-in Claude Code harness, such as an LLM gateway', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'claude-code' }} />, {
      snapshot,
    });
    const dialog = await screen.findByRole('dialog', { name: 'Environment for Claude Code' });

    // Act
    await user.type(
      screen.getByLabelText('Environment'),
      'ANTHROPIC_BASE_URL=http://localhost:1337{Enter}ANTHROPIC_API_KEY=gateway-key',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      launch: within(dialog).getByText('Bundled adapter').tagName,
      command: within(dialog).queryByLabelText('Command'),
      commands: client.commands,
      dialog: screen.queryByRole('dialog'),
    }).toEqual({
      launch: 'CODE',
      command: null,
      commands: [
        {
          name: 'harnesses.setEnvironment',
          input: {
            harnessId: 'claude-code',
            env: { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' },
          },
        },
      ],
      dialog: null,
    });
  });

  it('shows the command a built-in harness starts with and clears its environment', async () => {
    // Arrange
    const builtInGemini = aHarness({
      id: 'gemini-cli',
      name: 'Gemini CLI',
      launch: { kind: 'command', command: 'gemini', args: ['--acp'] },
      env: { GEMINI_API_KEY: 'secret' },
      builtIn: true,
    });
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'gemini-cli' }} />, {
      snapshot: aSnapshot({ harnesses: [builtInGemini] }),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Environment for Gemini CLI' });

    // Act
    await user.clear(screen.getByLabelText('Environment'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ launch: within(dialog).getByText('gemini --acp').tagName, commands: client.commands }).toEqual({
      launch: 'CODE',
      commands: [{ name: 'harnesses.setEnvironment', input: { harnessId: 'gemini-cli', env: {} } }],
    });
  });

  it('stays open when the environment cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'claude-code' }} />, {
      snapshot,
    });
    client.commandResults['harnesses.setEnvironment'] = Fail(new OfficeFailure({ name: 'InvalidHarnessFailure' }));
    await screen.findByRole('dialog', { name: 'Environment for Claude Code' });

    // Act
    await user.type(screen.getByLabelText('Environment'), 'NOT-OK=1');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Environment for Claude Code' })).toBeInTheDocument();
  });

  it('stays open when the harness cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'harness', harnessId: 'gemini' }} />, {
      snapshot,
    });
    client.commandResults['harnesses.update'] = Fail(new OfficeFailure({ name: 'InvalidHarnessFailure' }));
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
    renderWithOffice(<Open request={{ kind: 'copyAgentType', agentTypeId: 'gone', fromFloorId: 'floor-1' }} />, {
      snapshot: aSnapshot(),
    });

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('copies to the floor picked, and cannot copy with no other floor', async () => {
    // Arrange
    const floors = [aFloor(), aFloor({ id: 'floor-2', name: 'billing' }), aFloor({ id: 'floor-3', name: 'search' })];
    const lonely = renderWithOffice(
      <Open request={{ kind: 'copyAgentType', agentTypeId: 'software-engineer', fromFloorId: 'floor-1' }} />,
      {
        snapshot: aSnapshot({ agentTypes: [anAgentType()] }),
      },
    );
    const disabled = (await screen.findByRole('button', { name: 'Copy' })).hasAttribute('disabled');
    lonely.unmount();
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'copyAgentType', agentTypeId: 'software-engineer', fromFloorId: 'floor-1' }} />,
      { snapshot: aSnapshot({ floors, agentTypes: [anAgentType()] }) },
    );

    // Act
    await user.selectOptions(await screen.findByLabelText('Floor'), 'search');
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    // Assert
    expect({ disabled, commands: client.commands }).toEqual({
      disabled: true,
      commands: [{ name: 'agentTypes.copy', input: { agentTypeId: 'software-engineer', floorId: 'floor-3' } }],
    });
  });
});
