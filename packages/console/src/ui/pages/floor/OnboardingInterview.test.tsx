import type { PlaybookView } from '@cubo/contract/contract/OfficeSnapshot';
import type { StarterTeam } from '@cubo/contract/kernel/Interview';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aHarness, anAgentType, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OnboardingInterview } from './OnboardingInterview';

const FLOOR = aFloor({ name: 'shop', departments: [], interview: { state: 'pending' } });
const READING = {
  found: 'A shop in TypeScript.',
  read: ['README.md', 'package.json'],
  questions: ['Who uses it?', 'Is it live?'],
};
const TEAM: StarterTeam = {
  hires: [{ agentTypeId: 'software-engineer', department: 'Build', reason: 'Writes the features' }],
  autonomy: { preset: 'careful', reason: 'It is live' },
  loop: { instruction: 'Check new issues', everyMinutes: 30, reason: 'They come daily' },
  firstTask: { title: 'Cart tests', prompt: 'Add tests to the cart', reason: 'Nothing covers it' },
  notes: [
    { kind: 'gotcha', text: 'Run the stub server first.' },
    { kind: 'link', text: 'See docs/api.md.' },
  ],
};
const TYPES = [
  anAgentType(),
  anAgentType({ id: 'tester', title: 'Tester' }),
  anAgentType({ id: 'tmp', title: 'Once', temporary: true }),
];

const aPlaybook = (overrides: Partial<PlaybookView>): PlaybookView => ({
  id: 'quick',
  title: 'Quick',
  description: 'Small changes.',
  floors: 'any',
  sendBack: 2,
  steps: [],
  text: '',
  builtIn: false,
  record: { runs: 0, done: 0, untouched: 0 },
  ...overrides,
});

function interview(
  results: Partial<FakeOfficeClient['commandResults']> = {},
  playbooks: PlaybookView[] = [],
) {
  const client = new FakeOfficeClient();
  client.commandResults = {
    'floors.interview': Ok(READING),
    'floors.proposeTeam': Ok(TEAM),
    ...results,
  };
  const rendered = renderWithOffice(<OnboardingInterview floor={FLOOR} />, {
    client,
    snapshot: aSnapshot({ floors: [FLOOR], agentTypes: TYPES, playbooks }),
  });
  return rendered;
}

const sent = (client: FakeOfficeClient, name: string) =>
  client.commands.filter((command) => command.name === name).map((command) => command.input);

describe('OnboardingInterview', () => {
  it('says which files it skipped because it may not read them, with the command that gives access', async () => {
    // Arrange
    const fix = `sudo chown -R "$USER" '/work/shop/.env'`;
    const skipped = {
      folder: '/work/shop',
      paths: ['/work/shop/.env'],
      more: 0,
      system: 'linux' as const,
      fix,
    };

    // Act
    interview({ 'floors.interview': Ok({ ...READING, skipped }) });

    // Assert
    const list = await screen.findByRole('list', {
      name: 'Files Cubo may not read, which it went on without',
    });
    expect({
      paths: within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      says: screen.getByText((text) => text.includes('run this in a terminal')) !== null,
      fix: screen.getByText(fix).tagName,
    }).toEqual({ paths: ['/work/shop/.env'], says: true, fix: 'PRE' });
  });

  it('says how to give access on Windows, with no command, and how many more it skipped', async () => {
    // Arrange
    const skipped = {
      folder: 'C:\\shop',
      paths: ['C:\\shop\\a.md'],
      more: 2,
      system: 'windows' as const,
    };

    // Act
    interview({ 'floors.interview': Ok({ ...READING, skipped }) });

    // Assert
    const list = await screen.findByRole('list', {
      name: 'Files Cubo may not read, which it went on without',
    });
    expect({
      paths: within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      says: screen.getByText((text) => text.includes('Properties > Security > Edit')) !== null,
      copy: screen.queryByRole('button', { name: 'Copy command' }),
    }).toEqual({ paths: ['C:\\shop\\a.md', 'and 2 more'], says: true, copy: null });
  });

  it('warns when the command gives access to a whole folder', async () => {
    // Arrange
    const skipped = {
      folder: '/work/shop',
      paths: ['/work/shop/a.md'],
      more: 0,
      system: 'linux' as const,
      fix: `sudo chown -R "$USER" '/work/shop'`,
      shared: '/work/shop',
    };

    // Act
    interview({ 'floors.interview': Ok({ ...READING, skipped }) });

    // Assert
    expect(
      await screen.findByRole('note', { name: 'This command changes the whole folder' }),
    ).toBeInTheDocument();
  });

  it('reads the folder, says what it found, takes the answers and proposes a team', async () => {
    // Arrange
    const { user, client } = interview();
    await screen.findByText('A shop in TypeScript.');

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Who uses it?' }), 'Our clients');
    await user.click(screen.getByRole('button', { name: 'Propose a team' }));
    await screen.findByRole('region', { name: 'Starter team' });

    // Assert
    expect({
      read: screen.getByText('Read README.md, package.json.').isConnected,
      step: screen.getByRole('listitem', { current: 'step' }).textContent,
      proposed: sent(client, 'floors.proposeTeam'),
      people: within(screen.getByRole('list', { name: 'People to hire' }))
        .getAllByRole('listitem')
        .map((row) => row.textContent),
      types: within(screen.getByRole('combobox', { name: 'Agent type' }))
        .getAllByRole('option')
        .map((option) => option.textContent),
      why: screen.getByText('Why: It is live').isConnected,
    }).toEqual({
      read: true,
      step: '3. Team',
      proposed: [
        {
          floorId: 'floor-1',
          found: 'A shop in TypeScript.',
          answers: [
            { question: 'Who uses it?', answer: 'Our clients' },
            { question: 'Is it live?', answer: '' },
          ],
        },
      ],
      people: ['Software EngineerTesterWhy: Writes the features'],
      types: ['Software Engineer', 'Tester'],
      why: true,
    });
  });

  it('sets the floor up with the team as edited', async () => {
    // Arrange
    const { user, client } = interview();
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    await screen.findByRole('region', { name: 'Starter team' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Add someone' }));
    await user.selectOptions(screen.getAllByRole('combobox', { name: 'Agent type' })[0]!, 'tester');
    await user.clear(screen.getAllByRole('textbox', { name: 'Department' })[0]!);
    await user.type(screen.getAllByRole('textbox', { name: 'Department' })[0]!, ' Quality ');
    await user.click(screen.getByRole('button', { name: 'Remove the Software Engineer' }));
    await user.click(screen.getByRole('radio', { name: 'Careful' }));
    await user.click(screen.getByRole('radio', { name: 'Autopilot' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Every (minutes)' }), {
      target: { value: '45' },
    });
    await user.type(screen.getByRole('textbox', { name: 'Each round' }), ' and label them');
    await user.clear(screen.getByRole('textbox', { name: 'Cart tests' }));
    await user.type(screen.getByRole('textbox', { name: 'Cart tests' }), 'Test the cart');
    await user.click(screen.getByRole('switch', { name: /See docs\/api\.md/ }));
    await user.click(screen.getByRole('button', { name: 'Set up the floor' }));

    // Assert
    expect(sent(client, 'floors.setUp')).toEqual([
      {
        floorId: 'floor-1',
        found: 'A shop in TypeScript.',
        team: {
          hires: [{ agentTypeId: 'tester', department: 'Quality', reason: 'Writes the features' }],
          autonomy: { preset: 'autopilot', reason: 'It is live' },
          loop: {
            instruction: 'Check new issues and label them',
            everyMinutes: 45,
            reason: 'They come daily',
          },
          firstTask: { title: 'Cart tests', prompt: 'Test the cart', reason: 'Nothing covers it' },
          notes: [{ kind: 'gotcha', text: 'Run the stub server first.' }],
        },
      },
    ]);
  });

  describe('the first draft of the spec', () => {
    afterEach(() => vi.restoreAllMocks());

    describe('happy path', () => {
      it('shows the first draft of the spec, and sends each requirement switched on or off', async () => {
        // Arrange
        const spec = [
          {
            capability: 'Checkout',
            title: 'Pay by card',
            statement: 'The shop takes card payments.',
            when: 'a client pays by card',
            then: 'the order is paid',
          },
          {
            capability: 'Catalogue',
            title: 'Search',
            statement: 'Clients find products by name.',
            when: 'a client searches for mugs',
            then: 'mugs are listed',
          },
        ];
        const { user, client } = interview({ 'floors.proposeTeam': Ok({ ...TEAM, spec }) });
        await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
        const draft = await screen.findByRole('group', { name: 'A first draft of the spec' });

        // Act
        await user.click(within(draft).getByRole('switch', { name: /Search/ }));
        await user.click(screen.getByRole('button', { name: 'Set up the floor' }));

        // Assert
        expect({
          shown: within(draft).getByText('When a client pays by card, then the order is paid.')
            .isConnected,
          sent: sent(client, 'floors.setUp'),
        }).toEqual({
          shown: true,
          sent: [
            expect.objectContaining({
              team: expect.objectContaining({
                spec: [
                  { ...spec[0], on: true },
                  { ...spec[1], on: false },
                ],
              }),
            }),
          ],
        });
      });

      it('keeps two draft requirements that read the same apart, each with its own switch', async () => {
        // Arrange
        const same = {
          capability: 'Checkout',
          title: 'Pay by card',
          statement: 'The shop takes card payments.',
          when: 'a client pays by card',
          then: 'the order is paid',
        };
        const errors = vi.spyOn(console, 'error');
        const { user, client } = interview({
          'floors.proposeTeam': Ok({ ...TEAM, spec: [same, same] }),
        });
        await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
        const draft = await screen.findByRole('group', { name: 'A first draft of the spec' });

        // Act
        await user.click(within(draft).getAllByRole('switch', { name: /Pay by card/ })[1]!);
        await user.click(screen.getByRole('button', { name: 'Set up the floor' }));

        // Assert
        expect({
          keyWarnings: errors.mock.calls.filter((call) => String(call[0]).includes('same key')),
          sent: sent(client, 'floors.setUp'),
        }).toEqual({
          keyWarnings: [],
          sent: [
            expect.objectContaining({
              team: expect.objectContaining({
                spec: [
                  { ...same, on: true },
                  { ...same, on: false },
                ],
              }),
            }),
          ],
        });
      });
    });
  });

  it('shows the playbook the first task follows, among those that fit the floor, and lets you change it', async () => {
    // Arrange
    const team = { ...TEAM, firstTask: { ...TEAM.firstTask!, playbookId: 'quick' } };
    const { user, client } = interview({ 'floors.proposeTeam': Ok(team) }, [
      aPlaybook({}),
      aPlaybook({ id: 'careful', title: 'Careful' }),
      aPlaybook({ id: 'branchy', title: 'Branchy', floors: 'git' }),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    const select = await screen.findByRole('combobox', { name: 'Follows the playbook' });
    const chosen = () => within(select).getByRole('option', { selected: true }).textContent;
    const shown = { value: chosen(), options: within(select).getAllByRole('option') };

    // Act
    await user.selectOptions(select, '');
    const cleared = chosen();
    await user.selectOptions(select, 'careful');
    await user.click(screen.getByRole('button', { name: 'Set up the floor' }));

    // Assert
    expect({
      shown: shown.value,
      options: shown.options.map((option) => option.textContent),
      cleared,
      sent: sent(client, 'floors.setUp'),
    }).toEqual({
      shown: 'Quick',
      options: ['No playbook', 'Quick', 'Careful'],
      cleared: 'No playbook',
      sent: [
        expect.objectContaining({
          team: expect.objectContaining({
            firstTask: {
              title: 'Cart tests',
              prompt: 'Add tests to the cart',
              reason: 'Nothing covers it',
              playbookId: 'careful',
            },
          }),
        }),
      ],
    });
  });

  it('leaves out the loop and the task switched off, and waits for what each needs', async () => {
    // Arrange
    const { user, client } = interview({
      'floors.setUp': Fail(new OfficeFailure({ name: 'StorageFailure' })),
    });
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    await screen.findByRole('region', { name: 'Starter team' });
    const setUp = screen.getByRole('button', { name: 'Set up the floor' });

    // Act
    await user.clear(screen.getByRole('textbox', { name: 'Each round' }));
    const noInstruction = setUp.hasAttribute('disabled');
    await user.click(screen.getByRole('switch', { name: 'A loop' }));
    await user.clear(screen.getByRole('textbox', { name: 'Cart tests' }));
    const noPrompt = setUp.hasAttribute('disabled');
    await user.click(screen.getByRole('switch', { name: 'First task' }));
    await user.clear(screen.getByRole('textbox', { name: 'Department' }));
    const noDepartment = setUp.hasAttribute('disabled');
    await user.type(screen.getByRole('textbox', { name: 'Department' }), 'Build');
    await user.click(setUp);

    // Assert
    expect({
      noInstruction,
      noPrompt,
      noDepartment,
      team: sent(client, 'floors.setUp'),
      again: screen.getByRole('button', { name: 'Set up the floor' }).hasAttribute('disabled'),
    }).toEqual({
      noInstruction: true,
      noPrompt: true,
      noDepartment: true,
      team: [
        {
          floorId: 'floor-1',
          found: 'A shop in TypeScript.',
          team: { hires: [TEAM.hires[0]], autonomy: TEAM.autonomy, notes: TEAM.notes },
        },
      ],
      again: false,
    });
  });

  it('offers a loop and a first task the office left out, and hires nobody when everyone is removed', async () => {
    // Arrange
    const { user, client } = interview({
      'floors.proposeTeam': Ok({
        hires: [...TEAM.hires, { agentTypeId: 'gone', department: 'Old', reason: '' }],
        autonomy: { preset: 'balanced', reason: '' },
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    await screen.findByRole('region', { name: 'Starter team' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove the Software Engineer' }));
    await user.click(screen.getByRole('button', { name: 'Remove the gone' }));
    await user.click(screen.getByRole('switch', { name: 'A loop' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Every (minutes)' }), {
      target: { value: '0' },
    });
    const tooOften = screen
      .getByRole('button', { name: 'Set up the floor' })
      .hasAttribute('disabled');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Every (minutes)' }), {
      target: { value: '2000' },
    });
    const tooRare = screen
      .getByRole('button', { name: 'Set up the floor' })
      .hasAttribute('disabled');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Every (minutes)' }), {
      target: { value: '15' },
    });
    await user.type(screen.getByRole('textbox', { name: 'Each round' }), 'Check');
    await user.click(screen.getByRole('switch', { name: 'First task' }));
    await user.type(screen.getByRole('textbox', { name: 'The task' }), 'Start');
    await user.click(screen.getByRole('button', { name: 'Set up the floor' }));

    // Assert
    expect({
      nobody: screen.getByText('Nobody yet: the office hires when work comes in.').isConnected,
      tooOften,
      tooRare,
      team: sent(client, 'floors.setUp'),
    }).toEqual({
      nobody: true,
      tooOften: true,
      tooRare: true,
      team: [
        {
          floorId: 'floor-1',
          found: 'A shop in TypeScript.',
          team: {
            hires: [],
            autonomy: { preset: 'balanced', reason: '' },
            loop: { instruction: 'Check', everyMinutes: 15, reason: '' },
            firstTask: { title: '', prompt: 'Start', reason: '' },
            notes: [],
          },
        },
      ],
    });
  });

  it('asks again when the reading or the proposal fails, and says when it has no questions or files', async () => {
    // Arrange
    const { user, client } = interview({
      'floors.interview': Fail(new OfficeFailure({ name: 'OracleFailure', message: 'timeout' })),
      'floors.proposeTeam': Ok({ nonsense: true }),
    });
    await screen.findByText('The office could not read the folder.');

    // Act
    client.commandResults['floors.interview'] = Ok({ found: 'Empty.', read: [], questions: [] });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Empty.');
    await user.click(screen.getByRole('button', { name: 'Propose a team' }));
    await screen.findByText('The office could not propose a team.');
    client.commandResults['floors.proposeTeam'] = Ok(TEAM);
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    // Assert
    expect({
      noFiles: screen.getByText('No documents to read: it looked at the files only.').isConnected,
      team: (await screen.findByRole('region', { name: 'Starter team' })).isConnected,
      reads: sent(client, 'floors.interview').length,
      proposals: sent(client, 'floors.proposeTeam').length,
    }).toEqual({ noFiles: true, team: true, reads: 2, proposals: 2 });
  });

  it('asks the person to sign in when the office agent needs it, not to fix the folder, and reads it once signed in', async () => {
    // Arrange
    const signIn = new OfficeFailure({
      name: 'HarnessAuthenticationFailure',
      harnessId: 'claude-code',
      message: 'Authentication required',
    });
    const probe = {
      agentName: 'Claude Agent',
      models: [],
      modes: [],
      authMethods: [{ id: 'login', name: 'Claude login', description: 'Opens a browser' }],
      supportsResume: true,
      needsSignIn: false,
      probedAt: '2026-12-17T10:00:00.000Z',
    };
    const client = new FakeOfficeClient();
    client.commandResults = { 'floors.interview': Fail(signIn) };
    const { user } = renderWithOffice(<OnboardingInterview floor={FLOOR} />, {
      client,
      snapshot: aSnapshot({ floors: [FLOOR], agentTypes: TYPES, harnesses: [aHarness({ probe })] }),
    });
    const alert = await screen.findByRole('alert');
    const said = alert.textContent;

    // Act
    client.commandResults['floors.interview'] = Ok(READING);
    await user.click(within(alert).getByRole('button', { name: 'Sign in: Claude login' }));
    await screen.findByText('A shop in TypeScript.');

    // Assert
    expect({
      said,
      signIns: sent(client, 'harnesses.authenticate'),
      reads: sent(client, 'floors.interview').length,
      alert: screen.queryByRole('alert'),
    }).toEqual({
      said: expect.stringContaining(
        'Claude Code needs you to sign in before the office can read the folder.',
      ),
      signIns: [{ harnessId: 'claude-code', methodId: 'login' }],
      reads: 2,
      alert: null,
    });
  });

  it('sends the person to Harnesses to sign in when the office agent offers no way to sign in from here', async () => {
    // Arrange
    const signIn = new OfficeFailure({
      name: 'HarnessAuthenticationFailure',
      harnessId: 'gone',
      message: 'Sign in',
    });

    // Act
    interview({ 'floors.interview': Fail(signIn) });

    // Assert
    const alert = await screen.findByRole('alert');
    expect({
      said: alert.textContent,
      link: within(alert).getByRole('link', { name: 'Open Harnesses' }).getAttribute('href'),
    }).toEqual({
      said: expect.stringContaining(
        'gone needs you to sign in before the office can read the folder.',
      ),
      link: '/harnesses',
    });
  });

  it("asks for the office harness's sign-in when proposing a team needs one, and stays put when the sign-in fails", async () => {
    // Arrange
    const probe = {
      agentName: 'Claude Agent',
      models: [],
      modes: [],
      authMethods: [{ id: 'login', name: 'Claude login' }],
      supportsResume: true,
      needsSignIn: false,
      probedAt: '2026-12-17T10:00:00.000Z',
    };
    const client = new FakeOfficeClient();
    client.commandResults = {
      'floors.interview': Ok(READING),
      'floors.proposeTeam': Fail(
        new OfficeFailure({ name: 'HarnessAuthenticationFailure', message: 'Sign in' }),
      ),
      'harnesses.authenticate': Fail(
        new OfficeFailure({ name: 'HarnessAuthenticationFailure', message: 'denied' }),
      ),
    };
    const { user } = renderWithOffice(<OnboardingInterview floor={FLOOR} />, {
      client,
      snapshot: aSnapshot({ floors: [FLOOR], agentTypes: TYPES, harnesses: [aHarness({ probe })] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    const alert = await screen.findByRole('alert');
    const said = alert.textContent;

    // Act
    await user.click(within(alert).getByRole('button', { name: 'Sign in: Claude login' }));

    // Assert
    expect({
      said,
      proposals: sent(client, 'floors.proposeTeam').length,
      still: screen.getByRole('alert').isConnected,
    }).toEqual({
      said: expect.stringContaining(
        'Claude Code needs you to sign in before the office can propose a team.',
      ),
      proposals: 1,
      still: true,
    });
  });

  it('says only that it could not read the folder when the reading it got is unusable', async () => {
    // Act
    interview({ 'floors.interview': Ok({ nonsense: true }) });

    // Assert
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The office could not read the folder.Try again',
    );
  });

  it('says why the office could not read the folder', async () => {
    // Act
    interview({
      'floors.interview': Fail(
        new OfficeFailure({
          name: 'OracleFailure',
          message: 'the model did not answer within 90 seconds',
        }),
      ),
    });

    // Assert
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The office could not read the folder.the model did not answer within 90 seconds',
    );
  });

  it('says it has no questions, and skips at any step, keeping what it found once it read the folder', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('floors.interview');
    client.commandResults = { 'floors.interview': Ok({ ...READING, questions: [] }) };
    const { user } = renderWithOffice(<OnboardingInterview floor={FLOOR} />, {
      client,
      snapshot: aSnapshot({ floors: [FLOOR], agentTypes: TYPES }),
    });
    const reading = screen.getByRole('status').textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Skip, start empty' }));
    client.releaseCommands();
    await screen.findByText('The office has no questions.');
    await user.click(screen.getByRole('button', { name: 'Skip, start empty' }));

    // Assert
    expect({ reading, skips: sent(client, 'floors.skipInterview') }).toEqual({
      reading: 'Reading the folder…',
      skips: [{ floorId: 'floor-1' }, { floorId: 'floor-1', found: 'A shop in TypeScript.' }],
    });
  });

  it('skips from the proposed team', async () => {
    // Arrange
    const { user, client } = interview();
    await user.click(await screen.findByRole('button', { name: 'Propose a team' }));
    await screen.findByRole('region', { name: 'Starter team' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Skip, start empty' }));

    // Assert
    expect(sent(client, 'floors.skipInterview')).toEqual([
      { floorId: 'floor-1', found: 'A shop in TypeScript.' },
    ]);
  });
});
