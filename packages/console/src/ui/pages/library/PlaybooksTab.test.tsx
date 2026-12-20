import type { PlaybookView, WorkshopView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { LibraryPage } from './LibraryPage';
import { PLAYBOOK_TEMPLATE, playbookPath } from './PlaybooksTab';

const BUG_FIX: PlaybookView = {
  id: 'bug-fix',
  title: 'Bug fix',
  description: 'Shows the bug, fixes it, and has it reviewed.',
  floors: 'git',
  sendBack: 2,
  steps: [
    { title: 'Reproduce', who: { kind: 'agentType', agentTypeId: 'qa' }, instructions: '' },
    {
      title: 'Fix',
      who: { kind: 'agentType', agentTypeId: 'software-engineer' },
      gate: 'checks',
      instructions: '',
    },
    {
      title: 'Lint',
      who: { kind: 'agentType', agentTypeId: 'gone' },
      gate: 'Lint',
      instructions: '',
    },
    { title: 'Approve', who: { kind: 'you' }, instructions: '' },
  ],
  text: '---\nname: bug-fix\n---\n## Reproduce\nWho: qa\n',
  builtIn: true,
  record: { runs: 4, done: 3, untouched: 2, medianTokens: 12_400 },
};

const BRIEF: PlaybookView = {
  ...BUG_FIX,
  id: 'brief',
  title: 'Brief',
  floors: 'any',
  sendBack: 0,
  steps: [BUG_FIX.steps[0]!],
  builtIn: false,
  record: { runs: 0, done: 0, untouched: 0 },
};

const ONCE: PlaybookView = {
  ...BRIEF,
  id: 'once',
  title: 'Once',
  floors: 'folder',
  sendBack: 1,
  record: { runs: 1, done: 0, untouched: 0 },
};

function renderTab(
  playbooks: PlaybookView[] = [BUG_FIX, BRIEF, ONCE],
  client = new FakeOfficeClient(),
  workshops: WorkshopView[] = [],
) {
  return renderWithOffice(<LibraryPage />, {
    client,
    snapshot: aSnapshot({
      playbooks,
      workshops,
      agentTypes: [anAgentType(), anAgentType({ id: 'qa', title: 'QA' })],
    }),
    route: '/library?tab=playbooks',
    path: '/library',
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands
    .filter((command) => command.name !== 'skills.folder')
    .map((command) => [command.name, command.input]);

const cards = () =>
  screen.getAllByRole('listitem').filter((item) => item.parentElement?.closest('li') === null);

describe('PlaybooksTab', () => {
  it('shows each playbook with its floors, steps, who does each, its gates and how it did', () => {
    // Act
    renderTab();

    // Assert
    const [bugFix, brief, once] = cards();
    const steps = within(bugFix!).getByRole('list', { name: 'Steps of Bug fix' });
    expect({
      bugFix: [
        within(bugFix!).getByRole('heading').textContent,
        within(bugFix!).getByText('Built in').textContent,
        within(bugFix!).getByText('Git floors').textContent,
        within(steps)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
        within(bugFix!).getByText(/A failing gate/).textContent,
        within(bugFix!).getByText(/Followed/).textContent,
      ],
      brief: [
        within(brief!).getByText('Any floor').textContent,
        within(brief!).getByText(/A failing gate/).textContent,
        within(brief!).getByText(/Not followed/).textContent,
        within(brief!).queryByText('Built in'),
      ],
      once: [
        within(once!).getByText('Folder floors').textContent,
        within(once!).getByText(/A failing gate/).textContent,
        within(once!).getByText(/Followed/).textContent,
      ],
    }).toEqual({
      bugFix: [
        'Bug fix',
        'Built in',
        'Git floors',
        [
          '1ReproduceQA',
          '2FixSoftware EngineerGate: every check',
          '3LintgoneGate: Lint',
          '4ApproveYou',
        ],
        'A failing gate sends the work back up to 2 times before it comes to you.',
        'Followed 4 times: 3 got to the end, 2 without needing you. A finished task took about 12.4K tokens.',
      ],
      brief: ['Any floor', 'A failing gate comes straight to you.', 'Not followed yet.', null],
      once: [
        'Folder floors',
        'A failing gate sends the work back once before it comes to you.',
        'Followed once: 0 got to the end, 0 without needing you.',
      ],
    });
  });

  it('shows a playbook’s PLAYBOOK.md where the library keeps it, and hides it again', async () => {
    // Arrange
    const { user } = renderTab([BRIEF]);
    const source = screen.getByRole('button', { name: 'PLAYBOOK.md' });

    // Act
    await user.click(source);
    const shown = [
      screen.getByText(playbookPath('brief')).textContent,
      source.getAttribute('aria-pressed'),
    ];
    await user.click(source);

    // Assert
    expect({ shown, hidden: screen.queryByText(playbookPath('brief')) }).toEqual({
      shown: ['playbooks/brief/PLAYBOOK.md', 'true'],
      hidden: null,
    });
  });

  it('says how to start when there are none, and adds one from a template, keeping it open when refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['playbooks.add'] = Fail(
      new OfficeFailure({ name: 'InvalidPlaybookFailure', message: 'Bad' }),
    );
    const { user } = renderTab([], client);
    const none = screen.getByText('No playbooks yet. Add one with a PLAYBOOK.md.').textContent;
    await user.click(screen.getByRole('button', { name: 'Add playbook' }));
    const form = screen.getByRole('form', { name: 'Add playbook' });
    const template = within(form).getByRole('textbox', { name: 'PLAYBOOK.md' });

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    const kept = screen.queryByRole('form') !== null;
    delete client.commandResults['playbooks.add'];
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect(template).toHaveValue(PLAYBOOK_TEMPLATE);
    expect({ none, kept, sent: sent(client) }).toEqual({
      none: 'No playbooks yet. Add one with a PLAYBOOK.md.',
      kept: true,
      sent: [
        ['playbooks.add', { text: PLAYBOOK_TEMPLATE }],
        ['playbooks.add', { text: PLAYBOOK_TEMPLATE }],
      ],
    });
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('edits a playbook, or leaves it as it was', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([BRIEF], client);
    await user.click(screen.getByRole('button', { name: 'Edit Brief' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Brief' }));
    const form = screen.getByRole('form', { name: 'Edit Brief' });
    await user.type(within(form).getByRole('textbox', { name: 'PLAYBOOK.md' }), 'More.');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ sent: sent(client), open: screen.queryByRole('form') }).toEqual({
      sent: [['playbooks.update', { playbookId: 'brief', text: `${BRIEF.text}More.` }]],
      open: null,
    });
  });

  it('removes a playbook once confirmed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderTab([BRIEF], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove Brief' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Remove Brief' }));
    const asked = screen.getByText(
      'Remove Brief? Tasks that follow it keep their steps.',
    ).textContent;
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect({ asked, sent: sent(client) }).toEqual({
      asked: 'Remove Brief? Tasks that follow it keep their steps.',
      sent: [['playbooks.remove', { playbookId: 'brief' }]],
    });
  });

  describe('with an agent', () => {
    it('writes a new playbook or changes one with an agent', async () => {
      // Arrange
      const { user } = renderTab([BRIEF]);

      // Act
      await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
      const fresh = await screen.findByRole('dialog', { name: 'New playbook with an agent' });
      const freshText = [
        within(fresh).getByText(/writes the PLAYBOOK.md with you/) !== null,
        within(fresh).getByLabelText('How should this work go?') !== null,
      ];
      await user.keyboard('{Escape}');
      await user.click(screen.getByRole('button', { name: 'Change Brief with an agent' }));
      const change = await screen.findByRole('dialog', { name: 'Change a playbook with an agent' });

      // Assert
      expect({
        freshText,
        change: [
          within(change).getByText(/changes a copy of the file/) !== null,
          within(change).getByLabelText('What should change?') !== null,
        ],
      }).toEqual({ freshText: [true, true], change: [true, true] });
    });

    it('starts a playbook workshop with the first message, and a change of the card’s playbook', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['workshops.start'] = Ok({});
      const { user } = renderTab([BRIEF], client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
      await screen.findByRole('dialog', { name: 'New playbook with an agent' });
      await user.type(screen.getByLabelText('How should this work go?'), 'A spike{Enter}');
      await user.keyboard('{Escape}');
      await user.click(screen.getByRole('button', { name: 'Change Brief with an agent' }));
      await screen.findByRole('dialog', { name: 'Change a playbook with an agent' });
      await user.type(screen.getByLabelText('What should change?'), 'Review twice{Enter}');

      // Assert
      expect(
        client.commands
          .filter((command) => command.name === 'workshops.start')
          .map((command) => command.input),
      ).toEqual([
        { kind: 'playbook', text: 'A spike', floorId: 'floor-1' },
        { kind: 'playbook', text: 'Review twice', targetId: 'brief', floorId: 'floor-1' },
      ]);
    });

    it('lists the playbooks being written with an agent, and only those', () => {
      // Arrange
      const workshops: WorkshopView[] = [
        { id: 'w-1', kind: 'playbook', title: 'Spike', startedAt: NOW, working: true },
        { id: 'w-2', kind: 'skill', title: 'lint', startedAt: NOW, working: false },
      ];

      // Act
      renderTab([BRIEF], new FakeOfficeClient(), workshops);

      // Assert
      expect(screen.getByRole('region', { name: 'Being written' }).textContent).toBe(
        'Being writtenSpikeWriting…Open',
      );
    });
  });
});
