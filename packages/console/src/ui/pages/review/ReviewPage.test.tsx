import type {
  AgentTypeProposalView,
  KeptScriptView,
  NotebookEntryView,
  SkillProposalView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { ScenarioMark, SpecChangeView, SpecRequirement } from '@cubo/contract/kernel/Spec';
import type { ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aCapability,
  aFloor,
  aKeptScript,
  anAgentTypeProposal,
  anEntry,
  aPerson,
  aSkillProposal,
  aSnapshot,
  aSpecChange,
  aTask,
  aToolProposal,
  NOW,
} from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { ReviewPage } from './ReviewPage';

const REVIEW = {
  since: NOW,
  summary: 'Rounded **half up** everywhere.',
  checks: [
    { title: 'Tests', command: 'npm test', passed: true, output: 'all green' },
    { title: 'Lint', command: 'npm run lint', passed: false, output: '' },
  ],
};

const WORKTREE = { repository: '/work/orders-api', path: '/work/.wt/task-1', branch: 'cubo/vat' };

function aPacket(overrides: Partial<TaskView> = {}): TaskView {
  return aTask({ status: 'idle', review: REVIEW, worktree: WORKTREE, ...overrides });
}

function renderReview(
  tasks: readonly TaskView[],
  options: {
    route?: string;
    client?: FakeOfficeClient;
    git?: boolean;
    notebook?: NotebookEntryView[];
    scripts?: KeptScriptView[];
    agentTypeProposals?: AgentTypeProposalView[];
    skillProposals?: SkillProposalView[];
    specChanges?: SpecChangeView[];
    toolProposals?: ToolProposalView[];
  } = {},
) {
  const snapshot = aSnapshot({
    notebook: options.notebook ?? [],
    scripts: options.scripts ?? [],
    agentTypeProposals: options.agentTypeProposals ?? [],
    skillProposals: options.skillProposals ?? [],
    spec: [aCapability()],
    specChanges: options.specChanges ?? [],
    toolProposals: options.toolProposals ?? [],
    floors: [aFloor(options.git === false ? {} : { git: { baseBranch: 'main' } })],
    staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
    tasks,
  });
  return renderWithOffice(<ReviewPage />, {
    snapshot,
    route: options.route ?? '/review',
    ...options,
  });
}

function changedClient(): FakeOfficeClient {
  const client = new FakeOfficeClient();
  client.artifacts['task-1'] = {
    files: [
      { path: 'src/vat.ts', change: 'changed' },
      { path: 'logo.png', change: 'new' },
    ],
    truncated: false,
  };
  client.taskDiffs['task-1:src/vat.ts'] = {
    kind: 'text',
    before: 'const a = 1;\nconst b = 2;\n',
    after: 'const a = 1;\nconst b = 3;\n',
  };
  client.taskDiffs['task-1:logo.png'] = { kind: 'binary' };
  return client;
}

describe('ReviewPage', () => {
  it('shows the oldest packet first, with its summary and checks', async () => {
    // Arrange
    const tasks = [
      aPacket({
        id: 'task-2',
        title: 'Later',
        staffId: 'staff-2',
        review: { ...REVIEW, since: '2026-12-11T11:00:00.000Z' },
      }),
      aPacket({ tokens: 420_000 }),
    ];

    // Act
    renderReview(tasks);

    await settle();

    // Assert
    const list = screen.getByRole('list', { name: 'Waiting' });
    expect({
      items: within(list)
        .getAllByRole('button')
        .map((button) => button.textContent),
      current: within(list).getByRole('button', { current: true }).textContent,
      packet: screen.getByRole('article', { name: 'Review packet: Fix the VAT rounding' }),
      summary: screen.getByText('half up'),
      checks: within(screen.getByRole('list', { name: 'Checks the office ran' })).getAllByRole(
        'listitem',
      ).length,
      failed: screen.getByLabelText('Failed'),
      empty: screen.getByText('It printed nothing.'),
      branch: screen.getByText('cubo/vat'),
      tokens: screen.getByText('420K tokens'),
      room: screen.getByRole('link', { name: 'Open task room' }).getAttribute('href'),
    }).toEqual({
      items: ['AdaFix the VAT roundingBy Ada · 1 check failed', 'RuiLaterBy Rui · 1 check failed'],
      current: 'AdaFix the VAT roundingBy Ada · 1 check failed',
      packet: expect.anything(),
      summary: expect.anything(),
      checks: 2,
      failed: expect.anything(),
      empty: expect.anything(),
      branch: expect.anything(),
      tokens: expect.anything(),
      room: '/floors/floor-1/tasks/task-1',
    });
  });

  it('says which limit refused a check, as failed, in the user’s language', async () => {
    // Arrange
    const check = {
      title: 'Release',
      command: 'make release',
      passed: false,
      output: 'The office refused this, not the user.',
      refused: { kind: 'limit' as const, limit: 'No releases' },
    };
    renderReview([aPacket({ review: { ...REVIEW, checks: [check] } })]);
    const english = screen.getByText(/refused it/).textContent;

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getByText(/recusou o comando/).textContent;

    // Assert
    expect({ english, portuguese, agents: screen.queryByText(/not the user/) }).toEqual({
      english: 'The limit “No releases” refused it, so nothing started.',
      portuguese: 'O limite “No releases” recusou o comando, por isso nada arrancou.',
      agents: null,
    });
  });

  it('opens another packet from the list', async () => {
    // Arrange
    const tasks = [
      aPacket(),
      aPacket({
        id: 'task-2',
        title: 'Later',
        staffId: 'gone',
        worktree: undefined,
        review: { since: '2026-12-11T11:00:00.000Z', summary: '', checks: [] },
      }),
    ];
    const { user } = renderReview(tasks);

    // Act
    await user.click(screen.getByRole('button', { name: /^Later/ }));

    // Assert
    expect({
      url: locationSpy.current,
      packet: screen.getByRole('article', { name: 'Review packet: Later' }),
      by: screen.getAllByText('By someone').length,
      summary: screen.getByText('No summary: the last turn ended without a reply.'),
      checks: screen.getByText('This floor has no checks yet.'),
      addChecks: screen.getByRole('link', { name: 'Add checks' }).getAttribute('href'),
    }).toEqual({
      url: '/review?packet=task-2',
      packet: expect.anything(),
      by: 2,
      summary: expect.anything(),
      checks: expect.anything(),
      addChecks: '/floors/floor-1/rules?section=check',
    });
  });

  it('heads the page with work ready for review, in English and Portuguese, without the old waiting words', async () => {
    // Arrange
    renderReview([aPacket()]);
    const english = screen.getByText(/pull requests the office follows/).textContent;

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getByText(/pull requests que o escritório acompanha/).textContent;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ english, portuguese }).toEqual({
      english: 'Ready for review, and the pull requests the office follows until they merge.',
      portuguese:
        'Pronto para revisão, e os pull requests que o escritório acompanha até serem integrados.',
    });
  });

  it('says so when nothing waits, and counts how the week ended', () => {
    // Arrange
    const closedAt = new Date().toISOString();
    const tasks = [
      aTask({ id: 'a', status: 'closed', outcome: 'delivered', closedAt }),
      aTask({ id: 'b', status: 'closed', outcome: 'delivered', closedAt }),
      aTask({ id: 'c', status: 'closed', outcome: 'dropped', closedAt }),
    ];

    // Act
    renderReview(tasks);

    // Assert
    expect({
      empty: screen.getByText(/Nothing to review/),
      week: screen.getByText(/This week/).textContent,
    }).toEqual({
      empty: expect.anything(),
      week: 'This week: 2 delivered · 0 kept · 1 dropped',
    });
  });

  it('follows pull requests until they merge, and looks again on request', async () => {
    // Arrange
    const tasks = [
      aTask({
        id: 'open',
        title: 'Open one',
        status: 'idle',
        worktree: WORKTREE,
        following: { since: NOW, url: 'https://git.example/pull/7' },
      }),
      aTask({
        id: 'quiet',
        title: 'Closed one',
        staffId: 'gone',
        status: 'closed',
        following: { since: NOW },
      }),
    ];
    const { user, client } = renderReview(tasks);

    // Act
    await user.click(screen.getByRole('radio', { name: /Following/ }));
    await user.click(screen.getByRole('button', { name: 'Check now' }));
    await user.click(screen.getByRole('button', { name: 'Open task' }));

    // Assert
    const list = screen.getByRole('list', { name: 'Following' });
    expect({
      items: within(list).getAllByRole('listitem').length,
      link: within(list).getByRole('link', { name: 'Open pull request' }).getAttribute('href'),
      noAddress: within(list).getByText('Waiting for its address'),
      someone: within(list).getByText(/Opened by someone/),
      openTasks: within(list).getAllByRole('button', { name: 'Open task' }).length,
      command: client.commands.at(-1),
      url: locationSpy.current,
    }).toEqual({
      items: 2,
      link: 'https://git.example/pull/7',
      noAddress: expect.anything(),
      someone: expect.anything(),
      openTasks: 1,
      command: { name: 'reviews.follow', input: {} },
      url: '/review?queue=following&person=staff-1&task=open',
    });
  });

  it('shows what each lead reported of its pull request', async () => {
    // Arrange
    const report = (state: 'open' | 'merged', more: object) => ({
      since: NOW,
      report: { state, reportedAt: NOW, ...more },
    });
    const tasks = [
      aTask({
        id: 'a',
        title: 'A',
        status: 'idle',
        worktree: WORKTREE,
        following: report('open', { checks: 'failing' }),
      }),
      aTask({
        id: 'b',
        title: 'B',
        status: 'idle',
        worktree: WORKTREE,
        following: report('merged', { nextRun: 'red' }),
      }),
      aTask({
        id: 'c',
        title: 'C',
        status: 'idle',
        worktree: WORKTREE,
        following: report('open', {}),
      }),
    ];

    // Act
    renderReview(tasks, { route: '/review?queue=following' });

    // Assert
    expect(
      screen
        .getAllByRole('list', { name: 'What its lead reported' })
        .map((group) => group.textContent),
    ).toEqual(['OpenChecks fail', 'MergedNext run red', 'Open']);
  });

  it('says so when no pull request is followed, and goes back to the waiting packets', async () => {
    // Arrange
    const { user } = renderReview([], { route: '/review?queue=following' });
    const empty = screen.getByText('No pull requests to follow.');

    // Act
    await user.click(screen.getByRole('radio', { name: /Waiting/ }));
    await user.click(screen.getByRole('radio', { name: /Waiting/ }));

    // Assert
    expect({ empty, url: locationSpy.current }).toEqual({
      empty: expect.anything(),
      url: '/review?queue=waiting',
    });
  });

  it('lists the files nobody committed, and offers only to commit them first, then merge, ask for a pull request or keep', async () => {
    // Arrange
    const uncommitted = { paths: ['src/new.ts', 'README.md'], count: 3 };
    const { user, client } = renderReview([aPacket({ review: { ...REVIEW, uncommitted } })]);
    const note = screen.getByText('3 files were not committed');
    const listed = screen.getByRole('list', { name: '3 files were not committed' });
    const plain = ['Merge into main', 'Ask for a pull request', 'Keep as branch'].filter((name) =>
      screen.queryByRole('button', { name }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Commit and merge into main' }));
    await user.click(screen.getByRole('button', { name: 'Commit and ask for a pull request' }));
    await user.click(screen.getByRole('button', { name: 'Commit and keep as branch' }));

    // Assert
    expect({
      note: note.textContent,
      listed: listed.textContent,
      plain,
      commands: client.commands,
    }).toEqual({
      note: '3 files were not committed',
      listed: 'src/new.tsREADME.mdand 1 more',
      plain: [],
      commands: [
        { name: 'tasks.ship', input: { taskId: 'task-1', way: 'merge', commit: true } },
        { name: 'tasks.ship', input: { taskId: 'task-1', way: 'pullRequest', commit: true } },
        { name: 'tasks.keep', input: { taskId: 'task-1', commit: true } },
      ],
    });
  });

  it('says a merge conflicted, in which files, and sends the work back to its person to resolve', async () => {
    // Arrange
    const mergeConflict = { into: 'main', files: ['CHANGELOG.md'] };
    const { user, client } = renderReview([aPacket({ review: { ...REVIEW, mergeConflict } })]);
    const note = screen.getByText(/conflicts with main/);

    // Act
    await user.click(screen.getByRole('button', { name: 'Send back to resolve' }));

    // Assert
    expect({ note: note.textContent, commands: client.commands }).toEqual({
      note: 'This branch conflicts with main in CHANGELOG.md. Keep it as a branch, or send it back to Ada to resolve.',
      commands: [
        {
          name: 'tasks.send',
          input: {
            taskId: 'task-1',
            text: [
              '[Review] Merging cubo/vat into main conflicts in:',
              '- CHANGELOG.md',
              'Merge main into your branch, resolve the conflicts, commit the result, and tell me when it is done.',
            ].join('\n'),
          },
        },
      ],
    });
  });

  it('highlights keeping the branch, not merging it again, after a merge conflicted', async () => {
    // Arrange
    const mergeConflict = { into: 'main', files: ['CHANGELOG.md'] };

    // Act
    renderReview([aPacket({ review: { ...REVIEW, mergeConflict } })]);
    await settle();

    // Assert
    const highlighted = (name: RegExp) =>
      screen.getByRole('button', { name }).classList.contains('bg-primary');
    expect({ keep: highlighted(/^Keep/), merge: highlighted(/^Merge/) }).toEqual({
      keep: true,
      merge: false,
    });
  });

  it('says one file was not committed, and commits before merging into a base it does not know', async () => {
    // Arrange
    const uncommitted = { paths: ['src/new.ts'], count: 1 };

    // Act
    renderReview([aPacket({ review: { ...REVIEW, uncommitted } })], { git: false });
    await settle();

    // Assert
    expect({
      note: screen.getByText('1 file was not committed').textContent,
      merge: screen.getByRole('button', { name: 'Commit and merge' }),
    }).toEqual({ note: '1 file was not committed', merge: expect.anything() });
  });

  it('ships the work on a git floor: merge, pull request or keep, and drops it', async () => {
    // Arrange
    const { user, client } = renderReview([aPacket()]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Merge into main' }));
    await user.click(screen.getByRole('button', { name: 'Ask for a pull request' }));
    await user.click(screen.getByRole('button', { name: 'Keep as branch' }));
    await user.click(screen.getByRole('button', { name: 'Drop' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.ship', input: { taskId: 'task-1', way: 'merge' } },
      { name: 'tasks.ship', input: { taskId: 'task-1', way: 'pullRequest' } },
      { name: 'tasks.keep', input: { taskId: 'task-1' } },
      { name: 'tasks.drop', input: { taskId: 'task-1' } },
    ]);
  });

  it('offers only to close a packet the office read as an answer', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.artifacts['task-1'] = { files: [], truncated: false };
    const { user } = renderReview([aPacket({ review: { ...REVIEW, answer: true } })], { client });
    const close = await screen.findByRole('button', { name: 'Close, I read the answer' });
    const offered = ['Merge into main', 'Ask for a pull request', 'Keep as branch', 'Drop'].filter(
      (name) => screen.queryByRole('button', { name }),
    );

    // Act
    await user.click(close);

    // Assert
    expect({ offered, commands: client.commands }).toEqual({
      offered: [],
      commands: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
    });
  });

  it('still offers to ship a packet the office did not read as an answer, though no changed file is listed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.artifacts['task-1'] = { files: [], truncated: false };

    // Act
    renderReview([aPacket()], { client, specChanges: [aSpecChange()] });
    await screen.findByText('No changes to show.');

    // Assert
    expect({
      close: screen.queryByRole('button', { name: 'Close, I read the answer' }),
      merge: screen.getByRole('button', { name: 'Merge into main' }),
    }).toEqual({ close: null, merge: expect.anything() });
  });

  it('says the changes could not be read, and keeps every button, when the list is not known or fails', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.artifacts['task-1'] = { files: [], truncated: false, known: false };

    // Act
    const { unmount } = renderReview([aPacket()], { client });
    const unknown = await screen.findByText('The changes could not be read.');
    const merge = screen.getByRole('button', { name: 'Merge into main' });
    unmount();
    renderReview([aPacket({ id: 'task-2' })], { client });
    const failed = await screen.findByText('The changes could not be read.');

    // Assert
    expect({ unknown, merge, failed }).toEqual({
      unknown: expect.anything(),
      merge: expect.anything(),
      failed: expect.anything(),
    });
  });

  it('reads the changes again when a merge or a keep is refused, so Changes shows what can be read now', async () => {
    // Arrange: the changes could not be read when Review opened; then the worktree can be read, and has a file nobody
    // committed, so the office refuses the merge and the keep.
    const client = new FakeOfficeClient();
    client.artifacts['task-1'] = { files: [], truncated: false, known: false };
    const refused = Fail(new OfficeFailure({ name: 'UncommittedWorkFailure', count: 1 }));
    client.commandResults['tasks.ship'] = refused;
    client.commandResults['tasks.keep'] = refused;
    const { user } = renderReview([aPacket()], { client });
    await screen.findByText('The changes could not be read.');
    client.artifacts['task-1'] = {
      files: [{ path: 'src/vat.ts', change: 'changed' }],
      truncated: false,
    };

    // Act
    await user.click(screen.getByRole('button', { name: 'Merge into main' }));
    const afterMerge = await screen.findByText('src/vat.ts');
    client.artifacts['task-1'] = {
      files: [{ path: 'src/rates.ts', change: 'new' }],
      truncated: false,
    };
    await user.click(screen.getByRole('button', { name: 'Keep as branch' }));
    const afterKeep = await screen.findByText('src/rates.ts');

    // Assert
    expect({
      afterMerge,
      afterKeep,
      unknown: screen.queryByText('The changes could not be read.'),
    }).toEqual({ afterMerge: expect.anything(), afterKeep: expect.anything(), unknown: null });
  });

  it('keeps every button of a race attempt that changed no file, to keep one attempt and ship it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.artifacts['task-1'] = { files: [], truncated: false };
    client.artifacts.b = { files: [], truncated: false };
    const race = (attempt: number) => ({ id: 'race-1', attempt, of: 2 });
    renderReview([aPacket({ race: race(1) }), aPacket({ id: 'b', race: race(2) })], {
      client,
      route: '/review?packet=task-1',
    });
    await screen.findByText('No changes to show.');

    // Act
    const offered = [
      'Merge into main',
      'Ask for a pull request',
      'Keep as branch',
      'Drop',
      'Keep this one',
    ].filter((name) => screen.queryAllByRole('button', { name }).length > 0);
    const closeAnswer = screen.queryByRole('button', { name: 'Close, I read the answer' });

    // Assert
    expect({ offered, closeAnswer }).toEqual({
      closeAnswer: null,
      offered: [
        'Merge into main',
        'Ask for a pull request',
        'Keep as branch',
        'Drop',
        'Keep this one',
      ],
    });
  });

  it('merges without naming a base the floor does not know', async () => {
    // Arrange
    const tasks = [aPacket()];

    // Act
    renderReview(tasks, { git: false });

    await settle();

    // Assert
    expect(screen.getByRole('button', { name: 'Merge' })).toBeInTheDocument();
  });

  it('offers no ship, keep or drop for the floor director’s desk, on a git floor or a folder floor', async () => {
    // Act
    const { unmount } = renderReview([aPacket({ desk: true })]);
    await settle();
    const onGit = ['Merge into main', 'Ask for a pull request', 'Keep as branch', 'Drop'].filter(
      (name) => screen.queryByRole('button', { name }),
    );
    unmount();
    renderReview([aPacket({ desk: true, worktree: undefined })], { git: false });
    await settle();
    const onFolder = ['Accept', 'Drop'].filter((name) => screen.queryByRole('button', { name }));

    // Assert
    expect({ onGit, onFolder }).toEqual({ onGit: [], onFolder: [] });
  });

  it('accepts the work on a folder floor', async () => {
    // Arrange
    const { user, client } = renderReview([aPacket({ worktree: undefined })], { git: false });

    // Act
    await user.click(screen.getByRole('button', { name: 'Accept' }));

    // Assert
    expect({
      command: client.commands,
      keep: screen.queryByRole('button', { name: 'Keep as branch' }),
    }).toEqual({
      command: [{ name: 'tasks.ship', input: { taskId: 'task-1', way: 'accept' } }],
      keep: null,
    });
  });

  it('holds the buttons while a decision is on its way', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('tasks.drop');
    const { user } = renderReview([aPacket()], { client });

    // Act
    await user.click(screen.getByRole('button', { name: 'Drop' }));
    const disabled = screen
      .getByRole('button', { name: 'Merge into main' })
      .hasAttribute('disabled');
    client.releaseCommands();

    // Assert
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Merge into main' })).toBeEnabled(),
    );
    expect(disabled).toBe(true);
  });

  it('asks for changes with a note alone', async () => {
    // Arrange
    const { user, client } = renderReview([aPacket()]);
    const button = screen.getByRole('button', { name: 'Request changes' });
    const before = button.hasAttribute('disabled');

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Note for Ada' }), 'Use banker’s rounding');
    await user.click(button);

    // Assert
    expect({
      before,
      command: client.commands.at(-1),
      note: screen.getByRole('textbox', { name: 'Note for Ada' }),
    }).toEqual({
      before: true,
      command: {
        name: 'tasks.send',
        input: { taskId: 'task-1', text: '[Review] Changes requested.\nUse banker’s rounding' },
      },
      note: expect.objectContaining({ value: '' }),
    });
  });
});

describe('ReviewPacket notebook', () => {
  it('shows what the task proposes for the floor notebook, to keep with the work', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const notebook = [
      anEntry({
        id: 'mine',
        kept: false,
        text: 'VAT is rounded per line.',
        source: { kind: 'task', taskId: 'task-1', title: 'Fix the VAT rounding', name: 'Rita' },
      }),
      anEntry({
        id: 'kept',
        text: 'Kept already.',
        source: { kind: 'task', taskId: 'task-1', title: 'x' },
      }),
      anEntry({
        id: 'other',
        kept: false,
        text: 'Other task.',
        source: { kind: 'task', taskId: 'task-9', title: 'y' },
      }),
      anEntry({ id: 'yours', kept: false, text: 'Yours.' }),
    ];
    const { user } = renderReview([aPacket()], { client, notebook });
    const section = screen.getByRole('region', {
      name: 'What Ada proposes for the floor notebook',
    });

    // Act
    await user.click(within(section).getByRole('button', { name: 'Keep' }));

    // Assert
    expect({
      entries: within(section)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      sent: client.commands.map((command) => [command.name, command.input]),
    }).toEqual({
      entries: ['VAT is rounded per line.'],
      sent: [['notebook.keep', { entryId: 'mine' }]],
    });
  });
});

describe('ReviewPacket scripts', () => {
  it('shows the scripts the task proposes to keep, to keep with the work', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const scripts = [
      aKeptScript({
        id: 'mine',
        kept: false,
        name: 'vat-check',
        source: { kind: 'task', taskId: 'task-1', title: 'Fix the VAT rounding', name: 'Rita' },
      }),
      aKeptScript({ id: 'kept', source: { kind: 'task', taskId: 'task-1', title: 'x' } }),
      aKeptScript({
        id: 'other',
        kept: false,
        name: 'other',
        source: { kind: 'task', taskId: 'task-9', title: 'y' },
      }),
      aKeptScript({ id: 'yours', kept: false, name: 'yours' }),
    ];
    const { user } = renderReview([aPacket()], { client, scripts });
    const section = screen.getByRole('region', { name: 'Scripts Ada proposes to keep' });

    // Act
    await user.click(within(section).getByRole('button', { name: 'Keep' }));

    // Assert
    expect({
      scripts: within(section)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label')),
      sent: client.commands.map((command) => [command.name, command.input]),
    }).toEqual({
      scripts: ['vat-check'],
      sent: [['scripts.keep', { scriptId: 'mine' }]],
    });
  });
});

describe('ReviewPacket tool proposals', () => {
  it('shows the card of each tool the task asked for, as its conversation does', async () => {
    // Arrange
    const toolProposals = [
      aToolProposal({ approveOffered: true }),
      aToolProposal({ id: 'other', tool: 'rg', taskIds: ['task-9'] }),
    ];

    // Act
    renderReview([aPacket()], { toolProposals });

    // Assert
    expect(await screen.findByRole('region', { name: 'Tool proposal: jq' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve install' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tool proposal: rg' })).toBeNull();
  });
});

describe('ReviewPacket library proposals', () => {
  const elsewhere = { taskId: 'task-9', taskTitle: 'y' };

  it('shows the agent types and skills the task wrote, and none of another task', async () => {
    // Arrange
    const options = {
      agentTypeProposals: [
        anAgentTypeProposal(),
        anAgentTypeProposal({ id: 'other-type', title: 'Other Type', proposal: elsewhere }),
      ],
      skillProposals: [
        aSkillProposal(),
        aSkillProposal({ id: 'other-skill', proposal: elsewhere }),
      ],
    };

    // Act
    renderReview([aPacket()], options);
    await settle();

    // Assert
    const names = (heading: string) =>
      within(screen.getByRole('region', { name: heading }))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label'))
        .filter((label) => label !== null);
    expect({
      agentTypes: names('Agent types Ada wrote'),
      skills: names('Skills Ada wrote'),
    }).toEqual({ agentTypes: ['Doc Writer'], skills: ['vat-rules'] });
  });

  it('shows neither section when only another task wrote proposals', async () => {
    // Arrange
    const options = {
      agentTypeProposals: [anAgentTypeProposal({ proposal: elsewhere })],
      skillProposals: [aSkillProposal({ proposal: elsewhere })],
    };

    // Act
    renderReview([aPacket()], options);
    await settle();

    // Assert
    expect({
      agentTypes: screen.queryByRole('region', { name: 'Agent types Ada wrote' }),
      skills: screen.queryByRole('region', { name: 'Skills Ada wrote' }),
    }).toEqual({ agentTypes: null, skills: null });
  });

  it('keeps a skill with the work', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderReview([aPacket()], { client, skillProposals: [aSkillProposal()] });

    // Act
    await user.click(screen.getByRole('button', { name: 'Keep vat-rules' }));

    // Assert
    expect(client.commands.map((command) => [command.name, command.input])).toEqual([
      ['libraryProposals.keep', { kind: 'skill', id: 'vat-rules' }],
    ]);
  });
});

describe('ReviewPacket race', () => {
  const race = (attempt: number, of = 4) => ({ id: 'race-1', attempt, of });

  it('sets a race’s attempts side by side, to look at each and keep one', async () => {
    // Arrange
    const tasks = [
      aPacket({ race: race(1), tokens: 120_000 }),
      aPacket({
        id: 'b',
        staffId: 'staff-2',
        race: race(2),
        review: { since: NOW, summary: '', checks: [] },
      }),
      aTask({ id: 'c', staffId: 'staff-9', status: 'working', race: race(3) }),
      aTask({ id: 'd', status: 'closed', outcome: 'dropped', race: race(4) }),
    ];
    const { user, client } = renderReview(tasks, { route: '/review?packet=task-1' });
    const attempts = screen.getByRole('list', { name: 'The race’s attempts' });
    const attempt = (n: number) =>
      within(attempts).getByRole('listitem', { name: `Attempt ${n} of 4` });
    const texts = (n: number) => [
      attempt(n).querySelector('[data-state]')?.textContent,
      ...within(attempt(n))
        .queryAllByRole('button')
        .concat(within(attempt(n)).queryAllByRole('link'))
        .map((each) => each.textContent),
    ];

    // Act
    const seen = {
      queue: within(screen.getByRole('list', { name: 'Waiting' })).getByText(/Attempt 1 of 4/)
        .textContent,
      title: screen.getByRole('region', { name: 'A race of 4 attempts' }).querySelector('p')
        ?.textContent,
      first: [...texts(1), within(attempt(1)).getByText('Looking at it').textContent],
      firstChecks: within(attempt(1)).getByText('1 of 2 checks passed').textContent,
      second: [...texts(2), within(attempt(2)).getByText('No checks').textContent, 'No summary'],
      secondSummary: within(attempt(2)).getByText('No summary').textContent,
      third: [...texts(3), within(attempt(3)).getByText('By someone').textContent],
      fourth: texts(4),
    };
    await user.click(within(attempt(2)).getByRole('button', { name: 'Keep this one' }));
    await user.click(within(attempt(2)).getByRole('link', { name: 'Look at it' }));

    // Assert
    expect({
      ...seen,
      sent: client.commands.map((command) => [command.name, command.input]),
      url: locationSpy.current,
    }).toEqual({
      queue: expect.stringContaining('By Ada · Attempt 1 of 4'),
      title: expect.stringContaining('Keep the one you like'),
      first: ['Ready for review', 'Keep this one', 'Looking at it'],
      firstChecks: '1 of 2 checks passed',
      second: ['Ready for review', 'Keep this one', 'Look at it', 'No checks', 'No summary'],
      secondSummary: 'No summary',
      third: ['Working', 'By someone'],
      fourth: ['Dropped'],
      sent: [['tasks.keepAttempt', { taskId: 'b' }]],
      url: '/review?packet=b',
    });
  });

  it('offers no choice once an attempt is kept', async () => {
    // Act
    renderReview([
      aPacket({ race: race(1, 2) }),
      aTask({ id: 'b', status: 'closed', outcome: 'dropped', race: race(2, 2) }),
    ]);

    await settle();

    // Assert
    expect(screen.queryByRole('button', { name: 'Keep this one' })).toBeNull();
  });

  it('offers no choice when the only other attempt failed: a failed attempt is not still working', async () => {
    // Act
    renderReview([
      aPacket({ race: race(1, 2) }),
      aTask({ id: 'b', status: 'failed', race: race(2, 2) }),
    ]);

    await settle();

    // Assert
    expect(screen.queryByRole('button', { name: 'Keep this one' })).toBeNull();
  });
});

describe('ReviewPacket changes', () => {
  it('opens a file to its changes and sends the line comments to the lead', async () => {
    // Arrange
    const client = changedClient();
    const { user } = renderReview([aPacket()], { client });
    await user.click(await screen.findByRole('button', { name: /src\/vat\.ts/ }));
    const table = await screen.findByRole('table', { name: 'Changes to src/vat.ts' });

    // Act
    await user.click(within(table).getByRole('button', { name: 'Comment on line 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment on line 2' }), 'Why 3?{Enter}');
    await user.click(within(table).getByRole('button', { name: 'Comment on line 1' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment on line 1' }), 'Fine');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));
    await user.click(screen.getByRole('button', { name: 'Send 2 comments to Ada' }));

    // Assert
    expect({
      command: client.commands.at(-1),
      cleared: screen.queryByText('Why 3?'),
      requests: client.fileRequests,
    }).toEqual({
      command: {
        name: 'tasks.send',
        input: {
          taskId: 'task-1',
          text: '[Review] Changes requested.\n- src/vat.ts, line 1: Fine\n- src/vat.ts, line 2: Why 3?',
        },
      },
      cleared: null,
      requests: ['files task-1', 'diff task-1:src/vat.ts'],
    });
  });

  it('counts the comments on a file, and removes or cancels one', async () => {
    // Arrange
    const client = changedClient();
    const { user } = renderReview([aPacket()], { client });
    await user.click(await screen.findByRole('button', { name: /src\/vat\.ts/ }));
    const table = await screen.findByRole('table', { name: 'Changes to src/vat.ts' });
    await user.click(within(table).getByRole('button', { name: 'Comment on line 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment on line 2' }), 'Why 3?{Enter}');
    const counted = screen.getByText('1 comment');

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove the comment on line 2' }));
    await user.click(within(table).getByRole('button', { name: 'Comment on line 1' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment on line 1' }), '   {Enter}');
    await user.keyboard('{Escape}');
    await user.click(within(table).getByRole('button', { name: 'Comment on line 2' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({
      counted,
      count: screen.queryByText('1 comment'),
      drafts: screen.queryByRole('textbox', { name: /Comment on line/ }),
    }).toEqual({ counted: expect.anything(), count: null, drafts: null });
  });

  it('keeps the comments when sending them fails', async () => {
    // Arrange
    const client = changedClient();
    client.commandResults['tasks.send'] = Fail(new OfficeFailure({ name: 'TaskBusy' }));
    const { user } = renderReview([aPacket()], { client });
    await user.click(await screen.findByRole('button', { name: /src\/vat\.ts/ }));
    const table = await screen.findByRole('table', { name: 'Changes to src/vat.ts' });
    await user.click(within(table).getByRole('button', { name: 'Comment on line 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment on line 2' }), 'Why 3?{Enter}');

    // Act
    await user.click(screen.getByRole('button', { name: 'Send 1 comment to Ada' }));

    // Assert
    expect(screen.getByText('Why 3?')).toBeInTheDocument();
  });

  it('says why a file’s changes cannot be shown, and closes it again', async () => {
    // Arrange
    const client = changedClient();
    const { user } = renderReview([aPacket()], { client });
    const logo = await screen.findByRole('button', { name: /logo\.png/ });

    // Act
    await user.click(logo);
    const binary = await screen.findByText('A binary file: its changes cannot be shown.');
    await user.click(logo);

    // Assert
    expect({ binary, closed: logo.getAttribute('aria-expanded') }).toEqual({
      binary: expect.anything(),
      closed: 'false',
    });
  });

  it('shows a file the server cannot compare as unchanged, and one too large as such', async () => {
    // Arrange
    const client = changedClient();
    const many = (letter: string) =>
      Array.from({ length: 2100 }, (_, index) => `${letter}${index}`).join('\n');
    client.taskDiffs['task-1:logo.png'] = { kind: 'text', before: many('a'), after: many('b') };
    delete client.taskDiffs['task-1:src/vat.ts'];
    const { user } = renderReview([aPacket()], { client });

    // Act
    await user.click(await screen.findByRole('button', { name: /src\/vat\.ts/ }));
    const none = await screen.findByText('No changes in this file.');
    await user.click(screen.getByRole('button', { name: /logo\.png/ }));

    // Assert
    expect({ none, large: await screen.findByText('Too large to compare here.') }).toEqual({
      none: expect.anything(),
      large: expect.anything(),
    });
  });

  it('shows a loading line while a diff comes', async () => {
    // Arrange
    const client = changedClient();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const diff = client.taskDiff.bind(client);
    client.taskDiff = async (taskId, path) => {
      await gate;
      return diff(taskId, path);
    };
    const { user } = renderReview([aPacket()], { client });

    // Act
    await user.click(await screen.findByRole('button', { name: /src\/vat\.ts/ }));
    const loading = screen.getByText('Loading…');
    release();

    // Assert
    expect({ loading, table: await screen.findByRole('table') }).toEqual({
      loading: expect.anything(),
      table: expect.anything(),
    });
  });

  it('says there is nothing to show when the listing is empty', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.artifacts['task-2'] = { files: [], truncated: false };

    // Act
    renderReview([aPacket({ id: 'task-2' })], { client });

    // Assert
    expect(await screen.findByText('No changes to show.')).toBeInTheDocument();
  });

  it('ignores a listing that arrives after the packet changed', async () => {
    // Arrange
    const client = changedClient();
    const { unmount } = renderReview([aPacket()], { client });

    // Act
    unmount();
    await Promise.resolve();

    // Assert
    expect(client.fileRequests).toEqual(['files task-1']);
  });
});

describe('ReviewPacket copies', () => {
  const COPY = {
    taskId: 'task-1',
    source: '/work/orders-api',
    path: '/office/copies/task-1/files',
  };

  it('asks for a version of each file the floor changed too, and accepts with the picks', async () => {
    // Arrange
    const review = {
      ...REVIEW,
      conflicts: [
        { path: 'README.md', kind: 'lines' as const },
        { path: 'logo.png', kind: 'whole' as const },
      ],
    };
    const { user, client } = renderReview([aPacket({ worktree: undefined, copy: COPY, review })], {
      git: false,
    });
    const accept = screen.getByRole('button', { name: 'Accept' });
    const before = accept.hasAttribute('disabled');

    // Act
    const readme = screen.getByRole('radiogroup', { name: 'Version of README.md to keep' });
    await user.click(within(readme).getByRole('radio', { name: 'Take Ada’s' }));
    await user.click(within(readme).getByRole('radio', { name: 'Take Ada’s' }));
    const logo = screen.getByRole('radiogroup', { name: 'Version of logo.png to keep' });
    await user.click(within(logo).getByRole('radio', { name: 'Keep the floor’s' }));
    await user.click(screen.getByRole('button', { name: 'Accept' }));

    // Assert
    expect({
      before,
      copy: screen.getByTitle(COPY.path).textContent,
      kinds: [
        screen.getByText('Both changed the same lines.'),
        screen.getByText(/not text that merges/),
      ].length,
      commands: client.commands,
    }).toEqual({
      before: true,
      copy: 'Own copy',
      kinds: 2,
      commands: [
        {
          name: 'tasks.ship',
          input: {
            taskId: 'task-1',
            way: 'accept',
            picks: { 'README.md': 'task', 'logo.png': 'floor' },
          },
        },
      ],
    });
  });

  it('lists the files another program holds, and accepts again once it closed', async () => {
    // Arrange
    const review = { ...REVIEW, locked: ['notes.xlsx'] };
    const { user, client } = renderReview([aPacket({ worktree: undefined, copy: COPY, review })], {
      git: false,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Accept' }));

    // Assert
    expect({
      locked: within(screen.getByRole('list', { name: 'Files in use' })).getByText('notes.xlsx'),
      conflicts: screen.queryByText('Changed on the floor too'),
      commands: client.commands,
    }).toEqual({
      locked: expect.anything(),
      conflicts: null,
      commands: [{ name: 'tasks.ship', input: { taskId: 'task-1', way: 'accept' } }],
    });
  });

  it.each([
    ['linux', 'run this in a terminal', true],
    ['windows', 'Properties > Security > Edit', false],
  ] as const)(
    'lists the files Cubo may not write on %s, with how to give access',
    async (system, says, command) => {
      // Arrange
      const fix = `sudo chown -R "$USER" '/work/notes/a.md'`;
      const refused = {
        folder: '/work/notes',
        paths: ['/work/notes/a.md'],
        more: 2,
        system,
        ...(command ? { fix } : {}),
      };

      // Act
      renderReview([aPacket({ worktree: undefined, copy: COPY, review: { ...REVIEW, refused } })], {
        git: false,
      });

      await settle();

      // Assert
      const list = screen.getByRole('list', { name: 'Cubo may not write these files' });
      expect({
        paths: within(list)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
        says: screen.getByText((text) => text.includes(says)) !== null,
        fix: screen.queryByText(fix) !== null,
      }).toEqual({ paths: ['/work/notes/a.md', 'and 2 more'], says: true, fix: command });
      expect(screen.queryByRole('note')).toBeNull();
    },
  );

  it('warns that a fix for the folder the refused files share changes everything in it', async () => {
    // Arrange
    const refused = {
      folder: '/work/notes',
      paths: ['/work/notes/gen/a.md'],
      more: 24,
      system: 'linux' as const,
      fix: `sudo chown -R "$USER" '/work/notes/gen'`,
      shared: '/work/notes/gen',
    };

    // Act
    renderReview([aPacket({ worktree: undefined, copy: COPY, review: { ...REVIEW, refused } })], {
      git: false,
    });

    await settle();

    // Assert
    expect(
      screen.getByRole('note', { name: 'This command changes the whole folder' }),
    ).toHaveTextContent(
      'the command covers /work/notes/gen: it changes the owner and permissions of everything inside it',
    );
  });
});

describe('ReviewPacket spec', () => {
  const BASE: SpecRequirement = {
    id: 'req-2',
    title: 'Refunds',
    statement: 'A refund is paid within a week.',
    scenarios: [],
  };

  const mark = (scenarioId: string, outcome: ScenarioMark['outcome']): ScenarioMark => ({
    scenarioId,
    outcome,
    evidence: `test ${scenarioId}`,
    by: 'Ada',
    taskId: 'task-1',
    at: NOW,
  });

  /** An add with two scenarios and a change of Refunds with one: three scenarios, two verified and one failed. */
  function aChange(overrides: Partial<SpecChangeView> = {}): SpecChangeView {
    const add = aSpecChange().deltas[0]!;
    return aSpecChange({
      deltas: [
        add,
        {
          id: 'delta-2',
          kind: 'change',
          capabilityId: 'capability-1',
          requirementId: 'req-2',
          title: 'Refunds',
          statement: 'A refund is paid within a day.',
          scenarios: [{ id: 'scenario-3', when: 'a refund is asked', then: 'it is paid in a day' }],
          base: BASE,
        },
      ],
      marks: [
        mark('scenario-1', 'verified'),
        mark('scenario-2', 'failed'),
        mark('scenario-3', 'verified'),
      ],
      ...overrides,
    });
  }

  const GIT_BUTTONS = ['Merge into main', 'Ask for a pull request', 'Keep as branch', 'Drop'];

  const disabled = (names: readonly string[]) =>
    names.filter((name) => screen.getByRole('button', { name }).hasAttribute('disabled'));

  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  describe('happy path', () => {
    it('shows the change with its marks, evidence and tally, and failed scenarios hold no button', async () => {
      // Arrange
      const change = aChange({ changedAfterApproval: true });

      // Act
      renderReview([aPacket()], { specChanges: [change] });

      await settle();

      // Assert
      const section = screen.getByRole('region', { name: 'Intended change to the floor’s spec' });
      const heading = within(section).getByRole('heading', {
        name: 'Intended change to the floor’s spec',
      }).parentElement!;
      expect({
        tally: within(heading).getByText('2 of 3 scenarios verified').tagName,
        changedAfterApproval: within(heading).getByText('Changed after approval').dataset.slot,
        tallies: within(section).getAllByText(/scenarios? verified/).length,
        evidence: within(section).getByText('test scenario-2').tagName,
        failed: within(section).getByText('Failed').dataset.slot,
        refunds: within(section).getByRole('listitem', { name: 'Refunds' }).textContent,
        outOfDate: within(section).queryByText('Out of date'),
        disabled: disabled(GIT_BUTTONS),
      }).toEqual({
        tally: 'SPAN',
        changedAfterApproval: 'badge',
        tallies: 1,
        evidence: 'SPAN',
        failed: 'badge',
        refunds: expect.stringContaining('Verifiedtest scenario-3'),
        outOfDate: null,
        disabled: [],
      });
    });

    it('leaves every button free while no scenario is checked yet', async () => {
      // Act
      renderReview([aPacket()], { specChanges: [aChange({ marks: [] })] });

      await settle();

      // Assert
      expect({
        unchecked: screen.getAllByText('Not checked yet').length,
        tally: screen.getByText('0 of 3 scenarios verified').tagName,
        disabled: disabled(GIT_BUTTONS),
      }).toEqual({ unchecked: 3, tally: 'SPAN', disabled: [] });
    });

    it('holds merge and pull request until each out-of-date delta is picked, and ships with the picks', async () => {
      // Arrange
      const change = aChange({ outdated: ['delta-1', 'delta-2'] });
      const { user, client } = renderReview([aPacket()], { specChanges: [change] });
      const before = disabled(GIT_BUTTONS);

      // Act
      await user.click(
        within(
          screen.getByRole('radiogroup', { name: 'What to do with A paid order is confirmed' }),
        ).getByRole('radio', { name: 'Apply anyway' }),
      );
      const half = disabled(GIT_BUTTONS);
      const refunds = screen.getByRole('radiogroup', { name: 'What to do with Refunds' });
      await user.click(within(refunds).getByRole('radio', { name: 'Skip' }));
      await user.click(within(refunds).getByRole('radio', { name: 'Skip' }));
      const after = disabled(GIT_BUTTONS);
      await user.click(screen.getByRole('button', { name: 'Merge into main' }));

      // Assert
      expect({
        before,
        half,
        after,
        notes: screen.getAllByText('Out of date').length,
        commands: client.commands,
      }).toEqual({
        before: ['Merge into main', 'Ask for a pull request'],
        half: ['Merge into main', 'Ask for a pull request'],
        after: [],
        notes: 2,
        commands: [
          {
            name: 'tasks.ship',
            input: {
              taskId: 'task-1',
              way: 'merge',
              specPicks: { 'delta-1': 'apply', 'delta-2': 'skip' },
            },
          },
        ],
      });
    });

    it('says why shipping waits while an out-of-date delta has no pick, and stops once each has one', async () => {
      // Arrange
      const { user } = renderReview([aPacket()], {
        specChanges: [aChange({ outdated: ['delta-2'] })],
      });
      const hint =
        'Merge, pull request and accept wait until each out-of-date change is applied anyway or skipped.';
      const before = screen.queryByText(hint)?.isConnected;

      // Act
      await user.click(
        within(screen.getByRole('radiogroup', { name: 'What to do with Refunds' })).getByRole(
          'radio',
          { name: 'Skip' },
        ),
      );

      // Assert
      expect({ before, after: screen.queryByText(hint) }).toEqual({ before: true, after: null });
    });

    it('ships only the picks of deltas still out of date', async () => {
      // Arrange
      const change = aChange({ outdated: ['delta-1', 'delta-2'] });
      const { user, client } = renderReview([aPacket()], { specChanges: [change] });
      for (const name of ['What to do with A paid order is confirmed', 'What to do with Refunds']) {
        await user.click(
          within(screen.getByRole('radiogroup', { name })).getByRole('radio', { name: 'Skip' }),
        );
      }
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({
            spec: [aCapability()],
            specChanges: [{ ...change, outdated: ['delta-2'] }],
            floors: [aFloor({ git: { baseBranch: 'main' } })],
            staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
            tasks: [aPacket()],
          }),
        }),
      );

      // Act
      await user.click(await screen.findByRole('button', { name: 'Merge into main' }));

      // Assert
      expect(client.commands).toEqual([
        {
          name: 'tasks.ship',
          input: { taskId: 'task-1', way: 'merge', specPicks: { 'delta-2': 'skip' } },
        },
      ]);
    });

    it('holds accept on a folder floor until picked, and counts a pick made before', async () => {
      // Arrange
      const unpicked = aChange({ outdated: ['delta-2'] });
      const { unmount } = renderReview([aPacket({ worktree: undefined })], {
        git: false,
        specChanges: [unpicked],
      });
      const held = disabled(['Accept', 'Drop']);
      unmount();
      const picked = aChange({ outdated: ['delta-2'], picks: { 'delta-2': 'skip' } });
      const { user, client } = renderReview([aPacket({ worktree: undefined })], {
        git: false,
        specChanges: [picked],
      });

      // Act
      const skip = within(
        screen.getByRole('radiogroup', { name: 'What to do with Refunds' }),
      ).getByRole('radio', { name: 'Skip' });
      await user.click(screen.getByRole('button', { name: 'Accept' }));

      // Assert
      expect({
        held,
        skip: skip.getAttribute('aria-checked'),
        commands: client.commands,
      }).toEqual({
        held: ['Accept'],
        skip: 'true',
        commands: [{ name: 'tasks.ship', input: { taskId: 'task-1', way: 'accept' } }],
      });
    });

    it('speaks European Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      const removal = {
        id: 'delta-3',
        kind: 'remove',
        capabilityId: 'capability-1',
        requirementId: 'req-3',
        why: 'Coupons are gone.',
        base: { ...BASE, id: 'req-3', title: 'Coupons' },
      } as const;
      const change = aChange();
      renderReview([aPacket()], {
        specChanges: [{ ...change, deltas: [...change.deltas, removal], outdated: ['delta-3'] }],
      });

      await settle();

      // Assert
      expect(
        [
          'Alteração pretendida à especificação do piso',
          '2 de 3 cenários verificados',
          'Desatualizada',
          'Aplicar mesmo assim',
          'Ignorar',
        ].map((text) => screen.getAllByText(text).length > 0),
      ).toEqual([true, true, true, true, true]);
      expect(
        screen.getByRole('radiogroup', { name: 'O que fazer com Coupons' }),
      ).toBeInTheDocument();
    });
  });

  describe('error handling', () => {
    it('has no spec section when the task intends no change', async () => {
      // Act
      renderReview([aPacket()], { specChanges: [aChange({ taskId: 'task-9' })] });

      await settle();

      // Assert
      expect({
        section: screen.queryByRole('region', { name: 'Intended change to the floor’s spec' }),
        disabled: disabled(GIT_BUTTONS),
      }).toEqual({ section: null, disabled: [] });
    });

    it('has no spec section when the task’s change has no deltas', async () => {
      // Act
      renderReview([aPacket()], { specChanges: [aChange({ deltas: [], marks: [] })] });

      await settle();

      // Assert
      expect(
        screen.queryByRole('region', { name: 'Intended change to the floor’s spec' }),
      ).toBeNull();
    });
  });
});
