import type { KeptScriptView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aKeptScript, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { TaskScriptProposals } from './TaskScriptProposals';

const TASK = aTask({ id: 'task-1' });

const proposal = (overrides: Partial<KeptScriptView> = {}) =>
  aKeptScript({
    id: 'proposal',
    name: 'count-orders',
    description: 'Counts the orders per day.',
    kept: false,
    saves: 'About a second instead of 40k tokens.',
    uses: ['node', 'jq'],
    source: { kind: 'task', taskId: 'task-1', title: 'Report' },
    ...overrides,
  });

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

function render(scripts: KeptScriptView[], client = new FakeOfficeClient()) {
  return {
    ...renderWithOffice(<TaskScriptProposals task={TASK} />, {
      client,
      snapshot: aSnapshot({ scripts, tasks: [TASK] }),
    }),
    client,
  };
}

describe('TaskScriptProposals', () => {
  it('shows what a proposal of this task is, with both ways to keep it', () => {
    // Arrange
    const other = proposal({
      id: 'other',
      name: 'elsewhere',
      source: { kind: 'task', taskId: 'task-2', title: 'Other' },
    });

    // Act
    render([proposal(), other, aKeptScript({ id: 'yours' })]);

    // Assert
    expect({
      name: screen.getByText('count-orders').textContent,
      description: screen.getByText('Counts the orders per day.').textContent,
      saves: screen.getByText('Proposed saving: About a second instead of 40k tokens.').textContent,
      uses: screen.getByText('Uses: node, jq').textContent,
      code: screen.getByRole('button', { name: 'Show code' }).textContent,
      keep: [
        screen.getByRole('button', { name: 'Keep for this floor' }).textContent,
        screen.getByRole('button', { name: 'Keep for every floor' }).textContent,
      ],
      others: [screen.queryByText('elsewhere'), screen.queryByText('db-report')],
    }).toEqual({
      name: 'count-orders',
      description: 'Counts the orders per day.',
      saves: 'Proposed saving: About a second instead of 40k tokens.',
      uses: 'Uses: node, jq',
      code: 'Show code',
      keep: ['Keep for this floor', 'Keep for every floor'],
      others: [null, null],
    });
  });

  it('shows the code of the proposal on request', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.scriptTexts = { proposal: 'console.log(1);' };
    const { user } = render([proposal()], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Show code' }));

    // Assert
    expect((await screen.findByText('console.log(1);')).textContent).toBe('console.log(1);');
  });

  it('keeps a proposal for this floor and says so, without asking for a wider scope', async () => {
    // Arrange
    const { user, client } = render([proposal()]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep for this floor' }));

    // Assert
    expect({
      sent: sent(client),
      said: screen.getByRole('status').textContent,
      buttons: screen.queryAllByRole('button', { name: /^Keep for/ }),
    }).toEqual({
      sent: [['scripts.keep', { scriptId: 'proposal' }]],
      said: 'Kept for this floor',
      buttons: [],
    });
  });

  it('keeps a proposal for every floor, then widens its scope, and says so', async () => {
    // Arrange
    const { user, client } = render([proposal()]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep for every floor' }));
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({
          scripts: [proposal({ kept: true, scope: 'global' })],
          tasks: [TASK],
        }),
      }),
    );

    // Assert
    expect({
      sent: sent(client),
      said: screen.getByRole('status').textContent,
    }).toEqual({
      sent: [
        ['scripts.keep', { scriptId: 'proposal' }],
        ['scripts.setScope', { scriptId: 'proposal', scope: 'global' }],
      ],
      said: 'Kept for every floor',
    });
  });

  it('shows a decision taken elsewhere: kept in the rules, it says where it is kept', () => {
    // Arrange / Act
    render([
      proposal({ kept: true }),
      proposal({ id: 'wide', name: 'wide', kept: true, scope: 'global' }),
    ]);

    // Assert
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual([
      'Kept for this floor',
      'Kept for every floor',
    ]);
  });

  it('keeps showing the answer when keeping a new version replaced an older script', async () => {
    // Arrange
    const old = aKeptScript({ id: 'old', name: 'count-orders', scope: 'global' });
    const version = proposal({ id: 'version', replaces: 'old' });
    const { user, client } = render([old, version]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep for this floor' }));
    act(() =>
      client.emit({ type: 'snapshot', snapshot: aSnapshot({ scripts: [old], tasks: [TASK] }) }),
    );

    // Assert
    expect({
      sent: sent(client),
      said: screen.getByRole('status').textContent,
      cards: screen.getAllByText('count-orders').length,
    }).toEqual({
      sent: [['scripts.keep', { scriptId: 'version' }]],
      said: 'Kept for every floor',
      cards: 1,
    });
  });

  it('widens the script a new version replaced, not the version', async () => {
    // Arrange
    const old = aKeptScript({ id: 'old', name: 'count-orders' });
    const { user, client } = render([old, proposal({ id: 'version', replaces: 'old' })]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep for every floor' }));

    // Assert
    expect(sent(client)).toEqual([
      ['scripts.keep', { scriptId: 'version' }],
      ['scripts.setScope', { scriptId: 'old', scope: 'global' }],
    ]);
  });

  it('keeps its answer when the script it kept is removed afterwards', async () => {
    // Arrange
    const { user, client } = render([proposal()]);
    await user.click(screen.getByRole('button', { name: 'Keep for this floor' }));

    // Act
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ tasks: [TASK] }) }));

    // Assert
    expect(screen.getByRole('status').textContent).toBe('Kept for this floor');
  });

  it('stays a proposal when the office refuses to keep it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['scripts.keep'] = Fail(
      new OfficeFailure({ name: 'refused', message: 'No.', status: 409 }),
    );
    const { user } = render([proposal()], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep for every floor' }));

    // Assert
    expect({
      sent: sent(client),
      status: screen.queryByRole('status'),
      disabled: screen
        .getByRole('button', { name: 'Keep for this floor' })
        .hasAttribute('disabled'),
    }).toEqual({
      sent: [['scripts.keep', { scriptId: 'proposal' }]],
      status: null,
      disabled: false,
    });
  });
});
