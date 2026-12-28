import type { TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  aNotice,
  aRule,
  aSnapshot,
  aTask,
  aToolProposal,
  aUsageReport,
} from '../../../../test/fixtures';
import { LEFT_AT_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import i18n from '../../i18n/i18n';
import { CatchUpDialog } from './CatchUpDialog';

const RECENT = new Date(Date.now() - 60_000).toISOString();
const LONG_AGO = '2020-01-01T00:00:00.000Z';
const REQUEST = { id: 'p', title: 'Run npm test', options: [], requestedAt: RECENT };
const PLAYBOOK: TaskPlaybook = {
  playbookId: 'bug-fix',
  title: 'Bug fix',
  steps: [{ title: 'Approve', who: { kind: 'you' }, instructions: '' }],
  step: 0,
  sentBack: 0,
  maxSendBacks: 1,
  state: 'yourStep',
  done: [],
  touches: 0,
};

const SNAPSHOT = aSnapshot({
  floors: [aFloor(), aFloor({ id: 'floor-2', name: 'finance' })],
  tasks: [
    aTask({ id: 'asks', title: 'Ask task', status: 'waiting', pendingPermission: REQUEST }),
    aTask({ id: 'asks-2', title: 'Ask again', status: 'waiting', pendingPermission: REQUEST }),
    aTask({
      id: 'question',
      title: 'Pick a name',
      status: 'idle',
      needsReply: [{ text: '?', options: [] }],
    }),
    aTask({
      id: 'packet',
      title: 'VAT fix',
      status: 'idle',
      review: { since: RECENT, summary: 'Done', checks: [] },
    }),
    aTask({ id: 'step', title: 'Login bug', status: 'idle', playbook: PLAYBOOK }),
    aTask({
      id: 'stuck',
      title: 'Build',
      status: 'idle',
      playbook: { ...PLAYBOOK, state: 'blocked' },
    }),
    aTask({
      id: 'brief',
      title: 'Market brief',
      floorId: 'floor-2',
      status: 'closed',
      outcome: 'delivered',
      closedAt: RECENT,
    }),
    aTask({ id: 'broke', title: 'Export', status: 'failed', updatedAt: RECENT }),
    aTask({
      id: 'loop',
      title: 'Watch issues',
      status: 'idle',
      repeat: {
        instruction: 'Look',
        everySeconds: 600,
        paused: false,
        runs: 3,
        rounds: [
          { at: RECENT, outcome: 'worked', tokens: 1200 },
          { at: RECENT, outcome: 'quiet' },
        ],
      },
    }),
    aTask({
      id: 'quiet-loop',
      title: 'Watch docs',
      status: 'idle',
      repeat: {
        instruction: 'Look',
        everySeconds: 600,
        paused: false,
        runs: 1,
        rounds: [{ at: RECENT, outcome: 'quiet' }],
      },
    }),
  ],
  rules: [
    aRule({ id: 'proposed', title: 'Keep it small', suggested: true }),
    aRule({ id: 'gone', suggested: true, floorId: 'floor-2', title: 'Finance tone' }),
  ],
  notices: [
    aNotice({ kind: 'health', event: 'recovered', count: 2 }, { id: 'restart', at: RECENT }),
  ],
});

function renderCatchUp(
  range: 'left' | 'hours' | 'day' = 'left',
  snapshot = SNAPSHOT,
  client = new FakeOfficeClient(),
) {
  return { ...renderWithOffice(<CatchUpDialog range={range} />, { snapshot, client }), client };
}

const linesOf = (name: string) =>
  within(screen.getByRole('region', { name }))
    .queryAllByRole('listitem')
    .map((item) => item.textContent);

describe('CatchUpDialog', () => {
  beforeEach(() => localStorage.setItem(LEFT_AT_KEY, LONG_AGO));

  it('says what waits for you, what ended, the automations’ rounds, the problems and the tokens since you left', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.usageResult = Ok(
      aUsageReport({ history: [{ start: '2026-12-10', tokens: 3000 }], average: 2000 }),
    );

    // Act
    renderCatchUp('left', SNAPSHOT, client);

    // Assert
    expect({
      title: screen.getByRole('heading', { name: 'What happened since you left' }).textContent,
      waiting: linesOf('Waiting for you'),
      ended: linesOf('Ended'),
      loops: linesOf('Automations'),
      problems: linesOf('Problems'),
      tokens: await screen.findByText(/a usual day takes/),
      request: client.usageRequests,
    }).toEqual({
      title: 'What happened since you left',
      waiting: [
        'Run npm test: 2 people ask',
        'Pick a name asks you a question',
        'Rule proposed: Keep it small',
        'Rule proposed: Finance tone',
        'VAT fix is ready for review',
        'Login bug is at your step of Bug fix',
        'Build is stuck at a gate of Bug fix',
      ],
      ended: ['Market briefdelivered'],
      loops: [
        'Watch docs: 0 with work, 1 quiet, 0 missed',
        'Watch issues: 1 with work, 1 quiet, 0 missed1.2K tokens',
      ],
      problems: ['Export failed', 'The office restarted and stopped 2 tasks'],
      tokens: expect.objectContaining({
        textContent: '3K tokens since that day; a usual day takes 2K.',
      }),
      request: [{ period: 'week', by: 'day' }],
    });
  });

  it.each([
    ['en', 'Waiting for you', 'echo… (cut: 5 more characters): one person asks'],
    ['pt-PT', 'À sua espera', 'echo… (cortado: mais 5 caracteres): uma pessoa pede'],
  ])('says in %s how much of a request’s title was cut', async (language, region, line) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          status: 'waiting',
          pendingPermission: { ...REQUEST, title: 'echo', titleCut: 5 },
        }),
      ],
    });

    // Act
    renderCatchUp('left', snapshot);
    await settle();
    const lines = linesOf(region);
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(lines).toEqual([line]);
  });

  it('marks the line breaks of a request’s title in its one line', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ status: 'waiting', pendingPermission: { ...REQUEST, title: 'cd app\nnpm test' } }),
      ],
    });

    // Act
    renderCatchUp('left', snapshot);
    await settle();

    // Assert
    expect(linesOf('Waiting for you')).toEqual(['cd app ⏎ npm test: one person asks']);
  });

  it('says an agent proposes a change to an automation, which waits for you', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ id: 'loop', title: 'Watch the inbox' })],
      eventTriggerProposals: [
        {
          id: 'p1',
          taskId: 'loop',
          kind: 'change',
          runs: { instruction: 'New', everySeconds: 3600 },
          requestedAt: RECENT,
        },
      ],
    });

    // Act
    renderCatchUp('left', snapshot);
    await settle();

    // Assert
    expect(linesOf('Waiting for you')).toEqual([expect.stringContaining('Watch the inbox')]);
  });

  it('opens what a line names and closes', async () => {
    // Arrange
    const { user } = renderCatchUp();
    const go = async (text: string) => {
      await user.click(screen.getByRole('button', { name: text }));
      return locationSpy.current;
    };

    // Act
    const opened = [
      await go('Run npm test: 2 people ask'),
      await go('Pick a name asks you a question'),
      await go('Rule proposed: Keep it small'),
      await go('Rule proposed: Finance tone'),
      await go('VAT fix is ready for review'),
      await go('Login bug is at your step of Bug fix'),
      await go('Market brief'),
      await go('Watch issues: 1 with work, 1 quiet, 0 missed'),
      await go('Export failed'),
    ];

    // Assert
    expect({ opened, restart: screen.queryByRole('button', { name: /restarted/ }) }).toEqual({
      opened: [
        '/floors/floor-1/tasks/asks',
        '/floors/floor-1/tasks/question',
        '/library?tab=rules',
        '/library?tab=rules',
        '/review?packet=packet',
        '/floors/floor-1/tasks/step',
        '/floors/floor-2/tasks/brief',
        '/floors/floor-1/tasks?view=automations',
        '/floors/floor-1/tasks/broke',
      ],
      restart: null,
    });
  });

  it('narrows to one floor, asking for that floor’s tokens, and looks back further or less', async () => {
    // Arrange
    const { user, client } = renderCatchUp();

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Floor' }), 'floor-2');
    const ended = linesOf('Ended');
    await user.click(screen.getByRole('radio', { name: '4 hours' }));
    await user.click(screen.getByRole('radio', { name: '4 hours' }));
    const title = screen.getByRole('heading', { level: 2 }).textContent;

    // Assert
    expect({
      ended,
      title,
      requests: client.usageRequests,
      waiting: linesOf('Waiting for you'),
    }).toEqual({
      ended: ['Market briefdelivered'],
      title: 'What happened in the last 4 hours',
      requests: [
        { period: 'week', by: 'day' },
        { period: 'week', by: 'day', floorId: 'floor-2' },
      ],
      waiting: ['Rule proposed: Keep it small', 'Rule proposed: Finance tone'],
    });
  });

  it('writes a proposed rule’s title out, on one line', async () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [],
      tasks: [],
      rules: [aRule({ suggested: true, title: 'Keep\nit\u202E small' })],
    });

    // Act
    renderCatchUp('day', snapshot);
    await settle();

    // Assert
    expect(screen.getByText(/Rule proposed/).textContent).toBe(
      'Rule proposed: Keep ⏎ it\\u202e small',
    );
  });

  it('says when the stretch was quiet, counts the tokens, and leaves out rules with no floor to open', async () => {
    // Arrange
    const quiet = aSnapshot({ floors: [], tasks: [], rules: [], notices: [] });
    const withRule = aSnapshot({
      floors: [],
      tasks: [],
      rules: [aRule({ suggested: true, title: 'Small' })],
    });

    // Act
    const { unmount } = renderCatchUp('day', quiet);
    const loading = screen.getByText('Counting the tokens…').textContent;
    const said = screen.getByText(/A quiet stretch/).textContent;
    await within(screen.getByRole('region', { name: 'Tokens' })).findByText('Nothing.');
    const tokens = screen.getAllByText('Nothing.');
    unmount();
    renderCatchUp('day', withRule);

    await settle();

    // Assert
    expect({
      loading,
      said,
      nothing: tokens.length,
      floorPicker: screen.queryByRole('combobox'),
      rule: screen.queryByRole('button', { name: 'Rule proposed: Small' }),
      ruleText: screen.getByText('Rule proposed: Small').textContent,
    }).toEqual({
      loading: 'Counting the tokens…',
      said: 'A quiet stretch: nothing waits for you and nothing ended.',
      nothing: 5,
      floorPicker: null,
      rule: null,
      ruleText: 'Rule proposed: Small',
    });
  });

  it('lists a waiting tool proposal, opening the task that asked when there is one', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ id: 'task-1' })],
      toolProposals: [
        aToolProposal({ id: 'asked', tool: 'jq' }),
        aToolProposal({ id: 'gone', tool: 'git', taskIds: ['closed-long-ago'] }),
      ],
    });

    // Act
    const { user } = renderCatchUp('day', snapshot);
    await user.click(screen.getByRole('button', { name: 'An agent asks to install jq' }));

    // Assert
    expect({
      location: locationSpy.current,
      gone: screen.queryByRole('button', { name: 'An agent asks to install git' }),
    }).toEqual({ location: '/floors/floor-1/tasks/task-1', gone: null });
  });

  afterEach(() => act(() => i18n.changeLanguage('en')));

  it.each([
    ['en', 'The install of jq did not finish'],
    ['pt-PT', 'A instalação de jq não foi concluída'],
  ])('says a failed install failed (%s)', async (language, text) => {
    // Arrange
    await act(() => i18n.changeLanguage(language));
    const snapshot = aSnapshot({
      tasks: [aTask({ id: 'task-1' })],
      toolProposals: [aToolProposal({ tool: 'jq', state: 'failed' })],
    });

    // Act
    renderCatchUp('day', snapshot);
    await settle();

    // Assert
    expect(screen.getByRole('button', { name: text })).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    // Arrange
    const { user } = renderCatchUp();

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect(locationSpy.current).toBe('/');
  });

  it('drops a count of tokens that comes back once the dialog is gone', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    let answer: (report: ReturnType<typeof aUsageReport>) => void = () => undefined;
    client.usage = () =>
      new Promise((resolve) => {
        answer = (report) => resolve(Ok(report));
      });
    const { unmount } = renderCatchUp('left', SNAPSHOT, client);

    // Act
    unmount();
    answer(aUsageReport());
    await Promise.resolve();

    // Assert
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
