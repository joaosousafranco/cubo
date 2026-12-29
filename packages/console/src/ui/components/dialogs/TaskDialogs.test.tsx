import type { PlaybookView, StaffingCheckView } from '@cubo/contract/contract/OfficeSnapshot';
import { DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  aHarness,
  anAgentType,
  aPerson,
  aRule,
  aSnapshot,
  aTask,
} from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { stubMicrophone } from '../../../../test/microphone';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { type DialogRequest, useDialogs } from './DialogsContext';

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

const assignCheck: StaffingCheckView = {
  agentTypeId: 'reviewer',
  decision: { kind: 'assign', staffId: 'staff-2', staffName: 'Grace' },
  ofType: 1,
  ofTypeWorking: 0,
  peopleWorking: 0,
  limit: 3,
};

const hireCheck: StaffingCheckView = {
  agentTypeId: 'reviewer',
  decision: { kind: 'hire', name: 'Zeno', departmentName: 'Code review', newDepartment: false },
  ofType: 1,
  ofTypeWorking: 1,
  peopleWorking: 1,
  limit: 3,
};

describe('NewTaskDialog', () => {
  const newTask: DialogRequest = { kind: 'newTask', floorId: 'floor-1' };
  const snapshot = aSnapshot({
    staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace', agentTypeId: 'reviewer' })],
    agentTypes: [
      anAgentType(),
      anAgentType({ id: 'reviewer', title: 'Reviewer', defaultRunMode: 'plan' }),
    ],
  });

  describe('dictation', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('puts the words heard where the cursor is', async () => {
      // Arrange
      stubMicrophone();
      const client = new FakeOfficeClient();
      client.commandResults['speech.transcribe'] = Ok({ text: 'and test it' });
      const { user } = renderWithOffice(<Open request={newTask} />, { snapshot, client });
      await screen.findByRole('dialog', { name: 'New task' });

      // Act
      await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
      await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));

      // Assert
      expect(await screen.findByDisplayValue('and test it')).toBe(
        screen.getByLabelText('What should be done?'),
      );
    });
  });

  it('lets the office decide by default, and closes at once while the office starts the task', async () => {
    // Arrange
    const { user, client, store } = renderWithOffice(<Open request={newTask} />, { snapshot });
    client.hold('starts');
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.type(screen.getByLabelText('What should be done?'), 'Fix the build');
    await user.click(screen.getByRole('button', { name: 'Give task' }));

    // Assert
    expect({
      hint: screen.queryByText(/The office reads the task/),
      dialog: screen.queryByRole('dialog'),
      commands: client.commands,
      starting: store.getState().starting.map((start) => start.prompt),
    }).toEqual({
      hint: null,
      dialog: null,
      commands: [
        {
          name: 'tasks.create',
          input: {
            floorId: 'floor-1',
            prompt: 'Fix the build',
            runMode: 'manual',
            finishOnItsOwn: true,
            target: { kind: 'auto' },
            startId: expect.any(String),
          },
        },
      ],
      starting: ['Fix the build'],
    });
  });

  describe('taking over a failed task', () => {
    const failed = aTask({ id: 'broken', title: 'Broken build', status: 'failed' });
    const withFailed = { ...snapshot, tasks: [failed] };
    const takeOver: DialogRequest = {
      kind: 'newTask',
      floorId: 'floor-1',
      prompt: 'Fix the build',
      replaces: 'broken',
    };

    it.each([
      {
        language: 'en',
        says: 'Once this task starts, “Broken build” is closed and its card goes.',
      },
      {
        language: 'pt-PT',
        says: 'Quando esta tarefa começar, “Broken build” é fechada e o seu cartão desaparece.',
      },
    ])('says it closes the failed task once it starts ($language)', async ({ language, says }) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));

      // Act
      renderWithOffice(<Open request={takeOver} />, { snapshot: withFailed });

      // Assert
      expect((await screen.findByRole('dialog')).textContent).toContain(says);
      await act(() => i18n.changeLanguage('en'));
    });

    it.each([
      {
        language: 'en',
        says: '“Broken build” is working again, so it stays open once this task starts.',
      },
      {
        language: 'pt-PT',
        says: '“Broken build” voltou a trabalhar, por isso fica aberta quando esta tarefa começar.',
      },
    ])(
      'says the task stays open once it works again while the dialog is open ($language)',
      async ({ language, says }) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));
        const { client } = renderWithOffice(<Open request={takeOver} />, {
          snapshot: withFailed,
        });
        const dialog = await screen.findByRole('dialog');

        // Act
        act(() =>
          client.emit({
            type: 'snapshot',
            snapshot: { ...snapshot, tasks: [{ ...failed, status: 'working' }] },
          }),
        );

        // Assert
        expect(dialog.textContent).toContain(says);
        await act(() => i18n.changeLanguage('en'));
      },
    );

    it('closes the failed task once the new task starts, so its card goes', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.startResult = Ok({
        task: aTask({ id: 'new' }),
        outcome: 'assigned',
        also: [],
        notStarted: [],
      });
      const { user } = renderWithOffice(<Open request={takeOver} />, {
        snapshot: withFailed,
        client,
      });
      await screen.findByRole('dialog', { name: 'New task' });

      // Act
      await user.click(screen.getByRole('button', { name: 'Give task' }));

      // Assert
      await eventually(() =>
        expect(client.commands.map((command) => command.name)).toEqual([
          'tasks.create',
          'tasks.close',
        ]),
      );
      expect(client.commands[1]).toEqual({ name: 'tasks.close', input: { taskId: 'broken' } });
    });

    it.each([
      {
        change: 'retried',
        tasks: [{ ...failed, status: 'working' as const }],
        told: [['“Broken build” was left open: it is working again.']],
      },
      { change: 'closed', tasks: [], told: [] },
    ])(
      'closes nothing when the task was $change while the dialog was open, and says why it stays',
      async ({ tasks, told }) => {
        // Arrange
        const info = vi.spyOn(toast, 'info').mockImplementation(() => 0);
        const client = new FakeOfficeClient();
        client.startResult = Ok({
          task: aTask({ id: 'new' }),
          outcome: 'assigned',
          also: [],
          notStarted: [],
        });
        const { user } = renderWithOffice(<Open request={takeOver} />, {
          snapshot: withFailed,
          client,
        });
        await screen.findByRole('dialog', { name: 'New task' });
        client.hold('starts');
        await user.click(screen.getByRole('button', { name: 'Give task' }));

        // Act
        act(() =>
          client.emit({
            type: 'snapshot',
            snapshot: { ...snapshot, tasks },
          }),
        );
        act(() => client.release('starts'));
        await settle();

        // Assert
        expect({
          commands: client.commands.map((command) => command.name),
          told: info.mock.calls,
        }).toEqual({ commands: ['tasks.create'], told });
        info.mockRestore();
      },
    );

    it('leaves the failed task open when the new task does not start', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<Open request={takeOver} />, {
        snapshot: withFailed,
      });
      await screen.findByRole('dialog', { name: 'New task' });

      // Act
      await user.click(screen.getByRole('button', { name: 'Give task' }));
      await settle();

      // Assert
      expect(client.commands.map((command) => command.name)).toEqual(['tasks.create']);
    });
  });

  it('sends the attachments with the new task', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New task' });
    await user.type(screen.getByLabelText('What should be done?'), 'Match the mock-up');

    // Act
    await user.upload(
      screen.getByTestId('attach-input'),
      new File(['x'], 'mock.png', { type: 'image/png' }),
    );
    await screen.findByText('mock.png');
    await user.click(screen.getByRole('button', { name: 'Give task' }));

    // Assert
    expect(client.commands.at(-1)).toEqual({
      name: 'tasks.create',
      input: expect.objectContaining({
        prompt: 'Match the mock-up {image 1}',
        attachments: [{ name: 'mock.png', mediaType: 'image/png', data: btoa('x') }],
      }),
    });
  });

  it('gives a task to a person hired with only the skills picked, at most ten', async () => {
    // Arrange
    const skills = Array.from({ length: 11 }, (_, index) => ({
      id: `skill-${index}`,
      description: `Does ${index}`,
      userInvocable: false,
      text: '',
      builtIn: false,
    }));
    const { user, client } = renderWithOffice(<Open request={newTask} />, {
      snapshot: { ...snapshot, skills },
    });
    await screen.findByRole('dialog', { name: 'New task' });
    await user.type(screen.getByLabelText('What should be done?'), 'Review it');

    // Act
    await user.click(screen.getByText('More options'));
    for (let click = 0; click < 3; click += 1)
      await user.click(screen.getByRole('checkbox', { name: 'Skills only' }));
    const before = screen.getByRole('button', { name: 'Give task' }).hasAttribute('disabled');
    for (const skill of skills.slice(0, 10))
      await user.click(screen.getByRole('checkbox', { name: skill.id }));
    const eleventh = screen.getByRole('checkbox', { name: 'skill-10' }).hasAttribute('disabled');
    await user.click(screen.getByRole('checkbox', { name: 'skill-9' }));
    await user.click(screen.getByRole('button', { name: 'Give task' }));

    // Assert
    expect({ before, eleventh, target: client.commands.at(-1)?.input }).toEqual({
      before: true,
      eleventh: true,
      target: expect.objectContaining({
        target: { kind: 'skills', skillIds: skills.slice(0, 9).map((skill) => skill.id) },
      }),
    });
  });

  it('offers no skills-only choice without skills, and no one-task types to pick from', async () => {
    // Act
    renderWithOffice(<Open request={newTask} />, {
      snapshot: {
        ...snapshot,
        agentTypes: [
          ...snapshot.agentTypes,
          anAgentType({ id: 'task-1', title: 'One-off', temporary: true }),
        ],
      },
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Assert
    expect({
      skills: screen.queryByText('More options'),
      oneOff: screen.queryByText('One-off'),
    }).toEqual({ skills: null, oneOff: null });
  });

  it('explains what letting the office decide does, without a staffing check', async () => {
    // Act
    const { client } = renderWithOffice(<Open request={newTask} />, { snapshot });

    // Assert
    expect(
      await screen.findByText(/The office reads the task and picks the kind of agent/),
    ).toBeInTheDocument();
    expect(client.commands).toEqual([]);
  });

  it('makes the chosen run mode the office default', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New task' });
    const offeredAtFirst = screen.queryByRole('button', { name: /the default/ });

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Plan first');
    await user.click(screen.getByRole('button', { name: 'Make Plan first the default' }));

    // Assert
    expect({
      offeredAtFirst,
      commands: client.commands.filter((c) => c.name === 'settings.update'),
    }).toEqual({
      offeredAtFirst: null,
      commands: [{ name: 'settings.update', input: { defaultRunMode: 'plan' } }],
    });
  });

  it('shows who a type would hire, and hires that person with the task', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    client.checkResult = Ok(hireCheck);
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.type(screen.getByLabelText('What should be done?'), 'Review it');
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));
    await user.click(screen.getByRole('radio', { name: /Reviewer/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Autopilot');
    await screen.findByText('The only Reviewer is working, so the office hires another.');
    await user.click(screen.getByRole('button', { name: 'Hire Zeno and give task' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'tasks.check',
        input: {
          floorId: 'floor-1',
          target: { kind: 'agentType', agentTypeId: 'software-engineer' },
        },
      },
      {
        name: 'tasks.check',
        input: { floorId: 'floor-1', target: { kind: 'agentType', agentTypeId: 'reviewer' } },
      },
      {
        name: 'tasks.create',
        input: {
          floorId: 'floor-1',
          prompt: 'Review it',
          runMode: 'yolo',
          finishOnItsOwn: true,
          target: { kind: 'agentType', agentTypeId: 'reviewer' },
          hireName: 'Zeno',
          startId: expect.any(String),
        },
      },
    ]);
  });

  describe('playbooks', () => {
    const playbook = (id: string, floors: PlaybookView['floors']): PlaybookView => ({
      id,
      title: id === 'review' ? 'Review' : 'Ship',
      description: '',
      floors,
      sendBack: 1,
      steps: [
        { title: 'Look', who: { kind: 'agentType', agentTypeId: 'reviewer' }, instructions: '' },
        { title: 'Approve', who: { kind: 'you' }, instructions: '' },
      ],
      text: '',
      builtIn: true,
      record: { runs: 0, done: 0, untouched: 0 },
    });
    const withPlaybooks = {
      ...snapshot,
      playbooks: [playbook('review', 'any'), playbook('ship', 'git')],
    };

    it('offers the playbooks for the floor, and gives the task to one, showing its steps instead of who', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<Open request={newTask} />, {
        snapshot: withPlaybooks,
      });
      client.checkResult = Ok(hireCheck);
      await screen.findByRole('dialog', { name: 'New task' });
      await user.type(screen.getByLabelText('What should be done?'), 'Review it');
      await user.click(screen.getByRole('radio', { name: 'An agent type' }));
      await screen.findByText(/so the office hires another/);
      const picker = screen.getByRole('combobox', { name: 'Playbook' });
      const options = within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent);

      // Act
      await user.selectOptions(picker, 'review');
      const steps = within(screen.getByRole('list', { name: 'Steps of Review' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent);
      const sendTo = screen.queryByText('Send to');
      await user.click(screen.getByRole('button', { name: 'Give task' }));

      // Assert
      expect({ options, steps, sendTo, sent: client.commands.at(-1) }).toEqual({
        options: ['None', 'Let the office choose', 'Review'],
        steps: ['1. Look Reviewer', '2. Approve You'],
        sendTo: null,
        sent: {
          name: 'tasks.create',
          input: {
            floorId: 'floor-1',
            prompt: 'Review it',
            runMode: 'manual',
            finishOnItsOwn: true,
            target: { kind: 'auto' },
            playbookId: 'review',
            startId: expect.any(String),
          },
        },
      });
    });

    it('lets the office choose the playbook by default, sending the task as chosen when none fits', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<Open request={newTask} />, {
        snapshot: withPlaybooks,
      });
      await screen.findByRole('dialog', { name: 'New task' });
      await user.type(screen.getByLabelText('What should be done?'), 'Review it');

      // Act
      const picked = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Playbook' }).value;
      const hint = screen.getByText(/The office picks the playbook that fits/).textContent;
      await user.click(screen.getByRole('button', { name: 'Give task' }));

      // Assert
      expect({ picked, hint, sent: client.commands.at(-1)?.input }).toEqual({
        picked: 'auto',
        hint: 'The office picks the playbook that fits the task, if one does; otherwise it goes as below.',
        sent: expect.objectContaining({ target: { kind: 'auto' }, playbookId: 'auto' }),
      });
    });

    it('sends the task without a playbook when the user picks none', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<Open request={newTask} />, {
        snapshot: withPlaybooks,
      });
      await screen.findByRole('dialog', { name: 'New task' });
      await user.type(screen.getByLabelText('What should be done?'), 'Review it');

      // Act
      await user.selectOptions(screen.getByRole('combobox', { name: 'Playbook' }), '');
      await user.click(screen.getByRole('button', { name: 'Give task' }));

      // Assert
      expect(client.commands.at(-1)?.input).not.toHaveProperty('playbookId');
    });
  });

  it('gives a person a task, in their agent type run mode, saying they are free', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.checkResult = Ok(assignCheck);
    const { user } = renderWithOffice(
      <Open request={{ kind: 'newTask', floorId: 'floor-1', staffId: 'staff-2' }} />,
      {
        snapshot,
        client,
      },
    );
    await screen.findByRole('dialog', { name: 'Give Grace a task' });

    // Act
    await user.type(screen.getByLabelText('What should be done?'), 'Review it');
    await screen.findByText('Grace is free and takes this task.');
    await user.click(screen.getByRole('button', { name: 'Give to Grace' }));

    // Assert
    expect(client.commands.at(-1)).toEqual({
      name: 'tasks.create',
      input: {
        floorId: 'floor-1',
        prompt: 'Review it',
        runMode: 'plan',
        finishOnItsOwn: true,
        target: { kind: 'person', staffId: 'staff-2' },
        startId: expect.any(String),
      },
    });
  });

  it('opens with a brief carried over, and tells what a task of the chosen type usually takes', async () => {
    // Arrange
    const closed = (id: string, tokens: number) =>
      aTask({ id, status: 'closed', agentTypeId: 'reviewer', tokens });
    const usualSnapshot = {
      ...snapshot,
      tasks: [closed('a', 300_000), closed('b', 500_000), closed('c', 700_000)],
    };

    // Act
    renderWithOffice(
      <Open
        request={{
          kind: 'newTask',
          floorId: 'floor-1',
          staffId: 'staff-2',
          prompt: 'You: Why?\n\nGrace: Because.',
        }}
      />,
      { snapshot: usualSnapshot },
    );

    // Assert
    expect({
      prompt: await screen.findByLabelText('What should be done?'),
      usual: screen.getByText('Reviewer tasks usually take 300K–700K tokens.'),
    }).toEqual({
      prompt: expect.objectContaining({ value: 'You: Why?\n\nGrace: Because.' }),
      usual: expect.anything(),
    });
  });

  it('races attempts on a git floor, saying what a race usually takes, and keeps the choice when clicked again', async () => {
    // Arrange
    const closed = (id: string, tokens: number) => aTask({ id, status: 'closed', tokens });
    const gitSnapshot = {
      ...snapshot,
      floors: [aFloor({ git: { baseBranch: 'main' } })],
      tasks: [closed('a', 100_000), closed('b', 200_000), closed('c', 300_000)],
    };
    const { user, client } = renderWithOffice(<Open request={newTask} />, {
      snapshot: gitSnapshot,
    });
    await screen.findByRole('dialog', { name: 'New task' });
    const attempts = () => screen.getByRole('radiogroup', { name: 'Attempts' });

    // Act
    const hint = screen.getByText(/A race starts the same work more than once/).textContent;
    await user.click(within(attempts()).getByRole('radio', { name: 'Race 3' }));
    const cost = screen.getByText(/A race of 3 usually takes/).textContent;
    await user.click(within(attempts()).getByRole('radio', { name: 'Race 3' }));
    await user.type(screen.getByLabelText('What should be done?'), 'Fix the build');
    await user.click(screen.getByRole('button', { name: 'Give task' }));

    // Assert
    expect({ hint, cost, attempts: client.commands[0]?.input }).toEqual({
      hint: expect.stringContaining('each attempt in its own worktree, or its own copy'),
      cost: 'A race of 3 usually takes 300K to 900K tokens: 3 times one attempt.',
      attempts: expect.objectContaining({ attempts: 3 }),
    });
  });

  it('says a race takes some times one attempt before any finished, on a floor with or without git', async () => {
    // Arrange
    const gitSnapshot = { ...snapshot, floors: [aFloor({ git: { baseBranch: 'main' } })] };
    const { user, unmount } = renderWithOffice(<Open request={newTask} />, {
      snapshot: gitSnapshot,
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'Race 2' }));
    const unknown = screen.getByText(/A race of 2 takes about/).textContent;
    await user.click(screen.getByRole('radio', { name: 'One' }));
    await user.type(screen.getByLabelText('What should be done?'), 'Fix it');
    unmount();
    renderWithOffice(<Open request={newTask} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New task' });

    // Assert
    expect({ unknown, folder: screen.queryByRole('radiogroup', { name: 'Attempts' }) }).toEqual({
      unknown: 'A race of 2 takes about 2 times the tokens of one attempt.',
      folder: expect.anything(),
    });
  });

  it('follows the run mode of the person picked', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={newTask} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New task' });
    await user.click(screen.getByRole('radio', { name: 'A specific person' }));

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Person' }), 'staff-2');

    // Assert
    expect(
      screen.getByText('Shows its plan and waits for your OK, then works carefully.'),
    ).toBeInTheDocument();
  });

  it('keeps the choice when the chosen option is clicked again', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={newTask} />, { snapshot });
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'Let the office decide' }));

    // Assert
    expect(screen.getByRole('radio', { name: 'Let the office decide' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('says so when nobody works on the floor yet', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={newTask} />, {
      snapshot: aSnapshot({ staff: [] }),
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'A specific person' }));
    await user.type(screen.getByLabelText('What should be done?'), 'Anything');

    // Assert
    expect(screen.getByText('Nobody works on this floor yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Give task' })).toBeDisabled();
  });

  it('cannot pick a type when the office has none', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={newTask} />, {
      snapshot: aSnapshot({ agentTypes: [] }),
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));
    await user.type(screen.getByLabelText('What should be done?'), 'Anything');

    // Assert
    expect(screen.getByRole('button', { name: 'Give task' })).toBeDisabled();
  });

  it('cannot start a task the staffing check refuses, and says why', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    client.checkResult = Fail(
      new OfficeFailure({ name: 'NoAssigneeFailure', typeTitle: 'Software Engineer' }),
    );
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.type(screen.getByLabelText('What should be done?'), 'Anything');
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nobody on this floor is a Software Engineer, and hiring when everyone is busy is off.',
    );
    expect(screen.getByRole('button', { name: 'Give task' })).toBeDisabled();
  });

  it('shows that it is checking, and keeps the last answer while it checks again', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    client.checkResult = Ok(assignCheck);
    await screen.findByRole('dialog', { name: 'New task' });
    client.hold('checks');
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));
    const checking = screen.getByText('Checking who is free…');
    client.release('checks');
    await screen.findByText('Grace is free and takes this task.');
    client.hold('checks');

    // Act
    await user.click(screen.getByRole('radio', { name: /Reviewer/ }));

    // Assert
    expect({
      checking: checking.textContent,
      still: screen.getByText('Grace is free and takes this task.'),
    }).toEqual({
      checking: 'Checking who is free…',
      still: expect.anything(),
    });
    await act(async () => client.release('checks'));
  });

  it('ignores a staffing answer that comes after the dialog closed', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, { snapshot });
    client.checkResult = Ok(assignCheck);
    await screen.findByRole('dialog', { name: 'New task' });
    client.hold('checks');
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    client.release('checks');

    // Assert
    expect(screen.queryByText('Grace is free and takes this task.')).not.toBeInTheDocument();
  });

  it('starts on the preset the type earned on the floor', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={newTask} />, {
      snapshot: { ...snapshot, floors: [aFloor({ typeDials: { reviewer: 'autopilot' } })] },
    });
    client.checkResult = Ok(assignCheck);
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'An agent type' }));
    await user.click(screen.getByRole('radio', { name: /Reviewer/ }));

    // Assert
    expect(screen.getByRole('combobox', { name: 'Run mode' })).toHaveValue('yolo');
  });

  it('falls back to the office run mode when the agent type is gone', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.checkResult = Ok({
      ...assignCheck,
      decision: { ...assignCheck.decision, staffName: 'Ada' },
    });
    const { user } = renderWithOffice(<Open request={newTask} />, {
      client,
      snapshot: aSnapshot({
        staff: [aPerson({ agentTypeId: 'gone' })],
        settings: {
          maxWorking: 3,
          autoHire: true,
          defaultRunMode: 'streamlined',
          officeHarnessId: 'claude-code',
          teamwork: 'share',
          finishOnItsOwn: true,
          compaction: DEFAULT_COMPACTION,
        },
      }),
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'A specific person' }));

    // Assert
    expect(await screen.findByText('Ada is free and takes this task.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Run mode' })).toHaveValue('streamlined');
  });

  it('cannot start without a prompt', async () => {
    // Act
    renderWithOffice(<Open request={newTask} />, { snapshot });

    // Assert
    expect(await screen.findByRole('button', { name: 'Give task' })).toBeDisabled();
  });
});

describe('NewTaskDialog checks', () => {
  it('says the work will wait while the floor has no checks, and not once it has one or the switch is off', async () => {
    // Arrange
    const { user, unmount } = renderWithOffice(
      <Open request={{ kind: 'newTask', floorId: 'floor-1' }} />,
    );
    await screen.findByRole('dialog', { name: 'New task' });
    const noChecks = screen.getByRole('link', { name: 'Add checks' }).getAttribute('href');

    // Act
    await user.click(screen.getByRole('switch', { name: 'Finish on its own' }));
    const switchedOff = screen.queryByText('This floor has no checks yet.');
    unmount();
    renderWithOffice(<Open request={{ kind: 'newTask', floorId: 'floor-1' }} />, {
      snapshot: aSnapshot({ rules: [aRule()] }),
    });
    await screen.findByRole('dialog', { name: 'New task' });
    const withCheck = screen.queryByText('This floor has no checks yet.');

    // Assert
    expect({ noChecks, switchedOff, withCheck }).toEqual({
      noChecks: '/floors/floor-1/rules?section=check',
      switchedOff: null,
      withCheck: null,
    });
  });

  it('still says the floor has no checks when its only checks wait for the user’s OK or are for another agent type', async () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'newTask', floorId: 'floor-1' }} />, {
      snapshot: aSnapshot({
        rules: [
          aRule({ id: 'suggested', suggested: true }),
          aRule({ id: 'other', agentTypeId: 'elsewhere' }),
        ],
      }),
    });
    await screen.findByRole('dialog', { name: 'New task' });

    // Assert
    expect(screen.getByText('This floor has no checks yet.')).toBeInTheDocument();
  });
});

describe('SettingsDialog', () => {
  it.each([
    ['says', { sentenceRules: true as const }, 'It also checks your rules in your own words.'],
    ['does not say', {}, undefined],
  ])(
    'under who the office asks through, %s that it checks rules in your own words',
    async (_, inForce, said) => {
      // Arrange
      const snapshot = aSnapshot(inForce);

      // Act
      renderWithOffice(<Open request={{ kind: 'settings' }} />, { snapshot });
      await screen.findByRole('dialog', { name: 'Office settings' });

      // Assert
      expect(screen.queryByText(/rules in your own words/)?.textContent).toBe(
        said &&
          `The harness the office uses to pick the agent type for a task, name it and seat new hires. It only answers; it never changes anything. ${said}`,
      );
    },
  );

  it('starts a task that waits for the user when they switch off finishing on its own, or the office does', async () => {
    // Arrange
    const snapshot = aSnapshot({ settings: { ...aSnapshot().settings, finishOnItsOwn: false } });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'newTask', floorId: 'floor-1' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    const off = screen
      .getByRole('switch', { name: 'Finish on its own' })
      .getAttribute('aria-checked');
    await user.type(screen.getByLabelText('What should be done?'), 'Write the notes');
    await user.click(screen.getByRole('button', { name: 'Give task' }));

    // Assert
    expect({ off, sent: client.commands.at(-1)?.input }).toEqual({
      off: 'false',
      sent: expect.objectContaining({ finishOnItsOwn: false }),
    });
  });

  it('saves how people run, share work, whether tasks finish on their own, and who the office asks through', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'settings' }} />, {
      snapshot: aSnapshot({
        harnesses: [aHarness(), aHarness({ id: 'gemini', name: 'Gemini CLI' })],
      }),
    });
    await screen.findByRole('dialog', { name: 'Office settings' });

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Plan first');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'The office asks through' }),
      'Gemini CLI',
    );
    await user.click(screen.getByRole('radio', { name: /^Work alone/ }));
    await user.click(screen.getByRole('switch', { name: 'Finish on its own' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [
        {
          name: 'settings.update',
          input: {
            defaultRunMode: 'plan',
            officeHarnessId: 'gemini',
            teamwork: 'alone',
            finishOnItsOwn: false,
            compaction: DEFAULT_COMPACTION,
          },
        },
      ],
      dialog: null,
    });
  });

  it('shows the compaction limits in thousands of tokens and saves the ones the user chose', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'settings' }} />);
    await screen.findByRole('dialog', { name: 'Office settings' });
    const between = screen.getByRole('spinbutton', { name: 'Between turns, at (thousand tokens)' });
    const midTurn = screen.getByRole('spinbutton', { name: 'Mid-turn, at (thousand tokens)' });
    const shown = [(between as HTMLInputElement).value, (midTurn as HTMLInputElement).value];

    // Act
    await user.clear(between);
    await user.type(between, '120');
    await user.click(screen.getByRole('switch', { name: 'Compact mid-turn' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, sent: client.commands.at(-1)?.input }).toEqual({
      shown: ['150', '200'],
      sent: expect.objectContaining({
        compaction: {
          betweenTurns: { enabled: true, tokens: 120_000 },
          midTurn: { enabled: false, tokens: 200_000 },
        },
      }),
    });
  });

  it('keeps the saved size of a limit the user switched off after clearing or mistyping it', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'settings' }} />);
    await screen.findByRole('dialog', { name: 'Office settings' });

    // Act
    await user.clear(screen.getByRole('spinbutton', { name: 'Mid-turn, at (thousand tokens)' }));
    await user.click(screen.getByRole('switch', { name: 'Compact mid-turn' }));
    await user.clear(
      screen.getByRole('spinbutton', { name: 'Between turns, at (thousand tokens)' }),
    );
    await user.type(
      screen.getByRole('spinbutton', { name: 'Between turns, at (thousand tokens)' }),
      '5',
    );
    await user.click(screen.getByRole('switch', { name: 'Compact between turns' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands.at(-1)?.input).toEqual(
      expect.objectContaining({
        compaction: {
          betweenTurns: { enabled: false, tokens: 150_000 },
          midTurn: { enabled: false, tokens: 200_000 },
        },
      }),
    );
  });

  it('turns compaction between turns off', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={{ kind: 'settings' }} />);
    await screen.findByRole('dialog', { name: 'Office settings' });

    // Act
    await user.click(screen.getByRole('switch', { name: 'Compact between turns' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands.at(-1)?.input).toEqual(
      expect.objectContaining({
        compaction: { ...DEFAULT_COMPACTION, betweenTurns: { enabled: false, tokens: 150_000 } },
      }),
    );
  });

  it('shows the office’s teamwork choice and explains what it costs', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={{ kind: 'settings' }} />, {
      snapshot: aSnapshot({ settings: { ...aSnapshot().settings, teamwork: 'lean' } }),
    });
    await screen.findByRole('dialog', { name: 'Office settings' });

    // Act
    await user.click(screen.getByRole('button', { name: 'About Teamwork' }));

    // Assert
    const group = screen.getByRole('group', { name: /^Teamwork/ });
    expect({
      choices: within(group)
        .getAllByRole('radio')
        .map((radio) => [
          radio.getAttribute('value'),
          radio instanceof HTMLInputElement && radio.checked,
        ]),
      about: await screen.findByText(/the agent’s prompt cache has usually expired/),
    }).toEqual({
      choices: [
        ['share', false],
        ['lean', true],
        ['alone', false],
      ],
      about: expect.anything(),
    });
  });

  it('keeps the dialog open when the settings are refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['settings.update'] = Fail(
      new OfficeFailure({ name: 'InvalidSettingsFailure' }),
    );
    const { user } = renderWithOffice(<Open request={{ kind: 'settings' }} />, { client });
    await screen.findByRole('dialog', { name: 'Office settings' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Office settings' })).toBeInTheDocument();
  });
});
