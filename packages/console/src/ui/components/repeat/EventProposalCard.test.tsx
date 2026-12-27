import type { EventSourceView, EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import { screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aPerson, aRule, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TaskRoomPage } from '../../pages/room/TaskRoomPage';
import { AutomationsView } from '../../pages/work/AutomationsView';
import { DecideList } from '../attention/DecideList';
import { EventProposalCard } from './EventProposalCard';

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
        /What each round does.*Triage what arrives.*No check command.*Every hour.*Events from: Deploys.*Fields it reads: none.*careful mode/,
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
        /The agent asks for.*Close them all.*gh issue list.*Every 10 minutes.*Events from: Deploys.*Event types: issue\.opened, issue\.closed.*No conditions.*Fields it reads: none.*At most 12 event rounds an hour/,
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
      /gh issue list.*When docs change · looks every 10 minutes.*Only in office hours: Mon, Tue, 09:00–18:00.*label equals “bug”; title contains “crash”.*Fields it reads: title, url.*At most 3 event rounds an hour/,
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
