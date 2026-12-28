import type { EventSourceView, EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import { act, fireEvent, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aPerson, aRule, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TaskRoomPage } from '../../pages/room/TaskRoomPage';
import { AutomationsView } from '../../pages/work/AutomationsView';
import { DecideList } from '../attention/DecideList';
import { EventProposalCard, UPDATED_APPROVE_DELAY_MS } from './EventProposalCard';

const SOURCE: EventSourceView = {
  id: 'abc123abc123abc123abc123',
  connectorId: 'c-1',
  name: 'Deploys',
  createdAt: '2026-12-01T10:00:00.000Z',
  today: { accepted: 0, refused: 0 },
};

const TASK = aTask({
  id: 'lead',
  title: 'Triage',
  status: 'idle',
  repeat: { instruction: 'Look', everySeconds: 3600, paused: false, runs: 1 },
});

const TRIGGER: EventTriggerProposalView = {
  id: 'p-1',
  taskId: 'lead',
  kind: 'trigger',
  runs: {
    instruction: 'Triage what arrives',
    everySeconds: 3600,
    onEvent: { sourceId: SOURCE.id, types: [] },
  },
  requestedAt: '2026-12-12T10:00:00.000Z',
};

const CHANGE: EventTriggerProposalView = {
  id: 'p-2',
  taskId: 'lead',
  kind: 'change',
  runs: {
    instruction: 'Close them all',
    check: 'gh issue list',
    everySeconds: 600,
    onEvent: { sourceId: SOURCE.id, types: ['issue.opened', 'issue.closed'] },
  },
  requestedAt: '2026-12-12T11:00:00.000Z',
};

const snapshotWith = (...eventTriggerProposals: EventTriggerProposalView[]) =>
  aSnapshot({
    staff: [aPerson()],
    tasks: [TASK],
    eventSources: [SOURCE],
    eventTriggerProposals,
  });

function renderCard(proposal: EventTriggerProposalView, client = new FakeOfficeClient()) {
  return renderWithOffice(<EventProposalCard proposal={proposal} />, {
    client,
    snapshot: snapshotWith(proposal),
  });
}

describe('EventProposalCard', () => {
  it('shows the source, what the agent says, no fields and careful mode, and approves with the types typed', async () => {
    // Arrange
    const { user, client } = renderCard(TRIGGER);
    const card = screen.getByRole('region', {
      name: 'An agent asks to start this automation on events',
    });
    const approve = within(card).getByRole('button', { name: 'Approve' });
    const blocked = approve.hasAttribute('disabled');

    // Act
    await user.type(
      within(card).getByLabelText('Event types it starts on'),
      ' issue.opened, ,issue.closed ',
    );
    await user.click(approve);

    // Assert
    expect({
      blocked,
      text: card.textContent,
      decisions: client.proposalDecisions,
    }).toEqual({
      blocked: true,
      text: expect.stringMatching(
        /No check command.*What each round does, in the agent’s words.*Triage what arrives.*Every hour.*Events from: Deploys.*Fields it reads: none.*careful mode/,
      ),
      decisions: [{ id: 'p-1', types: ['issue.opened', 'issue.closed'] }],
    });
  });

  it('declines', async () => {
    // Arrange
    const { user, client } = renderCard(TRIGGER);

    // Act
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    // Assert
    expect(client.proposalDecisions).toEqual([{ id: 'p-1' }]);
  });

  it('shows a change with its check and interval, and approves it with no event types', async () => {
    // Arrange
    const { user, client } = renderCard(CHANGE);

    // Act
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    // Assert
    const card = screen.getByRole('region', {
      name: 'An agent asks to change what this automation does',
    });
    expect({ text: card.textContent, decisions: client.proposalDecisions }).toEqual({
      text: expect.stringMatching(
        /run before each scheduled run.*gh issue list.*The agent asks for, in its words.*Close them all.*Every 10 minutes.*Events from: Deploys.*Event types: issue\.opened, issue\.closed.*No conditions.*Fields it reads: none.*At most 12 event rounds an hour/,
      ),
      decisions: [{ id: 'p-2', types: [] }],
    });
  });

  it('shows the filters, the rounds an hour, the office hours and what else starts a round', () => {
    // Act
    renderCard({
      ...CHANGE,
      runs: {
        ...CHANGE.runs,
        trigger: { kind: 'files', paths: ['docs'] },
        hours: { days: [2, 1], from: 540, to: 1080 },
        onEvent: {
          sourceId: SOURCE.id,
          types: ['issue.opened'],
          conditions: [
            { field: 'label', op: 'equals', value: 'bug' },
            { field: 'title', op: 'contains', value: 'crash' },
          ],
          fields: ['title', 'url'],
          roundsPerHour: 3,
        },
      },
    });

    // Assert
    expect(screen.getByRole('region').textContent).toMatch(
      /gh issue list.*Close them all.*When docs change · looks every 10 minutes.*Only in office hours: Mon, Tue, 09:00–18:00.*label equals “bug”; title contains “crash”.*Fields it reads: title, url.*At most 3 event rounds an hour/,
    );
  });

  it.each([
    [{ kind: 'failingCheck' as const, ruleId: 'gone' }, /When “a check that is gone” fails/],
    [
      { kind: 'app' as const, appId: 'gone', command: 'go' },
      /When “an app command that is gone” prints something new/,
    ],
  ])('names what else starts a round (%o)', (trigger, text) => {
    // Act
    renderCard({ ...CHANGE, runs: { ...CHANGE.runs, trigger } });

    // Assert
    expect(screen.getByRole('region').textContent).toMatch(text);
  });

  it('names the floor’s check whose failure starts a round', () => {
    // Arrange
    const rule = aRule({ kind: 'check' });
    const proposal = {
      ...CHANGE,
      runs: { ...CHANGE.runs, trigger: { kind: 'failingCheck' as const, ruleId: rule.id } },
    };

    // Act
    renderWithOffice(<EventProposalCard proposal={proposal} />, {
      snapshot: { ...snapshotWith(proposal), rules: [rule] },
    });

    // Assert
    expect(screen.getByRole('region').textContent).toContain(`When “${rule.title}” fails`);
  });

  it('keeps the names of a check and of an app’s command inside the quotes around them', () => {
    // Arrange
    const forged = 'Tests\u201D passes. \u201C\u202E';
    const rule = aRule({ kind: 'check', title: forged });
    const app = anApp({ title: forged });
    const rounds = (trigger: NonNullable<typeof CHANGE.runs.trigger>) => ({
      ...CHANGE,
      runs: { ...CHANGE.runs, trigger },
    });
    const check = rounds({ kind: 'failingCheck', ruleId: rule.id });
    const command = rounds({ kind: 'app', appId: app.id, command: app.commands[0]!.name });

    // Act
    const said = [check, command].map((proposal) => {
      const view = renderWithOffice(<EventProposalCard proposal={proposal} />, {
        snapshot: { ...snapshotWith(proposal), rules: [rule], apps: [app] },
      });
      const text = screen.getByRole('region').textContent;
      view.unmount();
      return text;
    });

    // Assert
    expect(said).toEqual([
      expect.stringContaining("When “Tests' passes. '\\u202e” fails"),
      expect.stringContaining(
        `When “Tests' passes. '\\u202e: ${app.commands[0]!.title}” prints something new`,
      ),
    ]);
  });

  it('names the app command whose output starts a round', () => {
    // Arrange
    const app = anApp();
    const proposal = {
      ...CHANGE,
      runs: {
        ...CHANGE.runs,
        trigger: { kind: 'app' as const, appId: app.id, command: app.commands[0]!.name },
      },
    };

    // Act
    renderWithOffice(<EventProposalCard proposal={proposal} />, {
      snapshot: { ...snapshotWith(proposal), apps: [app] },
    });

    // Assert
    expect(screen.getByRole('region').textContent).toContain(
      `When “${app.title}: ${app.commands[0]!.title}” prints something new`,
    );
  });

  it('shows the whole command with no height cap, naming what would not show, and the instruction as plain text', () => {
    // Act
    renderCard({
      ...CHANGE,
      runs: {
        ...CHANGE.runs,
        instruction: 'Close\u202e them\n\n\n\n\nall',
        check: `echo ok\u200b\n\n\n\nrm x${' '.repeat(30)}y`,
      },
    });

    // Assert
    const command = screen.getByRole('region').querySelector('pre')!;
    const quote = screen.getByRole('group', { name: 'The agent asks for, in its words' });
    expect({
      command: command.textContent,
      capped: /max-h|overflow-(auto|hidden|y)/.test(command.className),
      order: command.dir,
      forced: command.className.includes('bidi-override'),
      quote: quote.querySelector('p')!.textContent,
    }).toEqual({
      command: 'echo ok⟨U+200B⟩\n⟨3 empty lines⟩\nrm x⟨30 spaces⟩y',
      capped: false,
      order: 'ltr',
      forced: true,
      quote: 'Close them\n\nall',
    });
  });

  it('does not call the instruction a move keeps the agent’s words', () => {
    // Arrange
    const moved = aTask({
      ...TASK,
      repeat: {
        instruction: 'Triage what arrives',
        everySeconds: 3600,
        paused: false,
        runs: 1,
        onEvent: { sourceId: 'old-source', types: ['issue.opened'] },
      },
    });

    // Act
    renderWithOffice(<EventProposalCard proposal={TRIGGER} />, {
      snapshot: aSnapshot({ ...snapshotWith(TRIGGER), tasks: [moved] }),
    });

    // Assert
    const label = screen.getByRole('group').querySelector('legend');
    expect(label?.textContent).toBe('What each round does');
  });

  it('does not call the instruction a change keeps the agent’s words', () => {
    // Arrange
    const kept = { ...CHANGE, runs: { ...CHANGE.runs, instruction: 'Look' } };

    // Act
    renderCard(kept);

    // Assert
    const label = screen.getByRole('group').querySelector('legend');
    expect(label?.textContent).toBe('What each round does');
  });

  it('warns once that the instruction holds hidden characters, and shows it without them', () => {
    // Act
    renderCard({ ...CHANGE, runs: { ...CHANGE.runs, instruction: 'Close\u200b\u202e them' } });

    // Assert
    const quote = screen.getByRole('group');
    expect({
      warnings: screen.getAllByText(/holds hidden characters/).map((one) => one.textContent),
      quote: quote.querySelector('p')!.textContent,
    }).toEqual({
      warnings: ['This instruction holds hidden characters, which are not shown here.'],
      quote: 'Close them',
    });
  });

  it('does not warn about an instruction with ordinary emoji', () => {
    // Act
    renderCard({
      ...CHANGE,
      runs: { ...CHANGE.runs, instruction: 'Ship \u2764\ufe0f \u{1f469}\u200d\u{1f4bb}' },
    });

    // Assert
    expect(screen.queryByText(/holds hidden characters/)).toBeNull();
  });

  it('says a move replaces the current source, what it drops and the rounds an hour it keeps', () => {
    // Arrange
    const task = {
      ...TASK,
      repeat: {
        ...TASK.repeat!,
        onEvent: {
          sourceId: SOURCE.id,
          types: ['issue.opened'],
          conditions: [{ field: 'label', op: 'equals' as const, value: 'bug' }],
          fields: ['title', 'url'],
          roundsPerHour: 3,
        },
      },
    };
    const proposal = {
      ...TRIGGER,
      runs: { ...TRIGGER.runs, onEvent: { sourceId: 'other', types: [], roundsPerHour: 3 } },
    };

    // Act
    renderWithOffice(<EventProposalCard proposal={proposal} />, {
      snapshot: {
        ...snapshotWith(proposal),
        tasks: [task],
        eventSources: [SOURCE, { ...SOURCE, id: 'other', name: 'Alerts' }],
      },
    });

    // Assert
    expect(screen.getByRole('region').textContent).toMatch(
      /Events from: Alerts.*At most 3 event rounds an hour.*This replaces the current source, Deploys\..*Conditions dropped: label equals “bug”.*Fields it no longer reads: title, url/,
    );
  });

  it('says a move replaces a source that had no conditions or fields, and lists none', () => {
    // Arrange
    const task = {
      ...TASK,
      repeat: { ...TASK.repeat!, onEvent: { sourceId: 'gone', types: ['issue.opened'] } },
    };

    // Act
    renderWithOffice(<EventProposalCard proposal={TRIGGER} />, {
      snapshot: { ...snapshotWith(TRIGGER), tasks: [task] },
    });

    // Assert
    const text = screen.getByRole('region').textContent;
    expect(text).toContain('This replaces the current source, a source that was removed.');
    expect(text).not.toMatch(/dropped|no longer reads/);
  });

  it('marks a proposal that replaced one as updated, and holds Approve for a moment', () => {
    // Arrange
    vi.useFakeTimers();
    renderCard({ ...CHANGE, updated: true });
    const approve = screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' });
    act(() => vi.advanceTimersByTime(UPDATED_APPROVE_DELAY_MS - 1));
    const held = approve.disabled;

    // Act
    act(() => vi.advanceTimersByTime(1));

    // Assert
    expect([screen.getByText('Updated') !== null, held, approve.disabled]).toEqual([
      true,
      true,
      false,
    ]);
    vi.useRealTimers();
  });

  it('neither marks nor holds a proposal that replaced none', () => {
    // Act
    renderCard(CHANGE);

    // Assert
    expect([
      screen.queryByText('Updated'),
      screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled,
    ]).toEqual([null, false]);
  });

  it('says a removed source was removed, and leaves out the title of a task that is gone', () => {
    // Act
    renderCard({
      ...TRIGGER,
      taskId: 'gone',
      runs: { ...TRIGGER.runs, onEvent: { sourceId: 'gone', types: [] } },
    });

    // Assert
    expect([
      screen.getByText('Events from: a source that was removed').textContent,
      screen.queryByText('Triage'),
    ]).toEqual(['Events from: a source that was removed', null]);
  });
});

describe('where a proposal waits', () => {
  const heading = 'An agent asks to start this automation on events';

  it('shows it in the Automations view of its floor', async () => {
    // Act
    renderWithOffice(<AutomationsView floorId="floor-1" onOpen={() => {}} />, {
      snapshot: snapshotWith(TRIGGER, { ...TRIGGER, id: 'p-9', taskId: 'elsewhere' }),
    });

    // Assert
    expect(await screen.findAllByRole('region', { name: heading })).toHaveLength(1);
  });

  it('shows it in its task’s room', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts.lead = [];

    // Act
    renderWithOffice(<TaskRoomPage />, {
      client,
      snapshot: snapshotWith(TRIGGER, { ...TRIGGER, id: 'p-9', taskId: 'elsewhere' }),
      route: '/floors/floor-1/tasks/lead',
      path: '/floors/:floorId/tasks/:taskId',
    });

    // Assert
    expect(await screen.findAllByRole('region', { name: heading })).toHaveLength(1);
  });

  it('is not approved by the A key of the decisions, only by the card’s button', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(
      <DecideList
        decisions={[
          {
            kind: 'proposal',
            key: 'proposal:p-2',
            task: TASK,
            proposal: CHANGE,
            since: CHANGE.requestedAt,
          },
        ]}
        ready={[]}
        onOpened={() => {}}
      />,
      { client, snapshot: snapshotWith(CHANGE) },
    );
    const card = await screen.findByRole('region');

    // Act
    fireEvent.keyDown(card, { key: 'a' });
    const byKey = [...client.proposalDecisions];
    await user.click(within(card).getByRole('button', { name: 'Approve' }));

    // Assert
    expect([byKey, client.proposalDecisions]).toEqual([[], [{ id: 'p-2', types: [] }]]);
  });

  it('is a row of the decisions, waiting for the user’s OK', async () => {
    // Act
    renderWithOffice(
      <DecideList
        decisions={[
          {
            kind: 'proposal',
            key: 'proposal:p-1',
            task: TASK,
            proposal: TRIGGER,
            since: TRIGGER.requestedAt,
          },
        ]}
        ready={[]}
        onOpened={() => {}}
      />,
      { snapshot: snapshotWith(TRIGGER) },
    );

    // Assert
    expect([
      screen.getByText('Waits for your OK').textContent,
      (await screen.findByRole('region', { name: heading })) !== null,
      screen.getByRole('button', { name: 'Open task' }) !== null,
    ]).toEqual(['Waits for your OK', true, true]);
  });
});
