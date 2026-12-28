import type { Notice } from '@cubo/contract/contract/Notices';
import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { screen, within } from '@testing-library/react';
import { aNotice, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { AttentionCenter, AttentionProvider } from './AttentionCenter';

const EARLIER = '2026-12-11T09:00:00.000Z';
const OLDEST = '2026-12-10T09:00:00.000Z';

const NOTICES: readonly Notice[] = [
  aNotice(
    { kind: 'hired', staffId: 'staff-1', name: 'Ada', agentTypeId: 'software-engineer' },
    { id: 'n-hired' },
  ),
  aNotice(
    { kind: 'released', name: 'Bob', agentTypeId: 'software-engineer' },
    { id: 'n-left', at: EARLIER },
  ),
  aNotice(
    { kind: 'hired', staffId: 'gone', name: 'Dee', agentTypeId: 'software-engineer' },
    { id: 'n-dee', at: EARLIER },
  ),
  aNotice(
    {
      kind: 'taskOutcome',
      taskId: 'gone',
      title: 'Docs',
      outcome: 'queued',
      agentTypeId: 'software-engineer',
    },
    { id: 'n-queued', read: true, at: EARLIER },
  ),
  aNotice(
    {
      kind: 'taskOutcome',
      taskId: 'gone',
      title: 'Docs',
      outcome: 'hired',
      name: 'Cy',
      agentTypeId: 'software-engineer',
    },
    { id: 'n-auto', read: true, at: OLDEST },
  ),
  aNotice({ kind: 'health', event: 'recovered', count: 2 }, { id: 'n-health' }),
  aNotice(
    { kind: 'taskFailed', taskId: 'gone', title: 'Fix', message: 'It broke.' },
    { id: 'n-failed', read: true },
  ),
];

function render(overrides: Partial<OfficeSnapshot> = {}) {
  return renderWithOffice(
    <AttentionProvider>
      <AttentionCenter />
    </AttentionProvider>,
    { snapshot: aSnapshot(overrides) },
  );
}

const titles = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent);

describe('AttentionCenter', () => {
  it('says on the bell when nothing waits for you', () => {
    // Act
    render();

    // Assert
    const bell = screen.getByRole('button', { name: 'Attention: nothing waits for you' });
    expect({ text: bell.textContent, warning: bell.className.includes('text-warning') }).toEqual({
      text: '',
      warning: false,
    });
  });

  it('counts the decisions on the bell, in red when a task failed', () => {
    // Arrange
    const waiting = aTask({ status: 'idle', needsReply: [{ text: 'Docs?', options: [] }] });
    const failed = Array.from({ length: 100 }, (_, n) =>
      aTask({ id: `failed-${n}`, status: 'failed' }),
    );

    // Act
    const { unmount } = render({ tasks: [waiting] });
    const one = screen.getByRole('button', { name: 'Attention: 1 decision waiting' });
    const calm = [one.textContent, one.className.includes('text-warning')];
    unmount();
    render({ tasks: failed });
    const many = screen.getByRole('button', { name: 'Attention: 100 decisions waiting' });

    // Assert
    expect({ calm, many: [many.textContent, many.className.includes('text-destructive')] }).toEqual(
      {
        calm: ['1', true],
        many: ['99+', true],
      },
    );
  });

  it('leaves unread notices off the bell, while the Updates tab still counts them', async () => {
    // Arrange
    const updates = [
      aNotice(
        { kind: 'told', taskId: 'gone', title: 'Ship', action: 'push', actionKind: 'commit' },
        { id: 'n-told' },
      ),
      aNotice(
        {
          kind: 'playbook',
          event: 'yourStep',
          taskId: 'gone',
          title: 'Ship',
          playbook: 'Release',
          step: 'Sign off',
        },
        { id: 'n-step' },
      ),
    ];
    const asking = aTask({ status: 'idle', needsReply: [{ text: 'Docs?', options: [] }] });
    const { user } = render({ tasks: [asking], notices: updates });
    const bell = screen.getByRole('button', { name: /^Attention/ });

    // Act
    await user.click(bell);
    const sheet = await screen.findByRole('dialog', { name: 'Attention' });

    // Assert
    expect({
      label: bell.getAttribute('aria-label'),
      badge: bell.querySelector('span')?.textContent,
      updates: within(sheet).getByRole('radio', { name: /^Updates/ }).textContent,
    }).toEqual({ label: 'Attention: 1 decision waiting', badge: '1', updates: 'Updates2' });
  });

  it('lists a notice of a kind this console does not know, instead of breaking', async () => {
    // Arrange
    const future: Notice = JSON.parse(
      `{"kind":"fromANewerOffice","id":"n-new","at":"${EARLIER}","read":false}`,
    );
    const { user } = render({ notices: [future] });

    // Act
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Attention' });
    await user.click(within(sheet).getByRole('radio', { name: /^Updates/ }));

    // Assert
    expect(titles(within(sheet).getByRole('list', { name: 'Updates' }))).toEqual([
      'The office has news this page cannot show yet.',
    ]);
  });

  it('shows a task’s went-ahead reports as one update with how many it holds, off the bell', async () => {
    // Arrange
    const merged = aNotice(
      {
        kind: 'told',
        taskId: 'gone',
        title: 'Ship',
        staffId: 'staff-1',
        action: 'git push',
        actionKind: 'commit',
        count: 3,
      },
      { id: 'n-told' },
    );
    const { user } = render({ notices: [merged] });
    const bell = screen.getByRole('button', { name: /^Attention/ });

    // Act
    await user.click(bell);
    const sheet = await screen.findByRole('dialog', { name: 'Attention' });
    await user.click(within(sheet).getByRole('radio', { name: /^Updates/ }));

    // Assert
    expect({
      label: bell.getAttribute('aria-label'),
      updates: within(sheet).getByRole('radio', { name: /^Updates/ }).textContent,
      shown: titles(within(sheet).getByRole('list', { name: 'Updates' })),
    }).toEqual({
      label: 'Attention: nothing waits for you',
      updates: 'Updates1',
      shown: ['Ada went ahead 3 times; latest: git push'],
    });
  });

  it('stays quiet with only unread notices', () => {
    // Act
    render({ notices: NOTICES });

    // Assert
    const bell = screen.getByRole('button', { name: 'Attention: nothing waits for you' });
    expect(bell.querySelector('span')).toBeNull();
  });

  it('opens on what to decide whenever something waits, with how much each section holds', async () => {
    // Arrange
    const { user } = render({ notices: NOTICES, tasks: [aTask({ status: 'failed' })] });
    const bell = screen.getByRole('button', { name: /^Attention/ });
    await user.click(bell);
    await user.click(screen.getByRole('radio', { name: /^Updates/ }));
    await user.keyboard('{Escape}');

    // Act
    await user.click(bell);
    const sheet = await screen.findByRole('dialog', { name: 'Attention' });

    // Assert
    expect({
      tabs: within(sheet)
        .getAllByRole('radio')
        .map((tab) => [tab.textContent, tab.getAttribute('aria-checked')]),
      queue: within(sheet).getByRole('list', { name: 'Decisions, the newest first' }),
    }).toEqual({
      tabs: [
        ['Decide1', 'true'],
        ['Updates3', 'false'],
        ['Health1', 'false'],
      ],
      queue: expect.anything(),
    });
  });

  it('works out the work ready for review only while the sheet shows what to decide', async () => {
    // Arrange
    const attention = new Attention(
      new OfficeSelectors(new TaskStates()),
      new Review(new TaskStates()),
      new SentenceRules(new OfficeSelectors(new TaskStates())),
    );
    const ready = vi.spyOn(attention, 'readyForReview');
    const { user } = renderWithOffice(
      <AttentionProvider>
        <AttentionCenter />
      </AttentionProvider>,
      {
        snapshot: aSnapshot({ tasks: [aTask({ status: 'failed' })] }),
        overrides: [{ type: Attention, instance: attention }],
      },
    );
    const whileClosed = ready.mock.calls.length;

    // Act
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    await screen.findByRole('dialog', { name: 'Attention' });

    // Assert
    expect({ whileClosed, whileOpen: ready.mock.calls.length > 0 }).toEqual({
      whileClosed: 0,
      whileOpen: true,
    });
  });

  it('lists the updates unread first, the most urgent on top, and reads or clears them', async () => {
    // Arrange
    const { user, client } = render({ notices: NOTICES });
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Attention' });

    // Act
    await user.click(within(sheet).getByRole('radio', { name: /^Updates/ }));
    const list = within(sheet).getByRole('list', { name: 'Updates' });
    const shown = titles(list);
    const tag = within(list).getByText('auto-hired');
    await user.click(within(sheet).getByRole('button', { name: 'Mark all as read' }));
    await user.click(within(sheet).getByRole('button', { name: 'Clear read' }));
    await user.click(within(list).getAllByRole('button', { name: 'Mark as read' })[0]!);

    // Assert
    expect({ shown, tag, commands: client.commands }).toEqual({
      shown: [
        'Bob left the office',
        'Ada joined as Software Engineer',
        'Dee joined as Software Engineer',
        'Task queued',
        'Cy was hired automatically',
      ],
      tag: expect.anything(),
      commands: [
        { name: 'notices.markRead', input: { ids: ['n-hired', 'n-left', 'n-dee'] } },
        { name: 'notices.clearRead', input: {} },
        { name: 'notices.markRead', input: { ids: ['n-left'] } },
      ],
    });
  });

  it('opens what an update is about, reading it and closing the center', async () => {
    // Arrange
    const { user, client } = render({ notices: NOTICES });
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    await user.click(screen.getByRole('radio', { name: /^Updates/ }));

    // Act
    await user.click(screen.getAllByRole('button', { name: 'Open' })[0]!);

    // Assert
    expect({
      sheet: screen.queryByRole('dialog'),
      location: locationSpy.current,
      commands: client.commands,
    }).toEqual({
      sheet: null,
      location: '/?person=staff-1',
      commands: [{ name: 'notices.markRead', input: { ids: ['n-hired'] } }],
    });
  });

  it('opens the floor’s spec from a notice of what accepted work changed in it', async () => {
    // Arrange
    const notice = aNotice(
      {
        kind: 'specApplied',
        taskId: 'task-1',
        title: 'Send receipts',
        floorId: 'floor-1',
        applied: ['Receipt'],
        skipped: [],
        more: 0,
      },
      { id: 'n-spec' },
    );
    const { user, client } = render({ notices: [notice] });
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    await user.click(screen.getByRole('radio', { name: /^Updates/ }));

    // Act
    await user.click(screen.getByRole('link', { name: 'Open the spec' }));

    // Assert
    expect({
      sheet: screen.queryByRole('dialog'),
      location: locationSpy.current,
      commands: client.commands,
    }).toEqual({
      sheet: null,
      location: '/floors/floor-1/rules?rules=spec',
      commands: [{ name: 'notices.markRead', input: { ids: ['n-spec'] } }],
    });
  });

  it('keeps the office’s own health apart, and stays on a section pressed again', async () => {
    // Arrange
    const { user } = render({ notices: NOTICES });
    await user.click(screen.getByRole('button', { name: /^Attention/ }));
    const health = screen.getByRole('radio', { name: /^Health/ });

    // Act
    await user.click(health);
    await user.click(health);

    // Assert
    expect(titles(screen.getByRole('list', { name: 'Health' }))).toEqual([
      'The office restarted: 2 tasks were stopped',
      '“Fix” failed',
    ]);
  });

  it('says when there are no updates and the office is well', async () => {
    // Arrange
    const { user } = render();
    await user.click(screen.getByRole('button', { name: /^Attention/ }));

    // Act
    await user.click(screen.getByRole('radio', { name: 'Updates' }));
    const updates = screen.getByText(/^No updates yet/).textContent;
    const disabled = screen
      .getByRole('button', { name: 'Mark all as read' })
      .hasAttribute('disabled');
    await user.click(screen.getByRole('radio', { name: 'Health' }));

    // Assert
    expect({ updates, disabled, health: screen.getByText(/^All well/).textContent }).toEqual({
      updates: 'No updates yet. What the office tells you lands here, so nothing is lost.',
      disabled: true,
      health: 'All well. When the office recovers from a problem, it says so here.',
    });
  });

  it('opens only where the office provides a place for it', async () => {
    // Arrange
    const { user } = renderWithOffice(<AttentionCenter />);

    // Act
    await user.click(screen.getByRole('button', { name: /^Attention/ }));

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
