import type { FloorView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { act, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aKeptScript, aSnapshot, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import i18n from '../../i18n/i18n';
import { RulesSection } from './RulesSection';

const KEPT = aKeptScript();
const GLOBAL = aKeptScript({
  id: 'global',
  floorId: 'floor-1',
  scope: 'global',
  name: 'csv-clean',
  file: 'csv-clean.py',
  description: 'Cleans a CSV.',
  usage: 'python3 {path} in.csv',
  missing: true,
  path: '/home/you/.cubo/global/scripts/csv-clean.py',
});
const PROPOSAL = aKeptScript({
  id: 'proposal',
  name: 'orders-total',
  file: 'orders-total.sh',
  description: 'Sums the orders.',
  usage: 'sh {path}',
  kept: false,
  path: undefined,
  source: { kind: 'task', taskId: 'task-1', title: 'Fix the VAT', name: 'Rita' },
});
const VERSION = aKeptScript({
  id: 'version',
  kept: false,
  path: undefined,
  replaces: 'global',
  name: 'csv-clean',
  source: { kind: 'task', taskId: 'task-2', title: 'Totals' },
});
const ELSEWHERE = aKeptScript({ id: 'elsewhere', floorId: 'floor-2', name: 'other-floor' });

function renderScripts(overrides: Partial<OfficeSnapshot> = {}, client = new FakeOfficeClient()) {
  const snapshot = aSnapshot({
    scripts: [KEPT, GLOBAL, PROPOSAL, VERSION, ELSEWHERE],
    ...overrides,
  });
  const floor = new OfficeSelectors(new TaskStates()).floorById(snapshot, 'floor-1') ?? aFloor();
  return {
    ...renderWithOffice(<RulesSection floor={floor} />, {
      client,
      snapshot,
      route: '/library?tab=rules&rules=scripts',
      path: '/library',
    }),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const view = (user: ReturnType<typeof renderScripts>['user'], name: string) =>
  user.click(screen.getByRole('radio', { name }));

const card = (name: string) =>
  screen.getAllByRole('listitem', { name }).map((item) => item.textContent);

function SwitchingFloors({ floors }: { floors: readonly FloorView[] }) {
  const [at, setAt] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setAt(1)}>
        Next floor
      </button>
      <RulesSection floor={floors[at]!} />
    </>
  );
}

describe('ScriptsTab', () => {
  it('opens on the proposals, then shows the scripts this floor sees, with their scope, how to run them and what is wrong', async () => {
    // Arrange
    const tabs = () => screen.getByRole('radiogroup', { name: 'Rules sections' });
    const { user } = renderScripts();
    const first = {
      tab: within(tabs())
        .getByRole('radio', { name: 'Scripts & tools2' })
        .getAttribute('aria-checked'),
      views: screen
        .getAllByRole('radio', { name: /^(Proposals|Kept|Tools for scripts)/ })
        .map((radio) => [radio.textContent, radio.getAttribute('aria-checked')]),
      proposals: within(screen.getByRole('region', { name: 'Proposed' }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      orders: card('orders-total'),
      keptShown: screen.queryByRole('region', { name: 'Kept' }),
    };

    // Act
    await view(user, 'Kept');

    // Assert
    expect({
      first,
      kept: within(screen.getByRole('region', { name: 'Kept' }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      db: card('db-report'),
      csv: card('csv-clean'),
      elsewhere: screen.queryByText('other-floor'),
    }).toEqual({
      first: {
        tab: 'true',
        views: [
          ['Proposals2', 'true'],
          ['Kept', 'false'],
          ['Tools for scripts', 'false'],
        ],
        proposals: ['orders-total', 'csv-clean'],
        orders: [
          'orders-totalThis floorSums the orders.Run: sh {path}Rita, from Fix the VATShow codeKeep',
        ],
        keptShown: null,
      },
      kept: ['db-report', 'csv-clean'],
      db: [
        'db-reportThis floorCounts the orders per day.Run: node {path} data.dbWritten by youKept on Dec 1, 2026Show codeShare with every floor',
      ],
      csv: [
        'csv-cleanEvery floorIts file is goneCleans a CSV.Run: python3 {path} in.csvWritten by youKept on Dec 1, 2026Show codeKeep for this floor only',
      ],
      elsewhere: null,
    });
  });

  it('says when some kept scripts are left out of a first prompt', () => {
    // Arrange
    const many = Array.from({ length: 32 }, (_, index) =>
      aKeptScript({ id: `s${index}`, name: `s${index}` }),
    );

    // Act
    renderScripts({ scripts: [...many, aKeptScript({ id: 'gone', name: 'gone', missing: true })] });

    // Assert
    expect(screen.getByText(/left out/).textContent).toBe(
      'A task starts with the 30 newest kept scripts; the 2 oldest are left out.',
    );
  });

  it('offers to keep a shared script for its own floor only on that floor', () => {
    // Act
    renderScripts({ scripts: [{ ...GLOBAL, floorId: 'floor-2' }] });

    // Assert
    expect(screen.queryByRole('button', { name: 'Keep for this floor only' })).toBeNull();
  });

  it('says no script is kept yet, or waits for you, and opens on the kept ones then', async () => {
    // Act
    const { user } = renderScripts({ scripts: [] });
    const kept = {
      none: screen.getByText(/No scripts kept yet/).textContent,
      badge: screen.getByRole('radio', { name: 'Scripts & tools' }).textContent,
    };
    await view(user, 'Proposals');

    // Assert
    expect({ kept, proposals: screen.getByText(/waiting for you/).textContent }).toEqual({
      kept: {
        none: 'No scripts kept yet. People propose them when a script is worth running again.',
        badge: 'Scripts & tools',
      },
      proposals: 'No script is waiting for you.',
    });
  });

  it('shows the tools of the computer in its third view', async () => {
    // Arrange
    const { user } = renderScripts({ scripts: [] });

    // Act
    await view(user, 'Tools for scripts');
    await view(user, 'Tools for scripts');

    // Assert
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
  });

  it('keeps a proposal, drops another, moves a script to every floor and back', async () => {
    // Arrange
    const { user, client } = renderScripts();
    const [proposal] = screen.getAllByRole('listitem', { name: 'orders-total' });

    // Act
    await user.click(within(proposal!).getByRole('button', { name: 'Keep' }));
    await user.click(within(proposal!).getByRole('button', { name: 'Drop' }));
    await view(user, 'Kept');
    await user.click(screen.getByRole('button', { name: 'Share with every floor' }));
    await user.click(screen.getByRole('button', { name: 'Keep for this floor only' }));

    // Assert
    expect(sent(client)).toEqual([
      ['scripts.keep', { scriptId: 'proposal' }],
      ['scripts.drop', { scriptId: 'proposal' }],
      ['scripts.setScope', { scriptId: 'script-1', scope: 'global' }],
      ['scripts.setScope', { scriptId: 'global', scope: 'floor' }],
    ]);
  });

  it('asks before removing a kept script', async () => {
    // Arrange
    const { user, client } = renderScripts({ scripts: [KEPT] });

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const asked = screen.getByText(/Remove this script\?/).textContent;
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect({ asked, sent: sent(client) }).toEqual({
      asked: 'Remove this script? Its file is deleted and new tasks stop seeing it.',
      sent: [['scripts.remove', { scriptId: 'script-1' }]],
    });
  });

  it('says it in Portuguese', async () => {
    // Arrange
    renderScripts({ scripts: [GLOBAL] });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const text = card('csv-clean');
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(text).toEqual([
      'csv-cleanTodos os pisosO ficheiro desapareceuCleans a CSV.Correr: python3 {path} in.csvEscrito por siGuardado em 01/12/2026Ver o códigoGuardar só para este piso',
    ]);
  });

  it('counts a note that cannot be installed among the proposals waiting, with its card', () => {
    // Arrange & Act
    renderScripts({
      scripts: [],
      toolProposals: [aToolProposal({ state: 'cannot-install', plan: undefined })],
    });

    // Assert
    expect(screen.getByRole('radio', { name: 'Proposals1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    expect(screen.queryByText('No script is waiting for you.')).toBeNull();
  });

  it('does not count a failed install that was replaced, and keeps its card to clear', async () => {
    // Arrange
    const install = { approvedAt: '2025-01-01T00:00:00.000Z', approvedVersion: '1.7.1' };
    const { user } = renderScripts({
      scripts: [],
      toolProposals: [aToolProposal({ state: 'failed', replaced: true, install })],
    });

    // Act
    await user.click(screen.getByRole('radio', { name: 'Proposals' }));
    await user.click(screen.getByRole('button', { name: 'Remove from the list' }));

    // Assert
    expect(screen.getByText('jq: removed from the list.')).toBeInTheDocument();
  });

  it('counts the tools waiting on this floor on the Scripts & tools tab', () => {
    // Arrange & Act
    renderScripts({
      scripts: [],
      toolProposals: [
        aToolProposal({ id: 'waiting' }),
        aToolProposal({ id: 'note', tool: 'rg', state: 'cannot-install' }),
        aToolProposal({ id: 'other-floor', floorId: 'floor-2' }),
        aToolProposal({ id: 'declined', tool: 'git', state: 'declined' }),
      ],
    });

    // Assert
    expect(screen.getByRole('radio', { name: 'Scripts & tools2' })).toBeInTheDocument();
  });

  it.each([
    [
      'Use what’s installed',
      'jq: the agent checks for it, and goes on without it if it isn’t there.',
    ],
    ['Decline', 'Declined jq on this floor.'],
  ])(
    'says the decision and takes focus there after %s on a tool proposal',
    async (button, said) => {
      // Arrange
      const { user } = renderScripts({ toolProposals: [aToolProposal()] });

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      expect(screen.getByText(said)).toHaveFocus();
    },
  );

  it('shows the tools waiting for you on this floor with the scripts, and the tools declined on it', () => {
    // Arrange & Act
    renderScripts({
      scripts: [],
      toolProposals: [
        aToolProposal({ id: 'waiting', tool: 'jq' }),
        aToolProposal({ id: 'other-floor', tool: 'rg', floorId: 'floor-2' }),
        aToolProposal({ id: 'declined', tool: 'git', state: 'declined' }),
      ],
    });

    // Assert
    expect({
      count: screen.getByRole('radio', { name: 'Proposals1' }).textContent,
      cards: screen.getAllByRole('region').map((region) => region.getAttribute('aria-label')),
      empty: screen.queryByText('No script is waiting for you.'),
    }).toEqual({
      count: 'Proposals1',
      cards: expect.arrayContaining(['Tool proposal: jq', 'Declined tools']),
      empty: null,
    });
    expect(screen.queryByRole('region', { name: 'Tool proposal: rg' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Allow proposals of git again' }),
    ).toBeInTheDocument();
  });

  it('keeps an approved tool on the tab, where its install is followed, apart from those waiting', async () => {
    // Arrange
    const install = { approvedVersion: '1.7.1' };
    renderScripts({
      scripts: [],
      toolProposals: [
        aToolProposal({ id: 'a', tool: 'jq', state: 'installing', install }),
        aToolProposal({ id: 'b', tool: 'rg', state: 'installed', install }),
        aToolProposal({ id: 'c', tool: 'yq', state: 'skipped', install }),
      ],
    });

    // Assert: the tab opens on the proposals while an install is under way.
    expect(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual([
      'Tool proposal: jq',
      'Tool proposal: rg',
    ]);
    expect(screen.getByRole('radio', { name: 'Proposals' })).toBeChecked();
  });

  it('stays on the proposals after approving, even when the install ends before anything else waits', async () => {
    // Arrange
    const toolProposals = [aToolProposal({ approveOffered: true })];
    const { user, client } = renderScripts({ scripts: [], toolProposals });
    const installed = aToolProposal({ state: 'installed', install: { approvedVersion: '1.7.1' } });

    // Act
    await user.click(screen.getByRole('button', { name: 'Approve install' }));
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ scripts: [], toolProposals: [installed] }),
      }),
    );

    // Assert
    expect(screen.getByRole('region', { name: 'Tool proposal: jq' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Proposals' })).toBeChecked();
  });

  it.each(['approved', 'installing'] as const)(
    'opens on the proposals while an install is only %s',
    (state) => {
      // Arrange & Act
      renderScripts({
        scripts: [],
        toolProposals: [aToolProposal({ state, install: { approvedVersion: '1.7.1' } })],
      });

      // Assert
      expect(screen.getByRole('radio', { name: 'Proposals' })).toBeChecked();
    },
  );

  it.each(['installed', 'failed'] as const)(
    'keeps showing the install it opened on after it ends %s',
    (state) => {
      // Arrange
      const install = { approvedVersion: '1.7.1' };
      const toolProposals = [aToolProposal({ state: 'installing', install })];
      const { client } = renderScripts({ scripts: [], toolProposals });
      const ended = aToolProposal({ state, install });

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ scripts: [], toolProposals: [ended] }),
        }),
      );

      // Assert
      expect(screen.getByRole('region', { name: 'Tool proposal: jq' })).toBeInTheDocument();
    },
  );

  it.each(['Approve install', 'Approve again'])(
    'moves focus to where the install stands after %s',
    async (button) => {
      // Arrange
      const failed = button === 'Approve again';
      const proposal = aToolProposal({
        approveOffered: true,
        ...(failed ? { state: 'failed', install: { approvedVersion: '1.7.1' } } : {}),
      });
      const { user } = renderScripts({ scripts: [], toolProposals: [proposal] });
      if (failed) await view(user, 'Proposals1');

      // Act
      await user.click(screen.getByRole('button', { name: button }));

      // Assert
      const card = screen.getByRole('region', { name: 'Tool proposal: jq' });
      expect(within(card).getByRole('status')).toHaveFocus();
    },
  );

  it('opens another floor on its own view, not on the one of the floor before', async () => {
    // Arrange
    const floors = [aFloor(), aFloor({ id: 'floor-2' })];
    const { user } = renderWithOffice(<SwitchingFloors floors={floors} />, {
      snapshot: aSnapshot({ toolProposals: [aToolProposal()] }),
      route: '/library?tab=rules&rules=scripts',
      path: '/library',
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Next floor' }));

    // Assert
    expect(screen.getByRole('radio', { name: 'Kept' })).toBeChecked();
  });
});
