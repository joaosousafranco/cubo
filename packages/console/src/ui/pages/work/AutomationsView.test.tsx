import type { RepeatView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { EventSourceView } from '@cubo/contract/kernel/EventSources';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, anApp, aRule, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { TasksPage } from './TasksPage';

const REPEAT: RepeatView = {
  instruction: 'Answer the new issues',
  everySeconds: 3600,
  paused: false,
  runs: 4,
};

const WATCH = aTask({
  id: 'watch',
  title: 'Watch the build',
  status: 'working',
  repeat: {
    ...REPEAT,
    instruction: 'Fix what broke',
    everySeconds: 600,
    trigger: { kind: 'failingCheck', ruleId: 'rule-1' },
    hours: { days: [5, 1], from: 540, to: 1050 },
    rounds: [
      { at: '2026-12-11T08:00:00.000Z', outcome: 'missed' },
      { at: '2026-12-11T09:00:00.000Z', outcome: 'quiet' },
      { at: '2026-12-11T09:10:00.000Z', outcome: 'worked', tokens: 12_400 },
      { at: '2026-12-11T09:20:00.000Z', outcome: 'worked' },
    ],
  },
});

const ISSUES = aTask({
  id: 'issues',
  title: 'Answer issues',
  status: 'idle',
  repeat: { ...REPEAT, paused: true },
});

const DOCS = aTask({
  id: 'docs',
  title: 'Keep the docs',
  status: 'idle',
  repeat: { ...REPEAT, trigger: { kind: 'files', paths: ['src', 'docs'] } },
});

function renderView(
  tasks: TaskView[] = [WATCH, ISSUES, DOCS],
  options: {
    client?: FakeOfficeClient;
    rules?: ReturnType<typeof aRule>[];
    apps?: ReturnType<typeof anApp>[];
    sources?: EventSourceView[];
  } = {},
) {
  return renderWithOffice(<TasksPage />, {
    client: options.client ?? new FakeOfficeClient(),
    snapshot: aSnapshot({
      tasks,
      rules: options.rules ?? [aRule()],
      apps: options.apps ?? [],
      eventSources: options.sources ?? [],
      agentTypes: [anAgentType(), anAgentType({ id: 'qa', title: 'QA' })],
    }),
    route: '/floors/floor-1/tasks?view=automations',
    path: '/floors/:floorId/tasks',
  });
}

const DEPLOYS: EventSourceView = {
  id: 'src-1',
  connectorId: 'c-1',
  name: 'Deploys',
  createdAt: '2026-12-01T10:00:00.000Z',
  today: { accepted: 0, refused: 0 },
};

const card = (title: string) => screen.getByRole('listitem', { name: title });
const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AutomationsView', () => {
  it('lists the floor’s automations with what starts each, its hours, its last rounds and what a round costs', () => {
    // Act
    renderView();

    // Assert
    const watch = card('Watch the build');
    expect({
      order: screen
        .getAllByRole('listitem')
        .filter((item) => item.hasAttribute('aria-label'))
        .map((item) => item.getAttribute('aria-label')),
      watch: [
        within(watch).getByText(/fails/).textContent,
        within(watch).getByText(/Mon, Fri/).textContent,
        within(watch).getByRole('list').getAttribute('aria-label'),
        within(watch)
          .getAllByRole('listitem')
          .map((dot) => dot.getAttribute('data-outcome')),
        within(watch).getByText(/tokens/).textContent,
        within(watch).getByText('round running').textContent,
      ],
      issues: [
        within(card('Answer issues')).getByText('Every hour').textContent,
        screen.getByText('repeat paused'),
      ],
      docs: within(card('Keep the docs')).getByText(/change/).textContent,
      noRounds: within(card('Keep the docs')).getByText('No rounds yet.').textContent,
    }).toEqual({
      order: ['Answer issues', 'Keep the docs', 'Watch the build'],
      watch: [
        'When “Tests” fails · looks every 10 minutes',
        'Mon, Fri, 09:00–17:30',
        'Last rounds: 2 did work, 1 quiet, 1 missed',
        ['missed', 'quiet', 'worked', 'worked'],
        'A round that does work takes about 12.4K tokens.',
        'round running',
      ],
      issues: ['Every hour', expect.anything()],
      docs: 'When src, docs change · looks every hour',
      noRounds: 'No rounds yet.',
    });
  });

  it('says how to start when the floor has none, and goes back to the tasks', async () => {
    // Arrange
    const { user } = renderView([aTask()]);
    const none = screen.getByText(/No automations on this floor yet/).textContent;

    // Act
    await user.click(screen.getByRole('radio', { name: 'Tasks' }));
    await user.click(screen.getByRole('radio', { name: 'Tasks' }));

    // Assert
    expect({
      none,
      url: locationSpy.current,
      list: screen.getByRole('region', { name: 'Working' }),
    }).toEqual({
      none: 'No automations on this floor yet. Create one, or ask a person to repeat their task.',
      url: '/floors/floor-1/tasks',
      list: expect.anything(),
    });
  });

  it('opens an automation’s task among the tasks, and comes back to the automations', async () => {
    // Arrange
    const { user } = renderView();

    // Act
    await user.click(screen.getByRole('button', { name: 'Open Answer issues' }));
    const opened = locationSpy.current;
    await user.click(screen.getByRole('radio', { name: 'Automations' }));

    // Assert
    expect([opened, locationSpy.current]).toEqual([
      '/floors/floor-1/tasks?selected=issues',
      '/floors/floor-1/tasks?selected=issues&view=automations',
    ]);
  });

  it('runs a round now, pauses, resumes and stops an automation once confirmed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView(undefined, { client });
    const docs = card('Keep the docs');
    const busy = within(card('Watch the build')).getByRole('button', { name: 'Run now' });

    // Act
    await user.click(within(docs).getByRole('button', { name: 'Run now' }));
    await user.click(within(docs).getByRole('button', { name: 'Pause' }));
    await user.click(within(card('Answer issues')).getByRole('button', { name: 'Resume' }));
    await user.click(within(docs).getByRole('button', { name: 'Stop repeating' }));
    await user.click(within(docs).getByRole('button', { name: 'Keep it' }));
    await user.click(within(docs).getByRole('button', { name: 'Stop repeating' }));
    await user.click(within(docs).getByRole('button', { name: 'Stop repeating' }));

    // Assert
    expect(busy).toBeDisabled();
    expect(sent(client)).toEqual([
      ['tasks.repeatRunNow', { taskId: 'docs' }],
      ['tasks.repeatPause', { taskId: 'docs', paused: true }],
      ['tasks.repeatPause', { taskId: 'issues', paused: false }],
      ['tasks.repeatStop', { taskId: 'docs' }],
    ]);
  });

  it('creates an automation that watches files in office hours, for a type, keeping the form when refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['automations.create'] = Fail(
      new OfficeFailure({ name: 'InvalidRepeatFailure', message: 'No' }),
    );
    const { user } = renderView([], { client });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    const create = within(form).getByRole('button', { name: 'Create automation' });
    const blank = create.hasAttribute('disabled');
    type('What to do each round', 'Update the changelog');
    type('Starts', 'files');
    type('Paths in the floor’s folder, separated by commas', 'src, docs');
    type('Every (minutes)', '15');
    await user.click(within(form).getByRole('switch', { name: 'Only in office hours' }));
    await user.click(within(form).getByRole('button', { name: 'Friday' }));
    await user.click(within(form).getByRole('button', { name: 'Sunday' }));
    type('From', '08:00');
    type('To', '12:00');
    type('Who does it', 'qa');

    // Act
    await user.click(create);
    const kept = screen.queryByRole('form') !== null;
    delete client.commandResults['automations.create'];
    await user.click(create);

    // Assert
    const input = {
      floorId: 'floor-1',
      target: { kind: 'agentType', agentTypeId: 'qa' },
      instruction: 'Update the changelog',
      everySeconds: 900,
      trigger: { kind: 'files', paths: ['src', 'docs'] },
      hours: { days: [1, 2, 3, 4, 0], from: 480, to: 720 },
    };
    expect({ blank, kept, sent: sent(client), open: screen.queryByRole('form') }).toEqual({
      blank: true,
      kept: true,
      sent: [
        ['automations.create', input],
        ['automations.create', input],
      ],
      open: null,
    });
  });

  it('creates one on the schedule with a check command, or on a failing check, for whoever fits', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([], { client });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Answer');
    type('Check first (optional command)', ' gh issue list ');
    await user.click(screen.getByRole('button', { name: 'Create automation' }));
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Fix');
    type('Starts', 'failingCheck');
    const hint = screen.getByText(
      'With a trigger, this is how often the office looks.',
    ).textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ hint, sent: sent(client) }).toEqual({
      hint: 'With a trigger, this is how often the office looks.',
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Answer',
            everySeconds: 3600,
            check: 'gh issue list',
          },
        ],
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Fix',
            everySeconds: 3600,
            trigger: { kind: 'failingCheck', ruleId: 'rule-1' },
          },
        ],
      ],
    });
  });

  it('creates one started by an app’s command, and shows what starts it, or that the command is gone', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const steppable = anApp({
      grants: { ...anApp().grants, automations: true, commands: ['refresh', 'publish'] },
    });
    const onApp = (appId: string, command: string) =>
      aTask({
        id: `on-${command}`,
        title: `On ${command}`,
        status: 'idle',
        repeat: { ...REPEAT, everySeconds: 600, trigger: { kind: 'app', appId, command } },
      });
    const { user } = renderView([onApp('app-1', 'refresh'), onApp('gone', 'x')], {
      client,
      apps: [steppable],
    });
    const shown = [
      within(card('On refresh')).getByText(/prints something new/).textContent,
      within(card('On x')).getByText(/prints something new/).textContent,
    ];
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Write the notes');
    type('Starts', 'app');
    const choices = within(screen.getByLabelText('App command'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    type('App command', 'app-1/publish');

    // Act
    await user.click(screen.getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ shown, choices, sent: sent(client) }).toEqual({
      shown: [
        'When “Release notes: Refresh” prints something new · looks every 10 minutes',
        'When “an app command that is gone” prints something new · looks every 10 minutes',
      ],
      choices: ['Release notes: Refresh', 'Release notes: Publish'],
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Write the notes',
            everySeconds: 3600,
            trigger: { kind: 'app', appId: 'app-1', command: 'publish' },
          },
        ],
      ],
    });
  });

  it('edits one started by an app’s command, and offers none while no app lets automations run it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const task = aTask({
      id: 'notes',
      title: 'Notes',
      status: 'idle',
      repeat: { ...REPEAT, trigger: { kind: 'app', appId: 'app-1', command: 'refresh' } },
    });
    const { user } = renderView([task], { client, apps: [anApp()] });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const kept = (screen.getByLabelText('App command') as HTMLSelectElement).value;
    const offered = within(screen.getByLabelText('Starts'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    type('App command', '');

    // Act
    const disabled = screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled');

    // Assert
    expect({ kept, offered, disabled }).toEqual({
      kept: '',
      offered: [
        'On the schedule',
        'When files change',
        'When a check fails',
        'When an app’s command prints something new',
      ],
      disabled: true,
    });
  });

  it('writes a check’s title out where an automation picks it', async () => {
    // Arrange
    const { user } = renderView([], { rules: [aRule({ title: 'Lint\u202E all' })] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));

    // Act
    type('Starts', 'failingCheck');

    // Assert
    expect(screen.getByRole('option', { name: 'Lint\\u202e all' })).toBeInTheDocument();
  });

  it('cannot create one with a bad interval, nor on a failing check of a floor without checks', async () => {
    // Arrange
    const { user } = renderView([], { rules: [] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Fix');

    // Act
    type('Every (minutes)', '0');
    const tooOften = screen
      .getByRole('button', { name: 'Create automation' })
      .hasAttribute('disabled');
    type('Every (minutes)', '2');
    type('Starts', 'failingCheck');

    // Assert
    expect({
      tooOften,
      options: within(screen.getByLabelText('Starts'))
        .getAllByRole('option')
        .map((option) => option.textContent),
      starts: screen.getByLabelText('Starts'),
    }).toEqual({
      tooOften: true,
      options: ['On the schedule', 'When files change'],
      starts: expect.objectContaining({ value: 'schedule' }),
    });
  });

  it('edits an automation from what it is, saying when its check is gone, or cancels', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([WATCH], {
      client,
      rules: [aRule({ id: 'rule-2', title: 'Lint' })],
    });
    const gone = within(card('Watch the build')).getByText(/fails/).textContent;
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Watch the build' });
    type('Check', 'rule-2');
    type('Every (minutes)', '20');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ gone, sent: sent(client), who: screen.queryByLabelText('Who does it') }).toEqual({
      gone: 'When “a check that is gone” fails · looks every 10 minutes',
      sent: [
        [
          'automations.update',
          {
            taskId: 'watch',
            instruction: 'Fix what broke',
            everySeconds: 1200,
            trigger: { kind: 'failingCheck', ruleId: 'rule-2' },
            hours: { days: [5, 1], from: 540, to: 1050 },
          },
        ],
      ],
      who: null,
    });
  });

  it('edits one that watches files, keeping its check command and its hours off', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([{ ...DOCS, repeat: { ...DOCS.repeat!, check: 'git log -1' } }], {
      client,
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    type('Starts', 'schedule');

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ command: screen.queryByRole('form'), sent: sent(client) }).toEqual({
      command: null,
      sent: [
        [
          'automations.update',
          {
            taskId: 'docs',
            instruction: 'Answer the new issues',
            everySeconds: 3600,
            check: 'git log -1',
          },
        ],
      ],
    });
  });

  it('cannot keep office hours without a day, or with an end before their start', async () => {
    // Arrange
    const { user } = renderView([], {});
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Fix');
    await user.click(screen.getByRole('switch', { name: 'Only in office hours' }));
    const create = screen.getByRole('button', { name: 'Create automation' });

    // Act
    type('From', '18:00');
    const backwards = create.hasAttribute('disabled');
    type('From', '');
    const cleared = create.hasAttribute('disabled');
    type('From', '09:00');
    type('To', '');
    const noEnd = create.hasAttribute('disabled');
    type('To', '18:00');
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await user.click(screen.getByRole('button', { name: day }));
    }

    // Assert
    expect({ backwards, cleared, noEnd, noDay: create.hasAttribute('disabled') }).toEqual({
      backwards: true,
      cleared: true,
      noEnd: true,
      noDay: true,
    });
  });

  it('keeps an edit open when the office refuses it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['automations.update'] = Fail(
      new OfficeFailure({ name: 'InvalidRepeatFailure', message: 'No' }),
    );
    const { user } = renderView([DOCS], { client });
    await user.click(screen.getByRole('button', { name: 'Edit' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('form', { name: 'Edit Keep the docs' })).toBeInTheDocument();
  });

  it('creates one that also starts on events of some types, and says every round runs careful', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([], {
      client,
      sources: [DEPLOYS, { ...DEPLOYS, id: 'src-2', name: 'Alerts' }],
    });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    type('What to do each round', 'Triage the deploy');
    const hiddenBefore = screen.queryByLabelText('Event source');

    // Act
    await user.click(within(form).getByRole('switch', { name: 'Start on events' }));
    type('Event source', 'src-2');
    const blank = within(form)
      .getByRole('button', { name: 'Create automation' })
      .hasAttribute('disabled');
    type('Event types', ' deploy.failed, ,alert ');
    const careful = [
      within(form).getByText('Run mode: Careful while it starts on events').textContent,
      within(form).getByText(/every round runs in careful mode/).textContent,
    ];
    await user.click(within(form).getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ hiddenBefore, blank, careful, sent: sent(client) }).toEqual({
      hiddenBefore: null,
      blank: true,
      careful: [
        'Run mode: Careful while it starts on events',
        'While this automation starts on events, every round runs in careful mode: commands, edits and network calls ask first, and “always allow” rules cover only reads. Once a round started by an event ran, it stays careful until you start the task fresh, and agents cannot stop, pause or remove it.',
      ],
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Triage the deploy',
            everySeconds: 3600,
            onEvent: { sourceId: 'src-2', types: ['deploy.failed', 'alert'] },
          },
        ],
      ],
    });
  });

  it('creates one that starts only on events whose data meets conditions, and says what hours do to events', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    type('What to do each round', 'Triage the deploy');
    await user.click(within(form).getByRole('switch', { name: 'Start on events' }));
    type('Event types', 'deploy.failed');
    const noHint = within(form).queryByText(/Events that arrive outside the hours are held/);

    // Act
    await user.click(within(form).getByRole('button', { name: 'Add a condition' }));
    const blank = within(form)
      .getByRole('button', { name: 'Create automation' })
      .hasAttribute('disabled');
    type('Condition 1: field', 'service');
    type('Condition 1: value', 'api');
    await user.click(within(form).getByRole('button', { name: 'Add a condition' }));
    type('Condition 2: field', 'env');
    type('Condition 2: test', 'contains');
    type('Condition 2: test', 'nonsense');
    const unknownTest = (within(form).getByLabelText('Condition 2: test') as HTMLSelectElement)
      .value;
    type('Condition 2: test', 'contains');
    type('Condition 2: value', 'prod');
    await user.click(within(form).getByRole('switch', { name: 'Only in office hours' }));
    const hint = within(form).getByText(
      /Events that arrive outside the hours are held/,
    ).textContent;
    await user.click(within(form).getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ noHint, blank, unknownTest, hint, sent: sent(client) }).toEqual({
      noHint: null,
      unknownTest: 'equals',
      blank: true,
      hint: 'Events that arrive outside the hours are held, up to 20 (older ones are dropped). One round takes them when the hours open. They are lost if the office stops first.',
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Triage the deploy',
            everySeconds: 3600,
            onEvent: {
              sourceId: 'src-1',
              types: ['deploy.failed'],
              conditions: [
                { field: 'service', op: 'equals', value: 'api' },
                { field: 'env', op: 'contains', value: 'prod' },
              ],
            },
            hours: { days: [1, 2, 3, 4, 5], from: 540, to: 1080 },
          },
        ],
      ],
    });
  });

  it('lists the fields the source’s last event held and sends only the ones ticked', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const source = { ...DEPLOYS, dataFields: ['service', 'env'] };
    const { user } = renderView([], { client, sources: [source] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    type('What to do each round', 'Triage the deploy');
    await user.click(within(form).getByRole('switch', { name: 'Start on events' }));
    type('Event types', 'deploy.failed');
    const none = within(form).queryByText(/No fields known yet/);

    // Act
    await user.click(within(form).getByRole('checkbox', { name: 'service' }));
    await user.click(within(form).getByRole('checkbox', { name: 'env' }));
    await user.click(within(form).getByRole('checkbox', { name: 'env' }));
    await user.click(within(form).getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ none, sent: sent(client) }).toEqual({
      none: null,
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Triage the deploy',
            everySeconds: 3600,
            onEvent: { sourceId: 'src-1', types: ['deploy.failed'], fields: ['service'] },
          },
        ],
      ],
    });
  });

  it('says no fields are known yet, picks none by default, and keeps a picked field the last event lacked until it is unticked', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const task = aTask({
      id: 'deploys',
      title: 'Deploys',
      status: 'idle',
      repeat: {
        ...REPEAT,
        onEvent: { sourceId: 'src-1', types: ['deploy.failed'], fields: ['renamed'] },
      },
    });
    const { user } = renderView([task], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Deploys' });
    const none = within(form).getByText(/No fields known yet/).textContent;
    const ticked = (within(form).getByRole('checkbox', { name: 'renamed' }) as HTMLInputElement)
      .checked;

    // Act
    await user.click(within(form).getByRole('checkbox', { name: 'renamed' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ none: !!none, ticked, sent: sent(client).map(([name]) => name) }).toEqual({
      none: true,
      ticked: true,
      sent: ['automations.update'],
    });
    expect(JSON.stringify(sent(client))).not.toContain('fields');
  });

  it('stops at 30 fields', async () => {
    // Arrange
    const names = Array.from({ length: 31 }, (_, index) => `field${index}`);
    const { user } = renderView([], { sources: [{ ...DEPLOYS, dataFields: names }] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    await user.click(within(form).getByRole('switch', { name: 'Start on events' }));

    // Act
    for (const name of names.slice(0, 30))
      await user.click(within(form).getByRole('checkbox', { name }));

    // Assert
    expect(
      (within(form).getByRole('checkbox', { name: 'field30' }) as HTMLInputElement).disabled,
    ).toBe(true);
  });

  it('sets how many rounds an hour events may start, from 1 to 60, and shows what it was when it edits', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const task = aTask({
      id: 'deploys',
      title: 'Deploys',
      status: 'idle',
      repeat: {
        ...REPEAT,
        onEvent: { sourceId: 'src-1', types: ['deploy.failed'], roundsPerHour: 5 },
      },
    });
    const { user } = renderView([task], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Deploys' });
    const shown = (within(form).getByLabelText('Event rounds an hour') as HTMLInputElement).value;
    const save = () => within(form).getByRole('button', { name: 'Save' });

    // Act
    type('Event rounds an hour', '0');
    const zero = save().hasAttribute('disabled');
    type('Event rounds an hour', '61');
    const sixtyOne = save().hasAttribute('disabled');
    type('Event rounds an hour', '2.5');
    const fraction = save().hasAttribute('disabled');
    type('Event rounds an hour', '60');
    const sixty = save().hasAttribute('disabled');
    type('Event rounds an hour', '');
    const none = save().hasAttribute('disabled');
    await user.click(save());

    // Assert
    expect({ shown, zero, sixtyOne, fraction, sixty, none, sent: sent(client) }).toEqual({
      shown: '5',
      zero: true,
      sixtyOne: true,
      fraction: true,
      sixty: false,
      none: false,
      sent: [
        [
          'automations.update',
          {
            taskId: 'deploys',
            instruction: 'Answer the new issues',
            everySeconds: 3600,
            onEvent: { sourceId: 'src-1', types: ['deploy.failed'] },
          },
        ],
      ],
    });
  });

  it('sends the rounds an hour it was given', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderView([], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const form = screen.getByRole('form', { name: 'New automation' });
    type('What to do each round', 'Triage the deploy');
    await user.click(within(form).getByRole('switch', { name: 'Start on events' }));
    type('Event types', 'deploy.failed');
    const hint = within(form).getByText(/At most this many rounds start from events/).textContent;

    // Act
    type('Event rounds an hour', '3');
    await user.click(within(form).getByRole('button', { name: 'Create automation' }));

    // Assert
    expect({ hint, sent: sent(client) }).toEqual({
      hint: 'At most this many rounds start from events each hour, from 1 to 60 (12 when empty). Events past it wait, up to 20, and one round takes them when the hour allows.',
      sent: [
        [
          'automations.create',
          {
            floorId: 'floor-1',
            target: { kind: 'auto' },
            instruction: 'Triage the deploy',
            everySeconds: 3600,
            onEvent: { sourceId: 'src-1', types: ['deploy.failed'], roundsPerHour: 3 },
          },
        ],
      ],
    });
  });

  it('shows the conditions of one it edits, takes one away, and stops at five', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const task = aTask({
      id: 'deploys',
      title: 'Deploys',
      status: 'idle',
      repeat: {
        ...REPEAT,
        onEvent: {
          sourceId: 'src-1',
          types: ['deploy.failed'],
          conditions: [
            { field: 'service', op: 'equals', value: 'api' },
            { field: 'env', op: 'contains', value: 'prod' },
          ],
        },
      },
    });
    const { user } = renderView([task], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Deploys' });
    const shown = [
      (within(form).getByLabelText('Condition 1: field') as HTMLInputElement).value,
      (within(form).getByLabelText('Condition 2: test') as HTMLSelectElement).value,
      (within(form).getByLabelText('Condition 2: value') as HTMLInputElement).value,
    ];

    // Act
    await user.click(within(form).getByRole('button', { name: 'Remove condition 1' }));
    for (let index = 0; index < 4; index += 1)
      await user.click(within(form).getByRole('button', { name: 'Add a condition' }));
    const full = within(form)
      .getByRole('button', { name: 'Add a condition' })
      .hasAttribute('disabled');
    for (let index = 5; index >= 2; index -= 1)
      await user.click(within(form).getByRole('button', { name: `Remove condition ${index}` }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, full, sent: sent(client) }).toEqual({
      shown: ['service', 'contains', 'prod'],
      full: true,
      sent: [
        [
          'automations.update',
          {
            taskId: 'deploys',
            instruction: 'Answer the new issues',
            everySeconds: 3600,
            onEvent: {
              sourceId: 'src-1',
              types: ['deploy.failed'],
              conditions: [{ field: 'env', op: 'contains', value: 'prod' }],
            },
          },
        ],
      ],
    });
  });

  it('cannot start on events while there is no event source, and says where to add one', async () => {
    // Arrange
    const { user } = renderView([]);
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    type('What to do each round', 'Triage the deploy');

    // Act
    await user.click(screen.getByRole('switch', { name: 'Start on events' }));

    // Assert
    expect([
      screen.getByText('Add an event source in Library, Connections first.').textContent,
      screen.getByRole('button', { name: 'Create automation' }).hasAttribute('disabled'),
    ]).toEqual(['Add an event source in Library, Connections first.', true]);
  });

  it('edits one that starts on events, keeping the data fields the user let through', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const task = aTask({
      id: 'deploys',
      title: 'Deploys',
      status: 'idle',
      repeat: {
        ...REPEAT,
        onEvent: { sourceId: 'src-1', types: ['deploy.failed'], fields: ['service'] },
      },
    });
    const { user } = renderView([task], { client, sources: [DEPLOYS] });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Deploys' });

    // Act
    const shown = [
      (within(form).getByLabelText('Event source') as HTMLSelectElement).value,
      (within(form).getByLabelText('Event types') as HTMLInputElement).value,
    ];
    type('Event types', 'deploy.failed, deploy.slow');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, sent: sent(client) }).toEqual({
      shown: ['src-1', 'deploy.failed'],
      sent: [
        [
          'automations.update',
          {
            taskId: 'deploys',
            instruction: 'Answer the new issues',
            everySeconds: 3600,
            onEvent: {
              sourceId: 'src-1',
              types: ['deploy.failed', 'deploy.slow'],
              fields: ['service'],
            },
          },
        ],
      ],
    });
  });

  it('shows what starts an event automation, its event rounds, and that its source is gone', () => {
    // Arrange
    const at = '2026-12-11T09:00:00.000Z';
    const fromDeploys = aTask({
      id: 'deploys',
      title: 'Deploys',
      status: 'idle',
      repeat: {
        ...REPEAT,
        onEvent: { sourceId: 'src-1', types: [] },
        rounds: [{ at, outcome: 'event' }],
      },
    });
    const orphan = aTask({
      id: 'orphan',
      title: 'Orphan',
      status: 'idle',
      repeat: { ...REPEAT, onEvent: { sourceId: 'src-9', types: [] } },
    });

    // Act
    renderView([fromDeploys, orphan], { sources: [DEPLOYS] });

    // Assert
    const rounds = within(card('Deploys')).getByRole('list', { name: /started by events/ });
    expect({
      named: within(card('Deploys')).getByText(/Also when an event arrives from Deploys/)
        .textContent,
      gone: within(card('Orphan')).getByText(/an event source that is gone/).textContent,
      label: rounds.getAttribute('aria-label'),
      dot: within(rounds).getByRole('listitem').getAttribute('data-outcome'),
      title: within(rounds)
        .getByRole('listitem')
        .getAttribute('title')
        ?.endsWith('started by an event'),
    }).toEqual({
      named: 'Every hour · Also when an event arrives from Deploys',
      gone: 'Every hour · Also when an event arrives from an event source that is gone',
      label: 'Last rounds: 0 did work, 0 quiet, 0 missed, 1 started by events',
      dot: 'event',
      title: true,
    });
  });
});
