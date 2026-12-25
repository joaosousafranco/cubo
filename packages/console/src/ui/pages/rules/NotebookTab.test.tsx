import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anEntry, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { RulesSection } from './RulesSection';

const KEPT = anEntry({
  id: 'cents',
  uses: 3,
  lastUsedAt: '2026-12-10T10:00:00.000Z',
  paths: ['src/money.ts'],
});
const GOTCHA = anEntry({
  id: 'flaky',
  kind: 'gotcha',
  text: 'The e2e suite needs the stub server.',
  source: { kind: 'interview' },
  unused: true,
  broken: true,
});
const PROPOSAL = anEntry({
  id: 'proposal',
  kind: 'decision',
  text: 'VAT is rounded per line.',
  kept: false,
  source: { kind: 'task', taskId: 'task-1', title: 'Fix the VAT', name: 'Rita' },
});
const NAMELESS = anEntry({
  id: 'nameless',
  kind: 'link',
  text: 'See the tax docs.',
  kept: false,
  source: { kind: 'task', taskId: 'task-2', title: 'Totals' },
});
const ELSEWHERE = anEntry({ id: 'elsewhere', floorId: 'floor-2', text: 'Another floor.' });

function renderNotebook(
  overrides: Partial<OfficeSnapshot> = {},
  client = new FakeOfficeClient(),
  route = '/library?tab=rules&rules=notebook',
) {
  const snapshot = aSnapshot({
    notebook: [KEPT, GOTCHA, PROPOSAL, NAMELESS, ELSEWHERE],
    ...overrides,
  });
  const floor = new OfficeSelectors(new TaskStates()).floorById(snapshot, 'floor-1') ?? aFloor();
  return {
    ...renderWithOffice(<RulesSection floor={floor} />, {
      client,
      snapshot,
      route,
      path: '/library',
    }),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const entry = (text: string) => screen.getByRole('listitem', { name: text });

describe('NotebookTab', () => {
  it('shows the proposals, then the kept entries by kind, with where each came from, its use and what is wrong', () => {
    // Arrange
    const tabs = () => screen.getByRole('radiogroup', { name: 'Rules sections' });

    // Act
    renderNotebook();

    // Assert
    expect({
      tab: within(tabs()).getByRole('radio', { name: 'Notebook2' }).getAttribute('aria-checked'),
      sections: screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
      proposals: within(screen.getByRole('region', { name: 'Proposed' }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      kept: entry('Money is kept in cents.').textContent,
      gotcha: entry('The e2e suite needs the stub server.').textContent,
      proposal: entry('VAT is rounded per line.').textContent,
      nameless: entry('See the tax docs.').textContent,
      elsewhere: screen.queryByText('Another floor.'),
    }).toEqual({
      tab: 'true',
      sections: ['Proposed', 'Conventions', 'Gotchas'],
      proposals: ['VAT is rounded per line.', 'See the tax docs.'],
      kept: 'ConventionMoney is kept in cents.src/money.tsWritten by youStarted 3 tasks, last on Dec 10, 2026',
      gotcha:
        'GotchaThe e2e suite needs the stub server.Found by the interviewNo task started with it yetUnused for 60 daysA file it names is gone',
      proposal: 'DecisionVAT is rounded per line.Rita, from Fix the VATKeep',
      nameless: 'LinkSee the tax docs.From TotalsKeep',
      elsewhere: null,
    });
  });

  it('says the notebook is empty, with nothing to export, and opens from the tabs', async () => {
    // Arrange
    const { user } = renderNotebook({ notebook: [] }, new FakeOfficeClient(), '/library?tab=rules');

    // Act
    await user.click(screen.getByRole('radio', { name: 'Notebook' }));

    // Assert
    expect({
      location: locationSpy.current,
      banner: screen.getByRole('note').textContent,
      empty: screen.getByText(/Nothing kept yet/).textContent,
      export: screen
        .getByRole('button', { name: 'Export to the instructions file' })
        .hasAttribute('disabled'),
    }).toEqual({
      location: '/library?tab=rules&rules=notebook',
      banner:
        'This is everything the agents on this floor remember. Nothing else is hidden: every new task here starts with the kept entries and nothing more. Read them, change them or remove them; a change applies from the next task.',
      empty:
        'Nothing kept yet. The notebook is what a new person on this floor should know. Entries arrive when you add one, when the onboarding interview finds one, or when a person proposes one as their work ends; a proposal waits here until you keep it.',
      export: true,
    });
  });

  it('shows the banner as a note, and not the empty state, when there are entries', () => {
    // Arrange
    // Act
    renderNotebook();

    // Assert
    expect({
      notes: screen.getAllByRole('note').map((note) => note.textContent),
      empty: screen.queryByText(/Nothing kept yet/),
    }).toEqual({
      notes: [
        'This is everything the agents on this floor remember. Nothing else is hidden: every new task here starts with the kept entries and nothing more. Read them, change them or remove them; a change applies from the next task.',
      ],
      empty: null,
    });
  });

  it('adds an entry of a kind, naming its files, and closes the form', async () => {
    // Arrange
    const { user, client } = renderNotebook({ notebook: [] });
    await user.click(screen.getByRole('button', { name: 'Add an entry' }));
    const form = screen.getByRole('form', { name: 'Add an entry' });

    // Act
    fireEvent.change(within(form).getByRole('combobox', { name: 'Kind' }), {
      target: { value: 'nope' },
    });
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Kind' }), 'gotcha');
    await user.type(
      within(form).getByRole('textbox', { name: 'What the floor learned' }),
      'Run the stub first.',
    );
    await user.type(
      within(form).getByRole('textbox', { name: /Files it is about/ }),
      'e2e/setup.ts, , docs/e2e.md',
    );
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
      sent: [
        [
          'notebook.add',
          {
            floorId: 'floor-1',
            kind: 'gotcha',
            text: 'Run the stub first.',
            paths: ['e2e/setup.ts', 'docs/e2e.md'],
          },
        ],
      ],
      form: null,
    });
  });

  it('keeps the form open when the entry is refused, and closes it on cancel', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['notebook.add'] = Fail(
      new OfficeFailure({ name: 'InvalidNotebookEntryFailure', message: 'Too long.' }),
    );
    const { user } = renderNotebook({ notebook: [] }, client);
    await user.click(screen.getByRole('button', { name: 'Add an entry' }));
    const form = screen.getByRole('form', { name: 'Add an entry' });
    await user.type(within(form).getByRole('textbox', { name: 'What the floor learned' }), 'x');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    const refused = within(form).getByRole('button', { name: 'Save' }).hasAttribute('disabled');
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ refused, form: screen.queryByRole('form') }).toEqual({ refused: false, form: null });
  });

  it('keeps a proposal, drops another at once, and asks before dropping a kept entry', async () => {
    // Arrange
    const { user, client } = renderNotebook();

    // Act
    await user.click(
      within(entry('VAT is rounded per line.')).getByRole('button', { name: 'Keep' }),
    );
    await user.click(within(entry('See the tax docs.')).getByRole('button', { name: 'Drop' }));
    await user.click(
      within(entry('Money is kept in cents.')).getByRole('button', { name: 'Drop' }),
    );
    const asked = within(entry('Money is kept in cents.')).getByText(
      /New tasks stop starting with it/,
    ).textContent;
    await user.click(
      within(entry('Money is kept in cents.')).getByRole('button', { name: 'Cancel' }),
    );
    await user.click(
      within(entry('Money is kept in cents.')).getByRole('button', { name: 'Drop' }),
    );
    await user.click(
      within(entry('Money is kept in cents.')).getByRole('button', { name: 'Drop' }),
    );

    // Assert
    expect({ asked, sent: sent(client) }).toEqual({
      asked: 'Drop this entry? New tasks stop starting with it.',
      sent: [
        ['notebook.keep', { entryId: 'proposal' }],
        ['notebook.drop', { entryId: 'nameless' }],
        ['notebook.drop', { entryId: 'cents' }],
      ],
    });
  });

  it('edits an entry in place, and leaves it as it was on cancel', async () => {
    // Arrange
    const { user, client } = renderNotebook();
    await user.click(
      within(entry('Money is kept in cents.')).getByRole('button', { name: 'Edit' }),
    );
    const form = screen.getByRole('form', { name: 'Edit the entry' });
    const text = within(form).getByRole('textbox', { name: 'What the floor learned' });

    // Act
    await user.clear(text);
    await user.type(text, 'Cents, always.');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await user.click(
      within(entry('The e2e suite needs the stub server.')).getByRole('button', { name: 'Edit' }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ sent: sent(client), form: screen.queryByRole('form') }).toEqual({
      sent: [
        [
          'notebook.update',
          { entryId: 'cents', kind: 'convention', text: 'Cents, always.', paths: ['src/money.ts'] },
        ],
      ],
      form: null,
    });
  });

  it('exports the kept entries through a task and opens it, staying put when it is refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['notebook.export'] = Ok({ taskId: 'export-1' });
    const { user } = renderNotebook({}, client);
    const exportButton = () =>
      screen.getByRole('button', { name: 'Export to the instructions file' });

    // Act
    await user.click(exportButton());
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-1/tasks/export-1'));
    const opened = locationSpy.current;
    client.commandResults['notebook.export'] = Fail(
      new OfficeFailure({ name: 'InvalidNotebookEntryFailure', message: 'No.' }),
    );
    renderNotebook({}, client);
    await user.click(
      screen.getAllByRole('button', { name: 'Export to the instructions file' }).at(-1)!,
    );
    await waitFor(() => expect(sent(client)).toHaveLength(2));

    // Assert
    expect({ opened, after: locationSpy.current, sent: sent(client) }).toEqual({
      opened: '/floors/floor-1/tasks/export-1',
      after: '/library?tab=rules&rules=notebook',
      sent: [
        ['notebook.export', { floorId: 'floor-1' }],
        ['notebook.export', { floorId: 'floor-1' }],
      ],
    });
  });
});
