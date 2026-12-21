import type { UsageReportView } from '@cubo/contract/contract/Usage';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aPerson, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { ROWS_PER_PAGE, UsagePage } from './UsagePage';

function aReport(overrides: Partial<UsageReportView> = {}): UsageReportView {
  return {
    period: 'week',
    by: 'day',
    from: '2026-12-06',
    to: '2026-12-12',
    total: 1_500_000,
    previousTotal: 1_000_000,
    input: 300_000,
    output: 200_000,
    cachedRead: 600_000,
    cachedWrite: 100_000,
    cacheHitRate: 0.6,
    resent: 250_000,
    compactions: 0,
    freed: 0,
    delivered: { count: 2, tokens: 800_000, perTask: 400_000 },
    history: [
      { start: '2026-12-06', tokens: 0 },
      { start: '2026-12-07', tokens: 500_000, cacheHitRate: 0.75 },
      { start: '2026-12-08', tokens: 1_000_000 },
    ],
    average: 400_000,
    tasks: [
      {
        taskId: 'task-1',
        title: 'Fix the VAT rounding',
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        tokens: 900_000,
        cacheHitRate: 0.8,
        usual: 200_000,
        unusual: true,
      },
      {
        taskId: 'task-2',
        title: 'Odd one',
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        tokens: 50_000,
        unusual: true,
      },
      {
        taskId: 'task-3',
        title: 'Quiet',
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        tokens: 20_000,
        unusual: false,
      },
    ],
    people: [
      { staffId: 'staff-1', tokens: 900_000, cacheHitRate: 0.8 },
      { staffId: 'gone', tokens: 70_000 },
    ],
    types: [
      { agentTypeId: 'software-engineer', tokens: 900_000, cacheHitRate: 0.8 },
      { agentTypeId: 'retired', tokens: 70_000 },
    ],
    sources: [
      { kind: 'task', tokens: 1_400_000, cacheHitRate: 0.6 },
      { kind: 'automation', tokens: 300_000 },
      { kind: 'app', tokens: 120_000 },
      { kind: 'chat', tokens: 100_000 },
    ],
    harnesses: [
      { harnessId: 'claude-code', tokens: 1_200_000 },
      { harnessId: 'gone-harness', tokens: 200_000 },
      { tokens: 100_000 },
    ],
    models: [
      { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus', tokens: 900_000 },
      { harnessId: 'claude-code', modelId: 'sonnet', tokens: 200_000 },
      { harnessId: 'claude-code', tokens: 100_000 },
      { harnessId: 'gone-harness', modelId: 'x', tokens: 90_000 },
      { tokens: 100_000 },
    ],
    filters: {
      harnesses: ['claude-code', 'gemini'],
      models: [
        { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' },
        { harnessId: 'claude-code', modelId: 'sonnet' },
        { harnessId: 'gemini', modelId: 'flash' },
      ],
    },
    ...overrides,
  };
}

function clientWith(report: UsageReportView): FakeOfficeClient {
  const client = new FakeOfficeClient();
  client.usageResult = Ok(report);
  return client;
}

function renderUsage(client: FakeOfficeClient, route = '/usage') {
  return renderWithOffice(<UsagePage />, {
    client,
    route,
    snapshot: aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
      staff: [aPerson()],
    }),
  });
}

describe('UsagePage', () => {
  it('shows the week’s tokens against the week before, with the history and all that used them', async () => {
    // Arrange
    const client = clientWith(aReport());

    // Act
    renderUsage(client);

    // Assert
    await screen.findByRole('region', { name: 'Tokens by day' });
    const text = (name: string) =>
      within(screen.getByRole('region', { name })).getAllByRole('listitem');
    expect({
      request: client.usageRequests,
      stats: screen.getAllByRole('definition').map((each) => each.textContent),
      bars: within(screen.getByRole('list', { name: 'Tokens by day' }))
        .getAllByRole('button')
        .map((bar) => bar.getAttribute('aria-label')),
      average: screen.getByText('Your average 400K'),
      tasks: text('Tasks').map((item) => item.textContent),
      link: screen.getByRole('link', { name: 'Fix the VAT rounding' }).getAttribute('href'),
      people: text('People').map((item) => item.textContent),
      types: text('Agent types').map((item) => item.textContent),
      sources: text('What used them').map((item) => item.textContent),
    }).toEqual({
      request: [{ period: 'week', by: 'day' }],
      stats: [
        '1.5M',
        '50% more than the week before',
        '400K',
        '2 tasks delivered',
        '60%',
        'Of 1M input tokens',
        '250K',
        'Input sent again in full on later turns',
        '0',
        '0 of context freed',
      ],
      bars: [
        'Dec 6: 0 tokens',
        'Dec 7: 500K tokens, 75% of the input from cache',
        'Dec 8: 1M tokens',
      ],
      average: expect.anything(),
      tasks: [
        'Fix the VAT rounding900K80% of its input was read from the prompt cache80% cachedFar more than usual (about 200K)',
        'Odd one50KFar more than usual (about 0)',
        'Quiet20K',
      ],
      link: '/floors/floor-1/tasks/task-1',
      people: [
        'Ada900K80% of its input was read from the prompt cache80% cached',
        'Someone who left70K',
      ],
      types: [
        'Software Engineer900K80% of its input was read from the prompt cache80% cached',
        'retired70K',
      ],
      sources: [
        'Tasks1.4M60% of its input was read from the prompt cache60% cached',
        'Automations300K',
        'Apps120K',
        'Chats100K',
      ],
    });
  });

  it('shows how often Cubo compacted a context and what it freed, in all and on each row, in English and Portuguese', async () => {
    // Arrange
    const compacted = { compactions: 3, freed: 460_000 };
    const client = clientWith(
      aReport({
        ...compacted,
        tasks: [
          {
            taskId: 'task-1',
            title: 'Fix it',
            floorId: 'floor-1',
            agentTypeId: 'software-engineer',
            tokens: 9,
            unusual: false,
            ...compacted,
          },
        ],
        people: [{ staffId: 'staff-1', tokens: 9, compactions: 1 }],
      }),
    );
    renderUsage(client);
    await screen.findByRole('region', { name: 'Tokens by day' });
    const read = () => ({
      stat: screen
        .getAllByRole('definition')
        .map((each) => each.textContent)
        .slice(-2),
      task: within(
        screen.getAllByRole('listitem').find((item) => item.textContent?.startsWith('Fix it'))!,
      ).getByTestId('compacted').textContent,
      person: within(
        screen.getAllByRole('listitem').find((item) => item.textContent?.startsWith('Ada'))!,
      ).getByTestId('compacted').textContent,
    });
    const english = read();

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Assert
    expect({ english, portuguese: read() }).toEqual({
      english: {
        stat: ['3', '460K of context freed'],
        task: '3 compactions · 460K freed',
        person: '1 compaction',
      },
      portuguese: {
        stat: ['3', '460\u00a0mil de contexto libertado'],
        task: '3 compactações · 460\u00a0mil libertados',
        person: '1 compactação',
      },
    });
  });

  it('pages a long ranked list a page at a time', async () => {
    // Arrange
    const tasks = Array.from({ length: ROWS_PER_PAGE + 2 }, (_, index) => ({
      taskId: `t-${index}`,
      title: `Task ${index}`,
      floorId: 'floor-1',
      agentTypeId: 'software-engineer',
      tokens: (ROWS_PER_PAGE + 2 - index) * 10_000,
      unusual: false,
    }));
    const { user } = renderUsage(clientWith(aReport({ tasks })));
    const region = await screen.findByRole('region', { name: 'Tasks' });
    const titles = () =>
      within(region)
        .getAllByRole('listitem')
        .map((item) => within(item).getByRole('link').textContent);

    // Act
    const first = titles();
    await user.click(within(region).getByRole('button', { name: 'Next' }));
    const second = titles();
    await user.click(within(region).getByRole('button', { name: 'Previous' }));
    const back = titles();

    // Assert
    expect({ first: first.length, second, back: back.length }).toEqual({
      first: ROWS_PER_PAGE,
      second: ['Task 8', 'Task 9'],
      back: ROWS_PER_PAGE,
    });
  });

  it('reads the same history as a table', async () => {
    // Arrange
    const { user } = renderUsage(clientWith(aReport()));

    // Act
    await user.click(await screen.findByRole('button', { name: 'Table' }));
    const rows = screen.getAllByRole('row').map((row) => row.textContent);
    await user.click(screen.getByRole('button', { name: 'Chart' }));

    // Assert
    expect({ rows, chart: screen.getByRole('list', { name: 'Tokens by day' }) }).toEqual({
      rows: ['FromTokensFrom cache', 'Dec 60—', 'Dec 7500K75%', 'Dec 81M—'],
      chart: expect.anything(),
    });
  });

  it('asks again for another period, how to group it, and one floor', async () => {
    // Arrange
    const client = clientWith(aReport());
    const { user } = renderUsage(client);
    await screen.findByRole('region', { name: 'Tokens by day' });

    // Act
    await user.click(screen.getByRole('radio', { name: 'Year' }));
    await user.click(screen.getByRole('radio', { name: 'Year' }));
    await user.click(screen.getByRole('radio', { name: 'By month' }));
    await user.click(screen.getByRole('radio', { name: 'By month' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Floor' }), 'billing');
    const oneFloor = locationSpy.current;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Floor' }), 'All floors');

    // Assert
    expect({ requests: client.usageRequests, oneFloor, all: locationSpy.current }).toEqual({
      requests: [
        { period: 'week', by: 'day' },
        { period: 'year', by: 'week' },
        { period: 'year', by: 'month' },
        { period: 'year', by: 'month', floorId: 'floor-2' },
        { period: 'year', by: 'month' },
      ],
      oneFloor: '/usage?period=year&by=month&floor=floor-2',
      all: '/usage?period=year&by=month',
    });
  });

  it('lists the tokens by harness and by model, with what has no record on its own line', async () => {
    // Arrange
    const client = clientWith(aReport());

    // Act
    renderUsage(client);

    // Assert
    await screen.findByRole('region', { name: 'By harness' });
    const text = (name: string) =>
      within(screen.getByRole('region', { name })).getAllByRole('listitem');
    expect({
      harnesses: text('By harness').map((item) => item.textContent),
      models: text('By model').map((item) => item.textContent),
    }).toEqual({
      harnesses: ['Claude Code1.2M', 'gone-harness200K', 'Not recorded100K'],
      models: [
        'Opus · Claude Code900K',
        'sonnet · Claude Code200K',
        'Claude Code · default model100K',
        'x · gone-harness90K',
        'Not recorded100K',
      ],
    });
  });

  it('asks again for one harness and one model, which sets both, and keeps the choices on the page', async () => {
    // Arrange
    const client = clientWith(aReport());
    const { user } = renderUsage(client);
    await screen.findByRole('region', { name: 'Tokens by day' });

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Harness' }), 'gemini');
    const harness = locationSpy.current;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'flash · gemini');
    const model = locationSpy.current;
    await user.selectOptions(screen.getByRole('combobox', { name: 'Harness' }), 'All harnesses');

    // Assert
    expect({
      requests: client.usageRequests,
      harness,
      model,
      all: locationSpy.current,
    }).toEqual({
      requests: [
        { period: 'week', by: 'day' },
        { period: 'week', by: 'day', harnessId: 'gemini' },
        { period: 'week', by: 'day', harnessId: 'gemini', modelId: 'flash' },
        { period: 'week', by: 'day' },
      ],
      harness: '/usage?harness=gemini',
      model: '/usage?harness=gemini&model=flash',
      all: '/usage',
    });
  });

  it('picks a model on any harness at once, and reads both from the address', async () => {
    // Arrange
    const client = clientWith(aReport());
    const { user } = renderUsage(client, '/usage?harness=claude-code&model=opus');
    await screen.findByRole('region', { name: 'Tokens by day' });

    // Act
    await user.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'All models');
    const harnessKept = locationSpy.current;

    // Assert
    expect({ first: client.usageRequests[0], harnessKept }).toEqual({
      first: { period: 'week', by: 'day', harnessId: 'claude-code', modelId: 'opus' },
      harnessKept: '/usage?harness=claude-code',
    });
  });

  it('keeps a harness from the address that the period has no tokens on among the choices', async () => {
    // Arrange
    const client = clientWith(aReport({ filters: { harnesses: [], models: [] } }));

    // Act
    renderUsage(client, '/usage?harness=old');

    // Assert
    await screen.findByRole('region', { name: 'Tokens by day' });
    expect(screen.getByRole('combobox', { name: 'Harness' })).toHaveValue('old');
  });

  it('falls back to the week by day for a period or grouping it does not know', async () => {
    // Arrange
    const client = clientWith(aReport());

    // Act
    renderUsage(client, '/usage?period=decade&by=month&floor=nope');
    await screen.findByRole('region', { name: 'Tokens by day' });

    // Assert
    expect({
      requests: client.usageRequests,
      bucket: screen.queryByRole('group', { name: 'Group by' }),
    }).toEqual({
      requests: [{ period: 'week', by: 'day' }],
      bucket: null,
    });
  });

  it('says less than before, nothing before, and leaves out what it cannot tell', async () => {
    // Arrange
    const less = aReport({
      previousTotal: 3_000_000,
      cacheHitRate: undefined,
      delivered: { count: 0, tokens: 0 },
    });

    // Act
    const { unmount } = renderUsage(clientWith(less));
    const first = (await screen.findAllByRole('definition')).map((each) => each.textContent);
    unmount();
    renderUsage(clientWith(aReport({ previousTotal: 0, average: 0, history: [] })));
    await screen.findByRole('region', { name: 'Tokens by day' });

    // Assert
    expect({
      first: [first[1], first[2], first[4]],
      nothing: screen.getByText('Nothing recorded the period before'),
      average: screen.queryByText(/Your average/),
    }).toEqual({
      first: ['50% less than the week before', '—', '—'],
      nothing: expect.anything(),
      average: null,
    });
  });

  it('says when a list has nothing in the period', async () => {
    // Act
    renderUsage(clientWith(aReport({ people: [] })));

    // Assert
    expect(
      within(await screen.findByRole('region', { name: 'People' })).getByText(
        'Nothing in this period.',
      ),
    ).toBeInTheDocument();
  });

  it('says so when nothing was recorded, when it cannot read the usage, and while it loads', async () => {
    // Arrange
    const failing = new FakeOfficeClient();
    failing.usageResult = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    const held = new FakeOfficeClient();
    held.usage = () => new Promise(() => undefined);

    // Act
    const empty = renderUsage(clientWith(aReport({ total: 0, average: 0 })));
    const nothing = await screen.findByText(/No tokens recorded yet/);
    empty.unmount();
    const failed = renderUsage(failing);
    const refused = await screen.findByText(/could not be read/);
    failed.unmount();
    renderUsage(held);

    // Assert
    expect({ nothing, refused, loading: screen.getByText('Loading…') }).toEqual({
      nothing: expect.anything(),
      refused: expect.anything(),
      loading: expect.anything(),
    });
  });

  it('drops an answer that arrives after the page closed', async () => {
    // Arrange
    const client = clientWith(aReport());
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    client.usage = async () => {
      await gate;
      return Ok(aReport());
    };
    const { unmount } = renderUsage(client);

    // Act
    unmount();
    release();
    await gate;

    // Assert
    expect(screen.queryByRole('region', { name: 'Tokens by day' })).toBeNull();
  });
});
