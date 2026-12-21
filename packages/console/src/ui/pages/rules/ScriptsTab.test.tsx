import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aKeptScript, aSnapshot } from '../../../../test/fixtures';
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

const card = (name: string) =>
  screen.getAllByRole('listitem', { name }).map((item) => item.textContent);

describe('ScriptsTab', () => {
  it('shows the proposals, then the scripts this floor sees, with their scope, how to run them and what is wrong', () => {
    // Arrange
    const tabs = () => screen.getByRole('radiogroup', { name: 'Rules sections' });

    // Act
    renderScripts();

    // Assert
    expect({
      tab: within(tabs()).getByRole('radio', { name: 'Scripts2' }).getAttribute('aria-checked'),
      sections: screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
      proposals: within(screen.getByRole('region', { name: 'Proposed' }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      kept: within(screen.getByRole('region', { name: 'Kept' }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      db: card('db-report'),
      csv: card('csv-clean'),
      orders: card('orders-total'),
      elsewhere: screen.queryByText('other-floor'),
    }).toEqual({
      tab: 'true',
      sections: ['Proposed', 'Kept'],
      proposals: ['orders-total', 'csv-clean'],
      kept: ['db-report', 'csv-clean'],
      db: [
        'db-reportThis floorCounts the orders per day.Run: node {path} data.dbWritten by youKept on Dec 1, 2026Show codeShare with every floor',
      ],
      csv: [
        'csv-cleanThis floorCounts the orders per day.Run: node {path} data.dbNew version of csv-clean: keeping it changes it on every floorFrom TotalsShow codeKeep',
        'csv-cleanEvery floorIts file is goneCleans a CSV.Run: python3 {path} in.csvWritten by youKept on Dec 1, 2026Show codeKeep for this floor only',
      ],
      orders: [
        'orders-totalThis floorSums the orders.Run: sh {path}Rita, from Fix the VATShow codeKeep',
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

  it('says no script is kept yet', () => {
    // Act
    renderScripts({ scripts: [] });

    // Assert
    expect({
      none: screen.getByText(/No scripts kept yet/).textContent,
      badge: screen.getByRole('radio', { name: 'Scripts' }).textContent,
    }).toEqual({
      none: 'No scripts kept yet. People propose them when a script is worth running again.',
      badge: 'Scripts',
    });
  });

  it('keeps a proposal, drops another, moves a script to every floor and back', async () => {
    // Arrange
    const { user, client } = renderScripts();
    const [proposal] = screen.getAllByRole('listitem', { name: 'orders-total' });

    // Act
    await user.click(within(proposal!).getByRole('button', { name: 'Keep' }));
    await user.click(within(proposal!).getByRole('button', { name: 'Drop' }));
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
});
