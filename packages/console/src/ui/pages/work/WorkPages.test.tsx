import { act, screen, within } from '@testing-library/react';

import { anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { TasksPage } from './TasksPage';

describe('TasksPage', () => {
  const route = { route: '/floors/floor-1/tasks', path: '/floors/:floorId/tasks' };
  const snapshot = aSnapshot({
    tasks: [
      aTask(),
      aTask({
        id: 'task-2',
        title: 'Old work',
        status: 'closed',
        updatedAt: '2026-12-10T10:00:00.000Z',
      }),
      aTask({
        id: 'task-3',
        title: 'Older work',
        status: 'closed',
        updatedAt: '2026-12-09T10:00:00.000Z',
      }),
      aTask({ id: 'task-4', title: 'Elsewhere', floorId: 'floor-2' }),
    ],
  });

  const titlesIn = (name: string) =>
    within(screen.getByRole('region', { name }))
      .getAllByRole('button')
      .filter((row) => !row.hasAttribute('aria-expanded'))
      .map((row) => row.querySelector('span span')?.textContent);
  /** What a chip of who worked says: its label when it has one, else its text. */
  const chipName = (button: HTMLElement) => button.getAttribute('aria-label') ?? button.textContent;

  it('lists the open tasks on the floor in groups', () => {
    // Act
    renderWithOffice(<TasksPage />, { ...route, snapshot });

    // Assert
    expect({
      groups: screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
      working: titlesIn('Working'),
    }).toEqual({ groups: ['Working · 1'], working: ['Fix the VAT rounding'] });
  });

  it('shows all or only the closed tasks, newest first', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('radio', { name: /^All/ }));
    const all = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    await user.click(screen.getByRole('radio', { name: /^Closed/ }));

    // Assert
    expect({ all, closed: titlesIn('Closed') }).toEqual({
      all: ['Working · 1', 'Closed · 2'],
      closed: ['Old work', 'Older work'],
    });
  });

  it('counts on the Closed heading and filter every row it lists, the sub-tasks inside included', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      snapshot: aSnapshot({
        tasks: [
          aTask({ status: 'closed' }),
          aTask({ id: 'part', title: 'Helper work', status: 'closed', parentTaskId: 'task-1' }),
          aTask({ id: 'task-2', title: 'Old work', status: 'closed' }),
        ],
      }),
    });

    // Act
    await user.click(screen.getByRole('radio', { name: /^Closed/ }));
    const closed = screen.getByRole('region', { name: 'Closed' });

    // Assert
    expect({
      heading: within(closed).getByRole('heading', { level: 3 }).textContent,
      filter: screen.getByRole('radio', { name: /^Closed/ }).textContent,
      rows: titlesIn('Closed').length,
    }).toEqual({ heading: 'Closed · 3', filter: 'Closed3', rows: 3 });
  });

  it('says on a card that needs you what it needs, and whom a lead’s work is with', () => {
    // Act
    renderWithOffice(<TasksPage />, {
      ...route,
      snapshot: aSnapshot({
        staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
        tasks: [
          aTask({ status: 'idle' }),
          aTask({ id: 'part', staffId: 'staff-2', status: 'working', parentTaskId: 'task-1' }),
          aTask({
            id: 'asks',
            status: 'waiting',
            pendingPermission: {
              id: 'p',
              title: 'Run tests',
              options: [],
              requestedAt: '2026-12-11T10:00:00.000Z',
            },
          }),
          aTask({ id: 'rewound', status: 'idle', recap: 'Up to there' }),
        ],
      }),
    });

    // Assert
    const badges = (name: string) =>
      Array.from(
        screen.getByRole('region', { name }).querySelectorAll('[data-state]'),
        (badge) => badge.textContent,
      );
    expect({ needsYou: badges('Needs you'), working: badges('Working') }).toEqual({
      needsYou: ['Needs you· approve Run tests', 'Needs you· send it a message'],
      working: ['Working· with Rui', 'Working'],
    });
  });

  it('lets a badge wrap so what it needs reads in full, at any width, without hovering', () => {
    // Act
    renderWithOffice(<TasksPage />, {
      ...route,
      snapshot: aSnapshot({
        tasks: [
          aTask({
            status: 'waiting',
            pendingPermission: {
              id: 'p',
              title: 'Run the whole end-to-end suite',
              options: [],
              requestedAt: '2026-12-11T10:00:00.000Z',
            },
          }),
        ],
      }),
    });

    // Assert
    const badge = screen.getByRole('region', { name: 'Needs you' }).querySelector('[data-state]');
    const detail = badge?.lastElementChild;
    expect({
      text: detail?.textContent,
      wraps: badge?.classList.contains('flex-wrap'),
      cut: detail?.classList.contains('truncate'),
      breaks: detail?.classList.contains('break-words'),
    }).toEqual({
      text: '· approve Run the whole end-to-end suite',
      wraps: true,
      cut: false,
      breaks: true,
    });
  });

  it('keeps a readable line for a title beside a wide badge, wrapping it rather than cutting it', () => {
    // Act
    renderWithOffice(<TasksPage />, {
      ...route,
      snapshot: aSnapshot({ tasks: [aTask({ title: 'Background named task' })] }),
    });

    // Assert
    const title = screen.getByText('Background named task');
    const row = title.closest('button');
    expect({
      cut: title.classList.contains('truncate'),
      lines: title.classList.contains('line-clamp-2'),
      room: title.parentElement?.classList.contains('min-w-40'),
      badgeGoesBelow: row?.classList.contains('flex-wrap'),
    }).toEqual({ cut: false, lines: true, room: true, badgeGoesBelow: true });
  });

  it('searches the tasks, and says when nothing matches', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot });
    await user.click(screen.getByRole('radio', { name: /^All/ }));

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Search by task, person or type' }), 'old');
    const found = titlesIn('Closed');
    await user.type(screen.getByRole('textbox', { name: 'Search by task, person or type' }), 'xyz');

    // Assert
    expect({ found, none: screen.getByText('No task matches your search.') }).toEqual({
      found: ['Old work', 'Older work'],
      none: expect.anything(),
    });
  });

  it('says how many tasks each filter lists, with the search', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot });
    const totals = () =>
      within(screen.getByRole('radiogroup', { name: 'Show' }))
        .getAllByRole('radio')
        .map((tab) => tab.textContent);
    const before = totals();

    // Act
    await user.type(
      screen.getByRole('textbox', { name: 'Search by task, person or type' }),
      'older',
    );

    // Assert
    expect({ before, searched: totals() }).toEqual({
      before: ['All3', 'Open1', 'Closed2'],
      searched: ['All1', 'Open0', 'Closed1'],
    });
  });

  it('keeps the filter when the segmented control is pressed again', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('radio', { name: /^Open/ }));

    // Assert
    expect(screen.getByRole('radio', { name: /^Open/ })).toHaveAttribute('data-state', 'on');
  });

  it('opens the chosen task beside the list, with its sub-tasks and who worked on it', async () => {
    // Arrange
    const tree = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' })],
      agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
      tasks: [
        aTask({ status: 'idle' }),
        aTask({
          id: 'sub-1',
          title: 'Test it',
          staffId: 'staff-2',
          agentTypeId: 'tester',
          parentTaskId: 'task-1',
        }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot: tree });

    // Act
    await user.click(screen.getByRole('button', { name: /Test it/ }));

    // Assert
    const who = screen.getByRole('heading', { name: 'Who worked on this task' }).parentElement!;
    expect({
      url: locationSpy.current,
      rows: titlesIn('Working'),
      who: within(who)
        .getAllByRole('button')
        .map((button) => [chipName(button), button.getAttribute('aria-current')]),
      origin: screen.getByText('Sub-task of “Fix the VAT rounding”, given out by Ada'),
    }).toEqual({
      url: '/floors/floor-1/tasks?selected=sub-1',
      rows: ['Fix the VAT rounding', 'Test it'],
      who: [
        ['AdaAdaLead', null],
        ['RuiRuiTester', 'true'],
      ],
      origin: expect.anything(),
    });
  });

  it('opens each chosen task on its flow, not on the tab left open in the last one', async () => {
    // Arrange
    const tree = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
      tasks: [
        aTask({ status: 'idle' }),
        aTask({
          id: 'sub-1',
          title: 'Test it',
          staffId: 'staff-2',
          parentTaskId: 'task-1',
          status: 'idle',
        }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      route: '/floors/floor-1/tasks?selected=task-1',
      snapshot: tree,
    });
    const first = screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked');
    await user.click(screen.getByRole('radio', { name: 'Conversation' }));

    // Act
    await user.click(screen.getByRole('button', { name: /RuiSoftware Engineer/ }));

    // Assert
    expect({
      url: locationSpy.current,
      first,
      next: screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked'),
    }).toEqual({ url: '/floors/floor-1/tasks?selected=sub-1', first: 'true', next: 'true' });
  });

  it('folds a task’s sub-tasks away behind it, and unfolds them', async () => {
    // Arrange
    const tree = aSnapshot({
      tasks: [
        aTask({ status: 'idle' }),
        aTask({ id: 'sub-1', title: 'Test it', parentTaskId: 'task-1' }),
        aTask({ id: 'sub-2', title: 'Review it', parentTaskId: 'task-1' }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot: tree });

    // Act
    await user.click(
      screen.getByRole('button', { name: 'Hide the 2 sub-tasks of “Fix the VAT rounding”' }),
    );
    const folded = titlesIn('Working');
    await user.click(
      screen.getByRole('button', { name: 'Show the 2 sub-tasks of “Fix the VAT rounding”' }),
    );

    // Assert
    expect({ folded, unfolded: titlesIn('Working') }).toEqual({
      folded: ['Fix the VAT rounding'],
      unfolded: ['Fix the VAT rounding', 'Test it', 'Review it'],
    });
  });

  it('lists a task’s open sub-tasks first and its closed ones last', () => {
    // Arrange
    const tree = aSnapshot({
      tasks: [
        aTask({ status: 'idle' }),
        aTask({
          id: 'sub-1',
          title: 'Plan it',
          parentTaskId: 'task-1',
          createdAt: '2026-12-11T10:01:00.000Z',
        }),
        aTask({
          id: 'sub-2',
          title: 'Build it',
          status: 'closed',
          parentTaskId: 'task-1',
          createdAt: '2026-12-11T10:02:00.000Z',
        }),
        aTask({
          id: 'sub-3',
          title: 'Test it',
          parentTaskId: 'task-1',
          createdAt: '2026-12-11T10:03:00.000Z',
        }),
      ],
    });

    // Act
    renderWithOffice(<TasksPage />, { ...route, snapshot: tree });

    // Assert
    expect(titlesIn('Working')).toEqual(['Fix the VAT rounding', 'Plan it', 'Test it', 'Build it']);
  });

  it('shows the lead, then who is still on the task, then who is done, marked closed', async () => {
    // Arrange
    const tree = aSnapshot({
      staff: [
        aPerson(),
        aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' }),
        aPerson({ id: 'staff-3', name: 'Eva', agentTypeId: 'tester' }),
      ],
      agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
      tasks: [
        aTask({ status: 'idle' }),
        aTask({
          id: 'sub-1',
          title: 'Plan it',
          status: 'closed',
          staffId: 'staff-2',
          agentTypeId: 'tester',
          parentTaskId: 'task-1',
          createdAt: '2026-12-11T10:01:00.000Z',
        }),
        aTask({
          id: 'sub-2',
          title: 'Test it',
          staffId: 'staff-3',
          agentTypeId: 'tester',
          parentTaskId: 'task-1',
          createdAt: '2026-12-11T10:02:00.000Z',
        }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      route: '/floors/floor-1/tasks?selected=task-1',
      snapshot: tree,
    });
    const chips = () =>
      within(screen.getByRole('heading', { name: 'Who worked on this task' }).parentElement!)
        .getAllByRole('button')
        .map((button) => [chipName(button), button.getAttribute('aria-current')]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Rui, Tester, Closed' }));

    // Assert
    expect(chips()).toEqual([
      ['AdaAdaLead', null],
      ['EvaEvaTester', null],
      ['Rui, Tester, Closed', 'true'],
    ]);
  });

  describe('when a sub-task closes while the page is open', () => {
    const team = {
      staff: [
        aPerson(),
        aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' }),
        aPerson({ id: 'staff-3', name: 'Eva', agentTypeId: 'tester' }),
      ],
      agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
    };
    const tasks = (planStatus: 'working' | 'closed') => [
      aTask({ status: 'idle' }),
      aTask({
        id: 'sub-1',
        title: 'Plan it',
        status: planStatus,
        staffId: 'staff-2',
        agentTypeId: 'tester',
        parentTaskId: 'task-1',
        createdAt: '2026-12-11T10:01:00.000Z',
      }),
      aTask({
        id: 'sub-2',
        title: 'Test it',
        staffId: 'staff-3',
        agentTypeId: 'tester',
        parentTaskId: 'task-1',
        createdAt: '2026-12-11T10:02:00.000Z',
      }),
    ];
    const chips = () =>
      within(screen.getByRole('heading', { name: 'Who worked on this task' }).parentElement!)
        .getAllByRole('button')
        .map(chipName);

    it('moves it to the end of the tree and of who worked on the task', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: aSnapshot({ ...team, tasks: tasks('working') }),
      });
      const before = { rows: titlesIn('Working'), chips: chips() };

      // Act
      act(() =>
        client.emit({ type: 'snapshot', snapshot: aSnapshot({ ...team, tasks: tasks('closed') }) }),
      );

      // Assert
      expect({ before, after: { rows: titlesIn('Working'), chips: chips() } }).toEqual({
        before: {
          rows: ['Fix the VAT rounding', 'Plan it', 'Test it'],
          chips: ['AdaAdaLead', 'RuiRuiTester', 'EvaEvaTester'],
        },
        after: {
          rows: ['Fix the VAT rounding', 'Test it', 'Plan it'],
          chips: ['AdaAdaLead', 'EvaEvaTester', 'Rui, Tester, Closed'],
        },
      });
    });

    it('says the closed chip is closed in Portuguese', () => {
      // Arrange
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: aSnapshot({ ...team, tasks: tasks('closed') }),
      });

      // Act
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      expect(
        within(screen.getByRole('heading', { name: 'Quem trabalhou nesta tarefa' }).parentElement!)
          .getAllByRole('button')
          .map(chipName),
      ).toEqual(['AdaAdaResponsável', 'EvaEvaTester', 'Rui, Tester, Fechado']);
    });
  });

  it('keeps a closed lead first and does not mark it closed', async () => {
    // Arrange
    const tree = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' })],
      agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
      tasks: [
        aTask({ status: 'closed' }),
        aTask({
          id: 'sub-1',
          title: 'Test it',
          status: 'closed',
          staffId: 'staff-2',
          agentTypeId: 'tester',
          parentTaskId: 'task-1',
        }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot: tree });
    await user.click(screen.getByRole('radio', { name: /^Closed/ }));

    // Act
    await user.click(screen.getByRole('button', { name: /^AdaFix the VAT rounding/ }));

    // Assert
    expect(
      within(screen.getByRole('heading', { name: 'Who worked on this task' }).parentElement!)
        .getAllByRole('button')
        .map((button) => [chipName(button), button.getAttribute('aria-current')]),
    ).toEqual([
      ['AdaAdaLead', 'true'],
      ['Rui, Tester, Closed', null],
    ]);
  });

  describe('the strip of who worked on the task', () => {
    const team = (leadStatus: 'idle' | 'closed') =>
      aSnapshot({
        staff: [
          aPerson(),
          aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' }),
          aPerson({ id: 'staff-3', name: 'Eva', agentTypeId: 'tester' }),
        ],
        agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
        tasks: [
          aTask({ status: leadStatus }),
          aTask({
            id: 'sub-1',
            title: 'Plan it',
            status: 'closed',
            staffId: 'staff-2',
            agentTypeId: 'tester',
            parentTaskId: 'task-1',
            createdAt: '2026-12-11T10:01:00.000Z',
          }),
          aTask({
            id: 'sub-2',
            title: 'Test it',
            status: leadStatus === 'closed' ? 'closed' : 'working',
            staffId: 'staff-3',
            agentTypeId: 'tester',
            parentTaskId: 'task-1',
            createdAt: '2026-12-11T10:02:00.000Z',
          }),
        ],
      });
    const strip = () =>
      screen.getByRole('heading', { name: 'Who worked on this task' }).parentElement!;
    const items = () =>
      Array.from(strip().querySelectorAll('li')).map(
        (item) => item.getAttribute('data-worker') ?? 'chevron',
      );
    const visibleText = (item: Element) =>
      Array.from(item.querySelectorAll('span'))
        .filter((span) => !span.classList.contains('sr-only') && span.children.length === 0)
        .map((span) => span.textContent)
        .filter(Boolean);

    it('shows the lead first with its status, a chevron, who is still working, then who is done', () => {
      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: team('idle'),
      });

      // Assert
      const lead = strip().querySelector('[data-worker="lead"]')!;
      const working = strip().querySelector('[data-worker="working"]')!;
      expect({
        items: items(),
        leadDot: lead.querySelector('i[aria-hidden]') !== null,
        working: visibleText(working),
        chevron: strip().querySelector('li:not([data-worker])')?.getAttribute('aria-hidden'),
      }).toEqual({
        items: ['lead', 'chevron', 'working', 'done'],
        leadDot: true,
        working: ['Eva', 'Tester'],
        chevron: 'true',
      });
    });

    it('keeps a closed lead strong, with its status, and shows a closed colleague only as a face', () => {
      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: team('closed'),
      });

      // Assert
      const lead = strip().querySelector('[data-worker="lead"]')!;
      const done = strip().querySelectorAll('[data-worker="done"]');
      expect({
        items: items(),
        leadDot: lead.querySelector('i[aria-hidden]') !== null,
        leadText: visibleText(lead),
        doneText: Array.from(done).map(visibleText),
        names: Array.from(done, (item) => item.querySelector('button')?.getAttribute('aria-label')),
      }).toEqual({
        items: ['lead', 'chevron', 'done', 'done'],
        leadDot: true,
        leadText: ['Ada', 'Lead'],
        doneText: [[], []],
        names: ['Rui, Tester, Closed', 'Eva, Tester, Closed'],
      });
    });

    it('names a closed colleague once, with their type and that they are closed', () => {
      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: team('idle'),
      });

      // Assert
      const face = strip().querySelector('[data-worker="done"] button');
      expect({
        name: face?.getAttribute('aria-label'),
        avatarHidden: face?.querySelector('svg')?.closest('[aria-hidden="true"]') !== null,
        srOnly: face?.querySelectorAll('.sr-only').length,
        named: screen.getAllByRole('button', { name: 'Rui, Tester, Closed' }).length,
      }).toEqual({ name: 'Rui, Tester, Closed', avatarHidden: true, srOnly: 0, named: 1 });
    });

    it('shows a closed colleague who has left as a grey initial, named the same way', () => {
      // Arrange
      const gone = team('idle');

      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: { ...gone, staff: gone.staff.filter((person) => person.id !== 'staff-2') },
      });

      // Assert
      const face = screen.getByRole('button', { name: 'Tester, Tester, Closed' });
      const initial = face.querySelector('[aria-hidden="true"]');
      expect({
        letter: initial?.textContent,
        sized: initial?.classList.contains('size-6'),
        grey: initial?.classList.contains('grayscale'),
      }).toEqual({ letter: 'T', sized: true, grey: true });
    });

    it('caps the strip height and scrolls it, keeping every face, when many colleagues are done', () => {
      // Arrange
      const many = Array.from({ length: 30 }, (_, index) => index + 2);
      const crowd = aSnapshot({
        staff: [
          aPerson(),
          ...many.map((n) =>
            aPerson({ id: `staff-${n}`, name: `Person ${n}`, agentTypeId: 'tester' }),
          ),
        ],
        agentTypes: [anAgentType(), anAgentType({ id: 'tester', title: 'Tester' })],
        tasks: [
          aTask({ status: 'idle' }),
          ...many.map((n) =>
            aTask({
              id: `sub-${n}`,
              title: `Part ${n}`,
              status: 'closed',
              staffId: `staff-${n}`,
              agentTypeId: 'tester',
              parentTaskId: 'task-1',
            }),
          ),
        ],
      });

      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: crowd,
      });

      // Assert
      const list = strip().querySelector('ul');
      expect({
        capped: list?.classList.contains('max-h-24'),
        scrolls: list?.classList.contains('overflow-y-auto'),
        faces: strip().querySelectorAll('[data-worker="done"]').length,
      }).toEqual({ capped: true, scrolls: true, faces: 30 });
    });

    it('names a closed colleague in a tooltip on hover', async () => {
      // Arrange
      const { user } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: team('idle'),
      });

      // Act
      await user.hover(screen.getByRole('button', { name: 'Rui, Tester, Closed' }));

      // Assert
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Rui · Tester');
    });

    it('names a closed colleague by their type id when the type is gone', async () => {
      // Arrange
      const gone = team('idle');
      const { user } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: { ...gone, agentTypes: gone.agentTypes.filter((type) => type.id !== 'tester') },
      });

      // Act
      await user.hover(screen.getByRole('button', { name: 'Rui, tester, Closed' }));

      // Assert
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Rui · tester');
    });

    it('opens a closed colleague from their face', async () => {
      // Arrange
      const { user } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: team('idle'),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Rui, Tester, Closed' }));

      // Assert
      expect({
        at: locationSpy.current,
        current: screen
          .getByRole('button', { name: 'Rui, Tester, Closed' })
          .getAttribute('aria-current'),
      }).toEqual({ at: '/floors/floor-1/tasks?selected=sub-1', current: 'true' });
    });

    it('scrolls the strip to the chosen closed colleague when opened and when the choice changes', async () => {
      // Arrange
      const scrollIntoView =
        vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
      Element.prototype.scrollIntoView = scrollIntoView;
      const inStrip = () =>
        scrollIntoView.mock.contexts
          .map((element, index) => ({ element, options: scrollIntoView.mock.calls[index]?.[0] }))
          .filter(({ element }) => strip().contains(element))
          .map(({ element, options }) => [element.getAttribute('aria-label'), options]);
      const { user } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=sub-2',
        snapshot: team('closed'),
      });
      const onOpen = inStrip();
      scrollIntoView.mockClear();

      // Act
      await user.click(screen.getByRole('button', { name: 'Rui, Tester, Closed' }));

      // Assert
      expect({ onOpen, onChange: inStrip() }).toEqual({
        onOpen: [['Eva, Tester, Closed', { block: 'nearest' }]],
        onChange: [['Rui, Tester, Closed', { block: 'nearest' }]],
      });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('hides when only the lead worked on the task', () => {
      // Act
      renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot,
      });

      // Assert
      expect(screen.queryByRole('heading', { name: 'Who worked on this task' })).toBeNull();
    });
  });

  it('opens the lead from its sub-task and from who worked on it', async () => {
    // Arrange
    const tree = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
      tasks: [
        aTask({ status: 'idle' }),
        aTask({ id: 'sub-1', title: 'Test it', staffId: 'staff-2', parentTaskId: 'task-1' }),
      ],
    });
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      route: '/floors/floor-1/tasks?selected=sub-1',
      snapshot: tree,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the task' }));
    const fromOrigin = locationSpy.current;
    await user.click(screen.getByRole('button', { name: /RuiSoftware Engineer/ }));

    // Assert
    expect([fromOrigin, locationSpy.current]).toEqual([
      '/floors/floor-1/tasks?selected=task-1',
      '/floors/floor-1/tasks?selected=sub-1',
    ]);
  });

  it('goes back to the list from a chosen task, for screens with room for only one of them', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      route: '/floors/floor-1/tasks?selected=task-1',
      snapshot,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'All tasks' }));

    // Assert
    expect({
      at: locationSpy.current,
      pick: screen.getByText('Choose a task to see its conversation.').textContent,
    }).toEqual({
      at: '/floors/floor-1/tasks',
      pick: 'Choose a task to see its conversation.',
    });
  });

  it('shows what a task without a person waits for', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      snapshot: aSnapshot({
        tasks: [
          aTask({
            status: 'queued',
            staffId: undefined,
            title: 'Queued work',
            prompt: 'Do the queued work',
          }),
        ],
      }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: /Queued work/ }));

    // Assert
    expect([
      screen.getAllByText('Software Engineer')[0],
      screen.getByText('Queued · goes to Software Engineer when a slot opens'),
      screen.getByText('Do the queued work'),
    ]).toHaveLength(3);
  });

  it('names the type of a queued task whose type is gone', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, {
      ...route,
      route: '/floors/floor-1/tasks?selected=task-1',
      snapshot: aSnapshot({
        tasks: [aTask({ status: 'queued', staffId: undefined, agentTypeId: 'gone' })],
      }),
    });

    // Act
    await user.click(screen.getByRole('radio', { name: /^Open/ }));

    // Assert
    expect(screen.getByText('Queued · goes to gone when a slot opens')).toBeInTheDocument();
  });

  it('asks to choose a task until one is chosen', () => {
    // Act
    renderWithOffice(<TasksPage />, { ...route, snapshot });

    // Assert
    expect(screen.getByText('Choose a task to see its conversation.')).toBeInTheDocument();
  });

  it('shows the tasks the office is still starting, at the top', async () => {
    // Arrange
    const { client, store } = renderWithOffice(<TasksPage />, { ...route, snapshot });
    client.hold('starts');

    // Act
    act(() => {
      void store.startTask({
        floorId: 'floor-1',
        prompt: 'Pick me',
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
      });
      void store.startTask({ floorId: 'floor-2', prompt: 'Not here', target: { kind: 'auto' } });
    });

    // Assert
    const group = await screen.findByRole('region', { name: 'Starting' });
    expect([
      within(group).getByRole('heading').textContent,
      within(group).getByRole('status').textContent,
    ]).toEqual(['Starting · 1', 'Pick meGetting a person ready…Cancel']);
    await act(async () => client.release('starts'));
  });

  it('says when there is nothing to do', () => {
    // Act
    renderWithOffice(<TasksPage />, { ...route, snapshot: aSnapshot() });

    // Assert
    expect(screen.getByText('No open tasks on this floor.')).toBeInTheDocument();
  });

  it('starts a new task on the floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<TasksPage />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'New task' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'New task' })).toBeInTheDocument();
  });

  it('goes home without floors', () => {
    // Act
    renderWithOffice(<TasksPage />, { ...route, snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(locationSpy.current).toBe('/');
  });
});
