import { act, screen, within } from '@testing-library/react';

import {
  aFloor,
  aHarness,
  anAgentType,
  aPerson,
  aSnapshot,
  aTask,
  NOW,
} from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { PersonDrawer } from './PersonDrawer';

describe('PersonDrawer', () => {
  const route = '/?person=staff-1&task=task-1';

  it('stays closed when the address names nobody', () => {
    // Act
    renderWithOffice(<PersonDrawer />, { route: '/' });

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays closed when the person in the address is gone', () => {
    // Act
    renderWithOffice(<PersonDrawer />, { route: '/?person=someone-else' });

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows who the person is and the task in the address', () => {
    // Act
    renderWithOffice(<PersonDrawer />, { route, snapshot: aSnapshot({ tasks: [aTask()] }) });

    // Assert
    const drawer = screen.getByRole('dialog', { name: 'Ada' });
    expect({
      description: within(drawer).getByText(/Software Engineer/).textContent,
      task: within(drawer).getByRole('heading', { level: 3 }).textContent,
    }).toEqual({ description: 'Software Engineer · Engineering', task: 'Fix the VAT rounding' });
  });

  it('shows how full the context of their work is and how often the office compacted it', () => {
    // Arrange
    const task = aTask({
      usage: { used: 115_700, size: 1_000_000 },
      compactions: [{ at: NOW, reason: 'mid-turn', before: 300_000, after: 100_000 }],
    });

    // Act
    renderWithOffice(<PersonDrawer />, { route, snapshot: aSnapshot({ tasks: [task] }) });

    // Assert
    const drawer = screen.getByRole('dialog', { name: 'Ada' });
    expect({
      bar: within(drawer)
        .getByRole('progressbar', { name: 'Context' })
        .getAttribute('aria-valuenow'),
      size: within(drawer).getByText('115.7K / 1M context').textContent,
      compacted: within(drawer).getByText(/^Compacted 1 time · /).textContent,
    }).toEqual({
      bar: '12',
      size: '115.7K / 1M context',
      compacted: expect.stringContaining('freed 200K'),
    });
  });

  it('marks the floor’s director, shows their head desk, and gives them work as a message', async () => {
    // Arrange
    const { user } = renderWithOffice(<PersonDrawer />, {
      route: '/?person=staff-1',
      snapshot: aSnapshot({ floors: [aFloor({ lead: { staffId: 'staff-1', since: NOW } })] }),
    });
    const drawer = screen.getByRole('dialog', { name: 'Ada' });

    // Act
    const messages = within(drawer).getAllByRole('button', { name: 'Message the floor director' });
    await user.click(messages[0]!);

    // Assert
    expect({
      badge: within(drawer).getAllByText('Floor director').length,
      stepDown: within(drawer).queryByRole('button', { name: 'Step down' }),
      giveTask: within(drawer).queryByRole('button', { name: 'Give a task' }),
      messages: messages.length,
      giving: await screen.findByRole('dialog', { name: 'Message Ada, the floor director' }),
    }).toEqual({
      badge: 2,
      stepDown: null,
      giveTask: null,
      messages: 2,
      giving: expect.anything(),
    });
  });

  it('tags an auto-hired person, and shows no countdown even when an earlier office sent a time to leave', () => {
    // Arrange
    const releaseAt = new Date(Date.now() + 18 * 60 * 60 * 1000).toISOString();

    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ staff: [aPerson({ autoHired: true, releaseAt })] }),
    });

    // Assert
    const drawer = screen.getByRole('dialog', { name: 'Ada' });
    expect({
      tag: within(drawer).queryByText('auto-hired') !== null,
      leaves: within(drawer).queryByText(/leaves in/) !== null,
    }).toEqual({ tag: true, leaves: false });
  });

  it('tags a person hired for one task', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ agentTypes: [anAgentType({ temporary: true })], tasks: [aTask()] }),
    });

    // Assert
    const tag = within(screen.getByRole('dialog', { name: 'Ada' })).getByText('here for one task');
    expect(tag.getAttribute('title')).toBe(
      'Hired with the skills you picked for one task; they leave when it closes.',
    );
  });

  it('tags an auto-hired person who has work', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ staff: [aPerson({ autoHired: true })], tasks: [aTask()] }),
    });

    // Assert
    const drawer = screen.getByRole('dialog', { name: 'Ada' });
    expect({
      tag: within(drawer).queryByText('auto-hired') !== null,
      leaves: within(drawer).queryByText(/leaves in/) !== null,
    }).toEqual({ tag: true, leaves: false });
  });

  it("shows the person's model, and warns with a way out when it left the catalog", async () => {
    // Arrange
    const harness = aHarness({
      tierMap: { pro: 'opus' },
      probe: {
        agentName: 'claude',
        models: [{ id: 'opus', name: 'Opus' }],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        probedAt: NOW,
      },
    });
    const tier = renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({
        harnesses: [harness],
        staff: [aPerson({ modelId: 'tier:pro', effort: 'high' })],
      }),
    });
    const tierLine = screen.getByText('Model: Pro · opus');
    const effortLine = screen.getByText('Effort: high');
    const tierAlert = screen.queryByRole('alert');
    tier.unmount();
    const { user } = renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ harnesses: [harness], staff: [aPerson({ modelId: 'gpt-old' })] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Choose another model' }));

    // Assert
    expect({
      tierLine: tierLine.textContent,
      effortLine,
      tierAlert,
      location: locationSpy.current,
    }).toEqual({
      effortLine: expect.anything(),
      tierLine: 'Model: Pro · opus',
      tierAlert: null,
      location: expect.stringContaining('person=staff-1'),
    });
    expect(
      screen.getByText(
        'Their model "gpt-old" is not in the catalog now. Choose another on their profile.',
      ),
    ).toBeInTheDocument();
  });

  it('leaves the department out when it is gone', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ floors: [aFloor({ departments: [] })], tasks: [aTask()] }),
    });

    // Assert
    expect(screen.getByText('Software Engineer')).toBeInTheDocument();
  });

  it('shows nothing about the agent type when it is gone', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ agentTypes: [anAgentType({ id: 'reviewer' })], tasks: [aTask()] }),
    });

    // Assert
    expect(screen.getByText('· Engineering')).toBeInTheDocument();
  });

  it('opens the current task when the address names none', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route: '/?person=staff-1',
      snapshot: aSnapshot({
        tasks: [
          aTask({ status: 'idle' }),
          aTask({ id: 'task-2', title: 'Asks a question', status: 'waiting' }),
        ],
      }),
    });

    // Assert
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Asks a question');
  });

  describe('with several tasks', () => {
    const snapshot = aSnapshot({
      tasks: [
        aTask({ updatedAt: '2026-12-11T11:00:00.000Z' }),
        aTask({
          id: 'task-2',
          title: 'Write the docs',
          status: 'idle',
          review: { since: '2026-12-11T10:00:00.000Z', summary: 'Done', checks: [] },
        }),
      ],
    });

    it('lists the open tasks and marks the one shown', () => {
      // Act
      renderWithOffice(<PersonDrawer />, { route, snapshot });

      // Assert
      const tabs = within(screen.getByRole('navigation', { name: 'Tasks' })).getAllByRole('button');
      expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-current')])).toEqual([
        ['WorkingFix the VAT rounding', 'true'],
        ['Ready for reviewWrite the docs', null],
      ]);
    });

    it('keeps a state of more than one word whole beside the title, in Portuguese too', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderWithOffice(<PersonDrawer />, { route, snapshot });

      // Assert
      const tabs = within(screen.getByRole('navigation', { name: 'Tarefas' })).getAllByRole(
        'button',
      );
      expect(
        tabs.map((tab) => [
          tab.querySelector('[data-state]')?.textContent,
          tab.querySelector('[data-state]')?.classList.contains('shrink-0'),
        ]),
      ).toEqual([
        ['A trabalhar', true],
        ['Pronto para revisão', true],
      ]);
      await act(() => i18n.changeLanguage('en'));
    });

    it('switches to another task', async () => {
      // Arrange
      const { user } = renderWithOffice(<PersonDrawer />, { route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: /Write the docs/ }));

      // Assert
      expect([locationSpy.current, screen.getByRole('heading', { level: 3 }).textContent]).toEqual([
        '/?person=staff-1&task=task-2',
        'Write the docs',
      ]);
    });

    it('opens each task on its flow, not on the tab left open in the last one', async () => {
      // Arrange
      const { user } = renderWithOffice(<PersonDrawer />, { route, snapshot });
      const first = screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked');
      await user.click(screen.getByRole('radio', { name: 'Conversation' }));

      // Act
      await user.click(screen.getByRole('button', { name: /Write the docs/ }));

      // Assert
      expect({
        first,
        next: screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked'),
      }).toEqual({
        first: 'true',
        next: 'true',
      });
    });
  });

  it('opens a task that waits on the user’s permission on its conversation', () => {
    // Act
    renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({
        tasks: [
          aTask({
            status: 'waiting',
            pendingPermission: {
              id: 'perm-1',
              title: 'Run the tests',
              options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
              requestedAt: NOW,
            },
          }),
        ],
      }),
    });

    // Assert
    expect({
      conversation: screen
        .getByRole('radio', { name: 'Conversation' })
        .getAttribute('aria-checked'),
      asks: screen.getByRole('region', { name: 'Ada asks' }).isConnected,
    }).toEqual({ conversation: 'true', asks: true });
  });

  it('offers a first task to someone with nothing to do', async () => {
    // Arrange
    const { user } = renderWithOffice(<PersonDrawer />, { route: '/?person=staff-1' });
    const empty = screen.getByText('Ada has no open tasks.');

    // Act
    await user.click(
      within(empty.parentElement ?? empty).getByRole('button', { name: 'Give a task' }),
    );

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Give Ada a task' })).toBeInTheDocument();
  });

  it.each([
    ['Give a task', 'Give Ada a task'],
    ['Edit', 'Edit Ada'],
    ['Fire', 'Fire Ada?'],
  ])('opens the %s dialog', async (button, dialog) => {
    // Arrange
    const { user } = renderWithOffice(<PersonDrawer />, {
      route,
      snapshot: aSnapshot({ tasks: [aTask()] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: button }));

    // Assert
    expect(await screen.findByRole('dialog', { name: dialog })).toBeInTheDocument();
  });

  it('closes by leaving the person and the task out of the address', async () => {
    // Arrange
    const { user } = renderWithOffice(<PersonDrawer />, {
      route: '/inbox?person=staff-1&task=task-1&view=all',
      snapshot: aSnapshot({ staff: [aPerson()], tasks: [aTask()] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Assert
    expect(locationSpy.current).toBe('/inbox?view=all');
  });

  describe('a task without a person', () => {
    const waiting = aTask({
      status: 'queued',
      staffId: undefined,
      prompt: 'Write the release notes',
    });

    it('keeps its drawer when the task gets its person, so what is open over it stays in front', () => {
      // Arrange
      const { client } = renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });
      const drawer = screen.getByRole('dialog');

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ staff: [aPerson()], tasks: [aTask()] }),
        }),
      );

      // Assert
      expect({
        same: screen.getByRole('dialog') === drawer,
        named: within(drawer).getByRole('heading', { level: 2 }).textContent,
      }).toEqual({ same: true, named: expect.stringContaining(aPerson().name) });
    });

    it('shows the task and what it waits for', () => {
      // Act
      renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });

      // Assert
      const sheet = screen.getByRole('dialog', { name: 'Fix the VAT rounding' });
      const line = within(sheet).getByText('Queued · goes to Software Engineer when a slot opens');
      expect({
        found: [
          line,
          within(sheet).getByText('It starts as soon as a Software Engineer has a slot.'),
          within(sheet).getByText('Write the release notes'),
        ].length,
        // The line under the title wraps, so its sentence reads in full.
        wraps: !line.classList.contains('truncate'),
      }).toEqual({ found: 3, wraps: true });
    });

    it('says what it waits for in Portuguese, without a word that depends on gender', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });

      // Assert
      expect(
        screen.getByText('Começa assim que houver lugar para Software Engineer.'),
      ).toBeInTheDocument();
      await act(() => i18n.changeLanguage('en'));
    });

    it('names a type that is gone by its id', () => {
      // Act
      renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [{ ...waiting, agentTypeId: 'gone' }] }),
      });

      // Assert
      expect(screen.getByText('Queued · goes to gone when a slot opens')).toBeInTheDocument();
    });

    it('closes the task', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Close task' }));

      // Assert
      expect(client.commands).toEqual([{ name: 'tasks.close', input: { taskId: 'task-1' } }]);
    });

    it('offers no close for the floor director’s desk', () => {
      // Act
      renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [{ ...waiting, desk: true }] }),
      });

      // Assert
      expect(screen.queryByRole('button', { name: 'Close task' })).toBeNull();
    });

    it('makes the task the next to start', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Make next' }));

      // Assert
      expect(client.commands).toEqual([{ name: 'tasks.prioritise', input: { taskId: 'task-1' } }]);
    });

    it('closes when the reader closes it', async () => {
      // Arrange
      const { user } = renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [waiting] }),
      });

      // Act
      await user.keyboard('{Escape}');

      // Assert
      expect(locationSpy.current).toBe('/');
    });

    it('follows the task to whoever took it', () => {
      // Act
      renderWithOffice(<PersonDrawer />, {
        route: '/?task=task-1',
        snapshot: aSnapshot({ tasks: [aTask()] }),
      });

      // Assert
      expect(screen.getByRole('dialog', { name: 'Ada' })).toBeInTheDocument();
    });

    it('stays closed for a task that is gone', () => {
      // Act
      renderWithOffice(<PersonDrawer />, { route: '/?task=nope' });

      // Assert
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
