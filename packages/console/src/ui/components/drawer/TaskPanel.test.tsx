import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  anAgentEntry,
  anAgentType,
  aPerson,
  aSnapshot,
  aSpecChange,
  aTask,
  NOW,
} from '../../../../test/fixtures';
import { stubMicrophone } from '../../../../test/microphone';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { PlanList } from './PlanList';
import { RunModeSelect } from './RunModeSelect';
import { TaskPanel } from './TaskPanel';

function renderPanel(task: TaskView, client = new FakeOfficeClient()) {
  return renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
    client,
    snapshot: aSnapshot({ tasks: [task] }),
  });
}

/** The panel with its Conversation tab open, where the messages and the box to answer are. */
async function renderConversation(task: TaskView, client = new FakeOfficeClient()) {
  const rendered = renderPanel(task, client);
  await rendered.user.click(screen.getByRole('radio', { name: 'Conversation' }));
  return rendered;
}

describe('TaskPanel', () => {
  describe('controls', () => {
    it.each([
      ['starting', ['Stop']],
      ['working', ['Stop']],
      ['waiting', ['Stop']],
      ['queued', ['Make next', 'Close task']],
      ['idle', ['Close task']],
      ['stopped', ['Restart', 'Close task']],
      ['failed', ['Restart', 'Close task']],
      ['closed', []],
    ] as const)('offers what a %s task can do', (status, actions) => {
      // Act
      renderPanel(aTask({ status }));

      // Assert
      const offered = ['Stop', 'Restart', 'Make next', 'Close task'].filter((name) =>
        screen.queryByRole('button', { name }),
      );
      expect(offered).toEqual(actions);
    });

    it.each([
      ['working', []],
      ['idle', []],
      ['failed', ['Restart']],
    ] as const)(
      'offers the floor director’s %s desk no stop or close, only a restart',
      (status, actions) => {
        // Act
        renderPanel(aTask({ status, desk: true }));

        // Assert
        const offered = ['Stop', 'Restart', 'Make next', 'Close task'].filter((name) =>
          screen.queryByRole('button', { name }),
        );
        expect(offered).toEqual(actions);
      },
    );

    it.each([
      ['working', 'Stop', 'tasks.stop'],
      ['failed', 'Restart', 'tasks.restart'],
      ['queued', 'Make next', 'tasks.prioritise'],
      ['idle', 'Close task', 'tasks.close'],
    ] as const)('sends the %s task the %s command', async (status, button, command) => {
      // Arrange
      const { user, client } = renderPanel(aTask({ status }));

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(client.commands).toEqual([{ name: command, input: { taskId: 'task-1' } }]);
    });

    it('sends one close for a double-click, with the button off until the office answers', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.heldCommands.add('tasks.close');
      const { user } = renderPanel(aTask({ status: 'idle' }), client);
      const button = screen.getByRole('button', { name: 'Close task' });

      // Act
      await user.dblClick(button);

      // Assert
      expect({ sent: client.commands, disabled: button.hasAttribute('disabled') }).toEqual({
        sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
        disabled: true,
      });
    });

    it('asks before closing a task that works in its own copy', async () => {
      // Arrange
      const copy = { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' };
      const { user, client } = renderPanel(aTask({ status: 'idle', copy }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Close task' }));

      // Assert
      await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
      expect(client.commands).toEqual([]);
    });

    it('asks before closing a task whose person was hired for it alone, then closes it', async () => {
      // Arrange
      const task = aTask({ status: 'idle' });
      const { user, client } = renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
        snapshot: aSnapshot({ tasks: [task], agentTypes: [anAgentType({ temporary: true })] }),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Close task' }));
      const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
      const asked = { sent: client.commands.length, said: dialog.textContent };
      await user.click(screen.getByRole('button', { name: 'Close the task' }));

      // Assert
      expect({ asked, sent: client.commands }).toEqual({
        asked: {
          sent: 0,
          said: expect.stringContaining('Ada was hired for this task alone and leaves with it'),
        },
        sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
      });
    });

    it.each([
      [
        'its own worktree, with its branch',
        aTask({
          worktree: {
            repository: '/work/api',
            path: '/work/api.worktrees/ada-1',
            branch: 'office/ada-1',
          },
        }),
        aFloor({ git: {} }),
        'Worktree office/ada-1',
      ],
      ['the floor folder, on a folder that is not git', aTask(), aFloor(), 'No worktree'],
      [
        'its own copy, on a folder that is not git',
        aTask({
          copy: { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' },
        }),
        aFloor(),
        'Own copy',
      ],
      ['nothing yet, on a git floor before it starts', aTask(), aFloor({ git: {} }), null],
    ])('says where the task works: %s', (_case, task, floor, expected) => {
      // Act
      renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
        snapshot: aSnapshot({ tasks: [task], floors: [floor] }),
      });

      // Assert
      expect(screen.queryByText(/worktree|own copy/i)?.textContent ?? null).toBe(expected);
    });

    it('drops the shared-folder mark once the floor becomes a git floor', () => {
      // Arrange
      const task = aTask();
      const snapshot = aSnapshot({ tasks: [task], floors: [aFloor()] });
      const { client } = renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
        snapshot,
      });

      // Act
      act(() =>
        client.emit({ type: 'snapshot', snapshot: { ...snapshot, floors: [aFloor({ git: {} })] } }),
      );

      // Assert
      expect(screen.queryByText('No worktree')).not.toBeInTheDocument();
    });

    it('changes the run mode', async () => {
      // Arrange
      const { user, client } = renderPanel(aTask());

      // Act
      await user.selectOptions(screen.getByRole('combobox', { name: 'Run mode' }), 'Autopilot');

      // Assert
      expect(client.commands).toEqual([
        { name: 'tasks.setRunMode', input: { taskId: 'task-1', runMode: 'yolo' } },
      ]);
    });

    it('leaves the model picker out when the agent offers no models', () => {
      // Act
      renderPanel(aTask({ controls: { modes: [], models: [] } }));

      // Assert
      expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
    });

    it('switches the model the agent uses', async () => {
      // Arrange
      const models = [
        { id: 'opus', name: 'Opus' },
        { id: 'sonnet', name: 'Sonnet' },
      ];
      const { user, client } = renderPanel(
        aTask({ controls: { modes: [], models, currentModelId: 'opus' } }),
      );
      const before = screen.getByRole('combobox', { name: 'Model' });
      const shown = before instanceof HTMLSelectElement ? before.value : undefined;

      // Act
      await user.selectOptions(before, 'Sonnet');

      // Assert
      expect({ shown, commands: client.commands }).toEqual({
        shown: 'opus',
        commands: [{ name: 'tasks.setModel', input: { taskId: 'task-1', modelId: 'sonnet' } }],
      });
    });

    it('shows the first model when the agent has not said which it uses', () => {
      // Act
      renderPanel(aTask({ controls: { modes: [], models: [{ id: 'opus', name: 'Opus' }] } }));

      // Assert
      expect(screen.getByRole('combobox', { name: 'Model' })).toHaveDisplayValue('Opus');
    });

    it('switches the effort the agent uses, and leaves the picker out when its model offers none', async () => {
      // Arrange
      const efforts = [
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
      ];
      const { user, client, unmount } = renderPanel(
        aTask({ controls: { modes: [], models: [], efforts, currentEffortId: 'low' } }),
      );

      // Act
      await user.selectOptions(screen.getByRole('combobox', { name: 'Effort' }), 'High');
      unmount();
      renderPanel(aTask({ controls: { modes: [], models: [], efforts: [] } }));

      // Assert
      expect({
        commands: client.commands,
        picker: screen.queryByRole('combobox', { name: 'Effort' }),
      }).toEqual({
        commands: [{ name: 'tasks.setEffort', input: { taskId: 'task-1', effortId: 'high' } }],
        picker: null,
      });
    });

    it('shows the first effort when the agent has not said which it uses', () => {
      // Act
      renderPanel(
        aTask({ controls: { modes: [], models: [], efforts: [{ id: 'low', name: 'Low' }] } }),
      );

      // Assert
      expect(screen.getByRole('combobox', { name: 'Effort' })).toHaveDisplayValue('Low');
    });

    it('shows the context used and the queued messages', () => {
      // Act
      renderPanel(
        aTask({
          usage: { used: 1200, size: 200000 },
          queuedMessages: ['and the tests', 'and the docs'],
        }),
      );

      // Assert
      expect([
        screen.getByText('1,200 of 200,000 tokens'),
        screen.getByText('2 queued messages'),
      ]).toHaveLength(2);
    });
  });

  describe('queued messages', () => {
    it('lists them above the box to write in', async () => {
      // Act
      await renderConversation(aTask({ status: 'working', queuedMessages: ['and the docs'] }));

      // Assert
      const list = screen.getByRole('list', { name: 'Queued messages' });
      const box = screen.getByRole('textbox');
      expect(list.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('intended change', () => {
    /** The summary of the task's intended change, under its plan, and whether it opens by itself. */
    const changeShown = () => {
      const summary = screen.queryByText(/^Intended spec change/);
      const details = summary?.closest('details');
      return details ? { summary: summary?.textContent, open: details.open } : null;
    };

    function renderWithChange(task: TaskView, specChanges = [aSpecChange()]) {
      return renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
        snapshot: aSnapshot({ tasks: [task], specChanges }),
      });
    }

    describe('happy path', () => {
      it('shows a top-level task’s change collapsed under the plan, with the tally in its summary', () => {
        // Act
        renderWithChange(
          aTask({ plan: [{ content: 'Write the tests', status: 'pending', priority: 'medium' }] }),
        );

        // Assert
        const details = screen.getByText(/^Intended spec change/).closest('details');
        expect({
          shown: changeShown(),
          afterPlan: screen.getByText(/^Plan ·/).closest('details')?.nextElementSibling === details,
          requirement: within(details!).getByRole('listitem', {
            name: 'A paid order is confirmed',
          }).tagName,
        }).toEqual({
          shown: { summary: 'Intended spec change · 0 of 2 scenarios verified', open: false },
          afterPlan: true,
          requirement: 'LI',
        });
      });

      it('says in its summary when the change was replaced after its plan was approved, and leaves the tally out with no scenarios', () => {
        // Act
        renderWithChange(aTask(), [
          aSpecChange({
            changedAfterApproval: true,
            deltas: [
              {
                id: 'delta-1',
                kind: 'add',
                capability: 'Checkout',
                title: 'A paid order is confirmed',
                statement: 'The shopper gets a confirmation.',
                scenarios: [],
              },
            ],
          }),
        ]);

        // Assert
        const badges = screen.getAllByText('Changed after approval');
        expect({
          shown: changeShown(),
          badges: badges.map((badge) => badge.dataset.slot),
          inSummary: badges[0]?.closest('summary') !== null,
        }).toEqual({
          shown: { summary: 'Intended spec changeChanged after approval', open: false },
          badges: ['badge'],
          inSummary: true,
        });
      });
    });

    describe('error handling', () => {
      it.each([
        ['a task without a change', aTask(), [aSpecChange({ taskId: 'task-9' })]],
        ['a task whose change is empty', aTask(), [aSpecChange({ deltas: [] })]],
        [
          'a sub-task of a task with a change',
          aTask({ id: 'task-2', parentTaskId: 'task-1' }),
          [aSpecChange()],
        ],
      ])('shows nothing for %s', (_, task, specChanges) => {
        // Act
        renderWithChange(task, specChanges);

        // Assert
        expect(changeShown()).toBeNull();
      });
    });
  });

  describe('starting tab', () => {
    const tabs = () =>
      screen
        .getAllByRole('radio')
        .map((tab) => [tab.textContent, tab.getAttribute('aria-checked')]);

    it('opens on the flow, its first tab, with the conversation a tab away', () => {
      // Act
      renderPanel(aTask({ status: 'working' }));

      // Assert
      expect({ tabs: tabs(), box: screen.queryByRole('textbox') }).toEqual({
        tabs: [
          ['Flow', 'true'],
          ['Conversation', 'false'],
          ['Turns', 'false'],
          ['Files', 'false'],
        ],
        box: null,
      });
    });

    it('opens on the conversation when the agent waits on the user’s permission', () => {
      // Act
      renderPanel(
        aTask({
          status: 'waiting',
          pendingPermission: {
            id: 'perm-1',
            title: 'Run the tests',
            options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
            requestedAt: NOW,
          },
        }),
      );

      // Assert
      expect({
        conversation: screen
          .getByRole('radio', { name: 'Conversation' })
          .getAttribute('aria-checked'),
        asks: screen.getByRole('region', { name: 'Ada asks' }),
      }).toEqual({ conversation: 'true', asks: expect.anything() });
    });

    it.each([
      ['idle', 'true', 'false'],
      ['working', 'false', 'true'],
    ] as const)(
      'with questions waiting on a %s task, opens the conversation: %s',
      (status, conversation, flow) => {
        // Act
        renderPanel(aTask({ status, needsReply: [{ text: 'Ship it?', options: [] }] }));

        // Assert
        expect([
          screen.getByRole('radio', { name: 'Conversation' }).getAttribute('aria-checked'),
          screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked'),
        ]).toEqual([conversation, flow]);
      },
    );

    it('opens on the conversation when the task failed, where it says why', () => {
      // Act
      renderPanel(
        aTask({ status: 'failed', failure: { reason: 'authentication', message: 'no key' } }),
      );

      // Assert
      expect({
        conversation: screen
          .getByRole('radio', { name: 'Conversation' })
          .getAttribute('aria-checked'),
        alert: screen.getByRole('alert').textContent,
      }).toEqual({
        conversation: 'true',
        alert: expect.stringContaining('The agent needs you to sign in.'),
      });
    });

    it('shows the box to answer once the conversation is opened', async () => {
      // Arrange
      const { user } = renderPanel(aTask({ status: 'idle' }));

      // Act
      await user.click(screen.getByRole('radio', { name: 'Conversation' }));

      // Assert
      expect(screen.getByRole('textbox', { name: 'Message Ada…' })).toBeInTheDocument();
    });
  });

  describe('waits on the user away from the conversation', () => {
    const permission = {
      id: 'perm-1',
      title: 'Run the tests',
      options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' as const }],
      requestedAt: NOW,
    };

    it.each([
      ['a permission', aTask({ status: 'waiting', pendingPermission: permission }), 'Turns'],
      [
        'questions',
        aTask({ status: 'idle', needsReply: [{ text: 'Ship it?', options: [] }] }),
        'Flow',
      ],
    ])('says so on another tab when the person waits on %s', async (_case, task, tab) => {
      // Arrange
      const { user } = renderPanel(task);

      // Act
      await user.click(screen.getByRole('radio', { name: tab }));

      // Assert
      expect(screen.getByRole('status', { name: 'Ada waits on you' })).toHaveTextContent(
        'Ada waits on you in the conversation.Open the conversation',
      );
    });

    it('opens the conversation from the notice, and the notice goes', async () => {
      // Arrange
      const { user } = renderPanel(aTask({ status: 'waiting', pendingPermission: permission }));
      await user.click(screen.getByRole('radio', { name: 'Flow' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Open the conversation' }));

      // Assert
      expect({
        conversation: screen
          .getByRole('radio', { name: 'Conversation' })
          .getAttribute('aria-checked'),
        notice: screen.queryByRole('status', { name: 'Ada waits on you' }),
      }).toEqual({ conversation: 'true', notice: null });
    });

    it('says nothing on another tab when the person does not wait on the user', () => {
      // Act
      renderPanel(aTask({ status: 'working', needsReply: [{ text: 'Ship it?', options: [] }] }));

      // Assert
      expect(screen.queryByRole('status', { name: 'Ada waits on you' })).not.toBeInTheDocument();
    });
  });

  describe('conversation', () => {
    it('shows the conversation so far', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [anAgentEntry('entry-1', 'Looking at the rounding now.')];

      // Act
      await renderConversation(aTask({ status: 'idle' }), client);

      // Assert
      expect(await screen.findByText('Looking at the rounding now.')).toBeInTheDocument();
      expect(client.transcriptRequests).toEqual(['task-1']);
    });

    it('adds what the agent says while it works', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [anAgentEntry('entry-1', 'First.')];
      await renderConversation(aTask(), client);
      await screen.findByText('First.');

      // Act
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-1',
          entries: [anAgentEntry('entry-2', 'Second.')],
        }),
      );

      // Assert
      expect(await screen.findByText('Second.')).toBeInTheDocument();
    });

    it('keeps the latest message in view', async () => {
      // Arrange
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [anAgentEntry('entry-1', 'Done.')];

      // Act
      await renderConversation(aTask({ status: 'idle' }), client);
      await screen.findByText('Done.');

      // Assert
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'end' });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('says the conversation has not started for a task nobody picked up', async () => {
      // Act
      await renderConversation(aTask({ status: 'queued' }));

      // Assert
      expect(
        await screen.findByText('The conversation starts when Ada picks up the task.'),
      ).toBeInTheDocument();
    });

    it('says the person is working', async () => {
      // Act
      await renderConversation(aTask({ status: 'working' }));

      // Assert
      expect(screen.getByText('Ada is working…')).toBeInTheDocument();
    });

    it('says the office compacts the person’s context while it does', async () => {
      // Act
      await renderConversation(aTask({ status: 'working', compacting: true }));

      // Assert
      expect({
        compacting: screen.getByText('Compacting…'),
        working: screen.queryByText('Ada is working…'),
      }).toEqual({
        compacting: expect.anything(),
        working: null,
      });
    });

    it('waits quietly for an active task to start talking', async () => {
      // Act
      await renderConversation(aTask({ status: 'starting' }));

      // Assert
      expect(
        screen.queryByText('The conversation starts when Ada picks up the task.'),
      ).not.toBeInTheDocument();
    });

    it('shows why the task failed', async () => {
      // Act
      await renderConversation(
        aTask({ status: 'failed', failure: { reason: 'turn', message: 'boom' } }),
      );

      // Assert
      expect(screen.getByRole('alert')).toHaveTextContent(/^This task failed: boom$/);
    });

    it('asks the reader to sign in when the agent could not', async () => {
      // Act
      await renderConversation(
        aTask({ status: 'failed', failure: { reason: 'authentication', message: 'no key' } }),
      );

      // Assert
      expect(screen.getByRole('alert')).toHaveTextContent(
        'This task failed: no keyThe agent needs you to sign in. Open Harnesses to sign in, then restart the task.',
      );
    });

    it("offers to choose another model when the person's model is not available", async () => {
      // Arrange
      const { user } = await renderConversation(
        aTask({
          status: 'failed',
          failure: { reason: 'model', message: 'The model "x" is not available now.' },
        }),
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Choose another model' }));

      // Assert
      expect(await screen.findByRole('dialog', { name: 'Edit Ada' })).toBeInTheDocument();
    });

    it('shows the question the agent waits on, with its details', async () => {
      // Arrange
      const { user, client } = await renderConversation(
        aTask({
          status: 'waiting',
          pendingPermission: {
            id: 'perm-1',
            title: 'Run the tests',
            detail: 'npm test',
            options: [
              { id: 'allow', name: 'Allow', kind: 'allow_once' },
              { id: 'reject', name: 'Reject', kind: 'reject_once' },
            ],
            requestedAt: NOW,
          },
        }),
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Reject' }));

      // Assert
      expect({
        detail: screen.getByRole('region', { name: 'Ada asks' }).querySelector('pre')?.textContent,
        commands: client.commands,
      }).toEqual({
        detail: 'npm test',
        commands: [
          {
            name: 'tasks.answer',
            input: { taskId: 'task-1', cardId: 'perm-1', optionId: 'reject' },
          },
        ],
      });
    });
  });

  describe('questions with options', () => {
    it('shows an agent’s question with a button per choice and sends the one picked', async () => {
      // Arrange
      const { user, client } = await renderConversation(
        aTask({
          status: 'waiting',
          pendingPermission: {
            id: 'question:colour',
            title: 'Which colour?',
            question: true,
            options: [
              { id: 'choice:0', name: 'red', kind: 'allow_once' },
              { id: 'choice:1', name: 'blue', kind: 'allow_once' },
              { id: 'office:decline', name: 'Decline', kind: 'reject_once' },
            ],
            requestedAt: NOW,
          },
        }),
      );
      const card = screen.getByRole('region', { name: 'Ada asks you to choose' });

      // Act
      await user.click(within(card).getByRole('button', { name: 'blue' }));

      // Assert
      expect({
        choices: within(card)
          .getAllByRole('button')
          .map((button) => button.textContent),
        commands: client.commands,
      }).toEqual({
        choices: ['red', 'blue', 'Decline'],
        commands: [
          {
            name: 'tasks.answer',
            input: { taskId: 'task-1', cardId: 'question:colour', optionId: 'choice:1' },
          },
        ],
      });
      expect(within(card).queryByText(/recommends/)).not.toBeInTheDocument();
    });

    it('stars the choice the agent recommends and says so under the buttons, picking none', async () => {
      // Arrange
      const { client } = await renderConversation(
        aTask({
          status: 'waiting',
          pendingPermission: {
            id: 'question:pick',
            title: 'Which one?',
            question: true,
            options: [
              { id: 'choice:0', name: 'A', kind: 'allow_once' },
              { id: 'choice:1', name: 'B', kind: 'allow_once', recommended: true },
              { id: 'choice:2', name: 'C', kind: 'allow_once' },
              { id: 'office:decline', name: 'Decline', kind: 'reject_once' },
            ],
            requestedAt: NOW,
          },
        }),
      );

      // Act
      const card = screen.getByRole('region', { name: 'Ada asks you to choose' });

      // Assert
      const buttons = within(card).getAllByRole('button');
      expect({
        choices: buttons.map((button) => button.textContent),
        notes: buttons.map(
          (button) =>
            document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
        ),
        pressed: buttons.map((button) => button.getAttribute('aria-pressed')),
        commands: client.commands,
      }).toEqual({
        choices: ['A', '★B', 'C', 'Decline'],
        notes: [undefined, '★ Ada recommends this one.', undefined, undefined],
        pressed: [null, null, null, null],
        commands: [],
      });
      expect(within(card).getByRole('button', { name: 'B' })).toBeInTheDocument();
    });
  });

  describe('composer', () => {
    describe('dictation', () => {
      afterEach(() => vi.unstubAllGlobals());

      it('puts the words heard where the cursor is', async () => {
        // Arrange
        stubMicrophone();
        const client = new FakeOfficeClient();
        client.commandResults['speech.transcribe'] = Ok({ text: 'and test it' });
        const { user } = await renderConversation(aTask({ status: 'idle' }), client);

        // Act
        await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
        await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));

        // Assert
        expect(await screen.findByDisplayValue('and test it')).toBe(
          screen.getByRole('textbox', { name: 'Message Ada…' }),
        );
      });
    });
    it('leaves the composer out of a closed task', async () => {
      // Act
      await renderConversation(aTask({ status: 'closed' }));

      // Assert
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });

    it.each([
      ['working', 'Queue a message for Ada…'],
      ['idle', 'Message Ada…'],
    ] as const)('invites a message to a %s task', async (status, label) => {
      // Act
      await renderConversation(aTask({ status }));

      // Assert
      expect(screen.getByRole('textbox', { name: label })).toBeInTheDocument();
    });

    it('sends the message and clears the box', async () => {
      // Arrange
      const { user, client } = await renderConversation(aTask({ status: 'idle' }));
      const box = screen.getByRole('textbox', { name: 'Message Ada…' });

      // Act
      await user.type(box, 'Also fix the tests');
      await user.click(screen.getByRole('button', { name: 'Send' }));

      // Assert
      expect(client.commands).toEqual([
        { name: 'tasks.send', input: { taskId: 'task-1', text: 'Also fix the tests' } },
      ]);
      expect(box).toHaveValue('');
    });

    it('interrupts a working task, and steers it with what is in the box', async () => {
      // Arrange
      const { user, client } = await renderConversation(aTask({ status: 'working' }));
      await user.type(screen.getByRole('textbox'), 'Use the other API');

      // Act
      await user.click(screen.getByRole('button', { name: 'Steer' }));
      await user.click(screen.getByRole('button', { name: 'Interrupt' }));

      // Assert
      expect({ commands: client.commands, box: screen.getByRole('textbox') }).toEqual({
        commands: [
          { name: 'tasks.steer', input: { taskId: 'task-1', text: 'Use the other API' } },
          { name: 'tasks.interrupt', input: { taskId: 'task-1' } },
        ],
        box: expect.objectContaining({ value: '' }),
      });
    });

    it('offers neither interrupt nor steer while the task is not working', async () => {
      // Act
      await renderConversation(aTask({ status: 'idle' }));

      // Assert
      expect(screen.queryByRole('button', { name: /Interrupt|Steer/ })).not.toBeInTheDocument();
    });

    it('sends with Enter and starts a new line with Shift+Enter', async () => {
      // Arrange
      const { user, client } = await renderConversation(aTask({ status: 'idle' }));

      // Act
      await user.type(
        screen.getByRole('textbox'),
        'First line{Shift>}{Enter}{/Shift}second line{Enter}',
      );

      // Assert
      expect(client.commands).toEqual([
        { name: 'tasks.send', input: { taskId: 'task-1', text: 'First line\nsecond line' } },
      ]);
    });

    it('sends nothing when the box is empty', async () => {
      // Arrange
      const { user, client } = await renderConversation(aTask({ status: 'idle' }));

      // Act
      await user.type(screen.getByRole('textbox'), '   {Enter}');

      // Assert
      expect(client.commands).toEqual([]);
    });

    it('sends a message once while it is on its way', async () => {
      // Arrange
      const { user, client } = await renderConversation(aTask({ status: 'idle' }));
      const box = screen.getByRole('textbox');
      await user.type(box, 'Once');

      // Act
      fireEvent.keyDown(box, { key: 'Enter' });
      fireEvent.keyDown(box, { key: 'Enter' });

      // Assert
      expect(client.commands).toEqual([
        { name: 'tasks.send', input: { taskId: 'task-1', text: 'Once' } },
      ]);
      await screen.findByRole('textbox', { name: 'Message Ada…' });
    });

    it('keeps the message when the office refuses it', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['tasks.send'] = Fail(
        new OfficeFailure({ name: 'TaskNotFoundFailure' }),
      );
      const { user } = await renderConversation(aTask({ status: 'idle' }), client);
      const box = screen.getByRole('textbox');

      // Act
      await user.type(box, 'Hello{Enter}');

      // Assert
      expect(box).toHaveValue('Hello');
    });
  });
});

describe('PlanList', () => {
  it('shows nothing without a plan', () => {
    // Act
    const { container } = renderWithOffice(<PlanList items={[]} />);

    // Assert
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the plan and how far along it is', () => {
    // Act
    renderWithOffice(
      <PlanList
        items={[
          { content: 'Read the code', status: 'completed', priority: 'high' },
          { content: 'Fix the rounding', status: 'in_progress', priority: 'high' },
          { content: 'Add a test', status: 'pending', priority: 'medium' },
        ]}
      />,
    );

    // Assert
    expect({
      summary: screen.getByText(/^Plan/).textContent,
      items: screen
        .getAllByRole('listitem')
        .map((item) => [item.textContent, item.getAttribute('data-status')]),
    }).toEqual({
      summary: 'Plan · 1/3',
      items: [
        ['Read the code', 'completed'],
        ['Fix the rounding', 'in_progress'],
        ['Add a test', 'pending'],
      ],
    });
  });
});

describe('RunModeSelect', () => {
  it('ignores a value that is not a run mode', () => {
    // Arrange
    const onChange = vi.fn();
    renderWithOffice(<RunModeSelect value="manual" onChange={onChange} />);

    // Act
    fireEvent.change(screen.getByRole('combobox', { name: 'Run mode' }), {
      target: { value: 'reckless' },
    });

    // Assert
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('teamwork', () => {
    const RUI = aPerson({ id: 'staff-2', name: 'Rui' });
    const LEAD = aTask({ id: 'lead', title: 'Fix VAT', status: 'idle' });
    const SUB = aTask({ id: 'sub-1', title: 'Test it', staffId: 'staff-2', parentTaskId: 'lead' });

    function renderTree(
      task: TaskView,
      tasks: TaskView[],
      props: { asPage?: boolean; onOpenTask?: (t: TaskView) => void } = {},
    ) {
      return renderWithOffice(<TaskPanel task={task} person={aPerson()} {...props} />, {
        snapshot: aSnapshot({ staff: [aPerson(), RUI], tasks }),
      });
    }

    it.each([
      ['a sub-task', SUB, [LEAD, SUB], 'Sub-task of “Fix VAT”, given out by Ada'],
      [
        'a sub-task of a task nobody has',
        SUB,
        [{ ...LEAD, staffId: undefined }, SUB],
        'Sub-task of “Fix VAT”',
      ],
      ['a sub-task of a task that is gone', SUB, [SUB], 'Sub-task of a task that is gone'],
      ['a started task', aTask({ startedFrom: 'lead' }), [LEAD], 'Started from “Fix VAT”'],
      [
        'a task given by the floor director',
        aTask({ givenByDirector: { staffId: 'staff-9', name: 'Marta' } }),
        [],
        'Given by Marta, the floor director, for you',
      ],
      [
        'a task started from one that is gone',
        aTask({ startedFrom: 'lead' }),
        [],
        'Started from a task that is gone',
      ],
    ])('says where %s came from', (_, task, tasks, text) => {
      // Act
      renderTree(task, tasks);

      // Assert
      expect(screen.getByText(text)).toBeInTheDocument();
    });

    it('opens the task a sub-task is part of in the drawer', async () => {
      // Arrange
      const { user } = renderTree(SUB, [LEAD, SUB]);

      // Act
      await user.click(screen.getByRole('button', { name: 'Open the task' }));

      // Assert
      expect(locationSpy.current).toBe('/?person=staff-1&task=lead');
    });

    it('opens the task room as a page, unless it is that page', async () => {
      // Arrange
      const { user } = renderTree(LEAD, [LEAD]);

      // Act
      await user.click(screen.getByRole('button', { name: 'Open the task room as a page' }));
      const url = locationSpy.current;
      renderTree(LEAD, [LEAD], { asPage: true });

      // Assert
      expect({
        url,
        buttons: screen.getAllByRole('button', { name: 'Open the task room as a page' }),
      }).toEqual({
        url: '/floors/floor-1/tasks/lead',
        buttons: [expect.anything()],
      });
    });

    it('says a task the person cancelled is stopped, as any other stopped task', () => {
      // Arrange
      const cancelled = {
        ...LEAD,
        status: 'stopped' as const,
        cancelledAt: '2026-12-11T12:00:00.000Z',
      };
      const stopped = { ...LEAD, id: 'other', status: 'stopped' as const };

      // Act
      const { unmount } = renderTree(cancelled, [cancelled]);
      const cancelledSays = screen.getByText('Stopped').textContent;
      unmount();
      renderTree(stopped, [stopped]);

      // Assert
      expect({ cancelledSays, stoppedSays: screen.getByText('Stopped').textContent }).toEqual({
        cancelledSays: 'Stopped',
        stoppedSays: 'Stopped',
      });
    });

    it('shows a task waiting for its colleagues as working, and says with whom', () => {
      // Act
      renderTree(LEAD, [LEAD, SUB]);

      // Assert
      const badge = screen.getByText('· with Rui').closest('[data-state]');
      expect({
        state: badge?.getAttribute('data-state'),
        title: badge?.getAttribute('title'),
      }).toEqual({
        state: 'working',
        title: 'with Rui',
      });
    });

    it('shows a task between its turn and its packet as working, finishing, never as needing you', () => {
      // Act
      renderTree(LEAD, [LEAD]);

      // Assert
      const badge = screen.getByText('· finishing').closest('[data-state]');
      expect({
        state: badge?.getAttribute('data-state'),
        title: badge?.getAttribute('title'),
      }).toEqual({
        state: 'working',
        title: 'finishing',
      });
    });

    it('shows the director’s quiet desk as working, monitoring', () => {
      // Arrange
      const desk: TaskView = { ...LEAD, desk: true };

      // Act
      renderTree(desk, [desk]);

      // Assert
      const badge = screen.getByText('· monitoring').closest('[data-state]');
      expect({
        state: badge?.getAttribute('data-state'),
        title: badge?.getAttribute('title'),
      }).toEqual({
        state: 'working',
        title: 'monitoring',
      });
    });

    it('shows a task whose pull request the office follows as working until it merges, and says so', () => {
      // Arrange
      const following = { ...LEAD, following: { since: '2026-12-11T12:00:00.000Z' } };

      // Act
      renderTree(following, [following]);

      // Assert
      const badge = screen
        .getByText('· waiting for the pull request to merge')
        .closest('[data-state]');
      expect({
        state: badge?.getAttribute('data-state'),
        title: badge?.getAttribute('title'),
      }).toEqual({
        state: 'working',
        title: 'waiting for the pull request to merge',
      });
    });

    it('shows the task’s flow as a tree, folds a branch and opens a line', async () => {
      // Arrange
      const onOpenTask = vi.fn();
      const { user } = renderTree(LEAD, [LEAD, SUB], { onOpenTask });

      // Act
      await user.click(screen.getByRole('radio', { name: 'Flow' }));
      const progress = screen.getByRole('progressbar', { name: 'Progress' });
      await user.click(screen.getByRole('button', { name: /^Rui/ }));
      await user.click(screen.getByRole('button', { name: /^Hide the sub-tasks of/ }));
      const folded = screen.queryByRole('button', { name: /^Rui/ });
      await user.click(screen.getByRole('button', { name: /^Show the sub-tasks of/ }));
      const unfolded = screen.queryByRole('button', { name: /^Rui/ });
      await user.click(screen.getByRole('radio', { name: 'Flow' }));
      const stillFlow = screen.queryByRole('progressbar');
      await user.click(screen.getByRole('radio', { name: 'Conversation' }));

      // Assert
      expect({
        progress: [progress.getAttribute('aria-valuenow'), progress.getAttribute('aria-valuemax')],
        stations: screen.queryByText('2 of 6 stations done'),
        opened: onOpenTask.mock.calls[0]?.[0]?.id,
        folded,
        unfolded: unfolded !== null,
        stillFlow: stillFlow !== null,
        back: screen.queryByRole('progressbar'),
      }).toEqual({
        progress: ['2', '5'],
        stations: null,
        opened: 'sub-1',
        folded: null,
        unfolded: true,
        stillFlow: true,
        back: null,
      });
    });

    it('names each station of the flow', async () => {
      // Arrange
      const lead = {
        ...LEAD,
        plan: [
          { content: 'Read the code', status: 'in_progress' as const, priority: 'high' as const },
        ],
      };
      const { user } = renderTree(lead, [lead, SUB, { ...SUB, id: 'sub-2' }]);

      // Act
      await user.click(screen.getByRole('radio', { name: 'Flow' }));

      // Assert
      expect(
        [
          'Given by you',
          'Read the code',
          'With colleagues (2): Rui, Rui',
          'Your review',
          'Given by Ada',
          'Report to Ada',
          'Now: Read the code',
        ].map((text) => screen.getAllByText(text).length > 0),
      ).toEqual([true, true, true, true, true, true, true]);
    });

    it('names where each station stands in the words every view uses, the review by what the task needs', async () => {
      // Arrange
      const interrupted = {
        ...LEAD,
        turnInterrupted: true as const,
        plan: [
          { content: 'Read', status: 'completed' as const, priority: 'high' as const },
          { content: 'Fix', status: 'in_progress' as const, priority: 'high' as const },
        ],
      };
      const { user } = renderTree(interrupted, [interrupted, SUB]);

      // Act
      await user.click(screen.getByRole('radio', { name: 'Flow' }));
      const titles = Array.from(document.querySelectorAll('li[title]'), (chip) =>
        chip.getAttribute('title'),
      );
      const names = Array.from(document.querySelectorAll('li[title] svg[aria-label]'), (icon) =>
        icon.getAttribute('aria-label'),
      );

      // Assert
      expect({ titles, names }).toEqual({
        titles: [
          'Given by you · Finished',
          'Read · Finished',
          'Fix · Working',
          'With a colleague: Rui · Working',
          'Your review · Still to come',
          'Given by Ada · Finished',
          'Report to Ada · Still to come',
        ],
        names: [
          'Finished',
          'Finished',
          'Working',
          'Working',
          'Still to come',
          'Finished',
          'Still to come',
        ],
      });
    });

    it('names the review the task waits on you for by what it needs, and a failed line as failed', async () => {
      // Arrange
      const interrupted = { ...LEAD, turnInterrupted: true as const };
      const failed = {
        ...LEAD,
        id: 'broke',
        status: 'failed' as const,
        plan: [{ content: 'Fix', status: 'in_progress' as const, priority: 'high' as const }],
      };
      const first = renderTree(interrupted, [interrupted]);
      await first.user.click(screen.getByRole('radio', { name: 'Flow' }));
      const review = document.querySelectorAll('li[title]')[1]?.getAttribute('title');
      first.unmount();

      // Act
      const second = renderTree(failed, [failed]);
      await second.user.click(screen.getByRole('radio', { name: 'Flow' }));
      const failedTitles = Array.from(document.querySelectorAll('li[title]'), (chip) =>
        chip.getAttribute('title'),
      );

      // Assert
      expect({ review, failedTitles }).toEqual({
        review: 'Your review · Needs you · send it a message',
        failedTitles: ['Given by you · Finished', 'Fix · Failed', 'Your review · Failed'],
      });
    });

    it('says who gave the task in formal Portuguese', async () => {
      // Arrange
      await i18n.changeLanguage('pt-PT');
      const { user } = renderTree(LEAD, [LEAD]);

      // Act
      await user.click(screen.getByRole('radio', { name: 'Fluxo' }));

      const finished = document.querySelector('li[title]')?.getAttribute('title');

      // Assert
      expect(screen.getAllByText('Dada por si').length).toBeGreaterThan(0);
      expect(finished).toBe('Dada por si · Concluído');
    });
  });
});

describe('a double press on a card', () => {
  const task = aTask({
    status: 'waiting',
    pendingPermission: {
      id: 'card-1',
      title: 'Run the tests',
      options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
      requestedAt: NOW,
    },
  });

  it('answers once', async () => {
    // Arrange
    const { user, client } = renderPanel(task);

    // Act
    await user.dblClick(screen.getByRole('button', { name: 'Allow' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.answer', input: { taskId: 'task-1', cardId: 'card-1', optionId: 'allow' } },
    ]);
  });
});
