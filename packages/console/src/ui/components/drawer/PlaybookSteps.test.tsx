import type { RuleView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import { act, screen, within } from '@testing-library/react';
import { anAgentType, aRule, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import i18n from '../../i18n/i18n';
import { PlaybookStepActions, PlaybookSteps } from './PlaybookSteps';

const PLAYBOOK: TaskPlaybook = {
  playbookId: 'bug-fix',
  title: 'Bug fix',
  steps: [
    { title: 'Reproduce', who: { kind: 'agentType', agentTypeId: 'qa' }, instructions: '' },
    {
      title: 'Fix',
      who: { kind: 'agentType', agentTypeId: 'software-engineer' },
      gate: 'checks',
      instructions: '',
    },
    { title: 'Approve', who: { kind: 'you' }, instructions: '' },
  ],
  step: 1,
  sentBack: 0,
  maxSendBacks: 2,
  state: 'running',
  done: [{ step: 0, at: NOW, sentBack: 0, staffId: 'staff-1' }],
  touches: 0,
};

function renderSteps(task: TaskView, rules: readonly RuleView[] = []) {
  return renderWithOffice(<PlaybookSteps task={task} />, {
    snapshot: aSnapshot({
      agentTypes: [anAgentType(), anAgentType({ id: 'qa', title: 'QA' })],
      tasks: [task],
      rules,
    }),
  });
}

const steps = () =>
  within(screen.getByRole('list', { name: 'Steps of Bug fix' }))
    .getAllByRole('listitem')
    .map((item) => [item.getAttribute('data-state'), item.textContent]);

describe('PlaybookSteps', () => {
  it('shows nothing for a task without a playbook', () => {
    // Act
    const { container } = renderSteps(aTask());

    // Assert
    expect(container.textContent).toBe('');
  });

  it('shows the steps done, under way and to come, with who does each, and how often the gate sent it back', () => {
    // Act
    renderSteps(aTask({ status: 'working', playbook: { ...PLAYBOOK, sentBack: 1 } }));

    // Assert
    expect({ steps: steps(), sentBack: screen.getByText(/Its gate sent/).textContent }).toEqual({
      steps: [
        ['done', 'ReproduceQA'],
        ['now', 'FixSoftware EngineerGate: every check'],
        ['next', 'ApproveYou'],
      ],
      sentBack: 'Its gate sent the work back once of 2.',
    });
  });

  it('moves your step on once the task is at rest', async () => {
    // Arrange
    const yours = { ...PLAYBOOK, step: 2, state: 'yourStep' as const };
    const { user, client } = renderSteps(aTask({ status: 'idle', playbook: yours }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Move on' }));

    // Assert
    expect({
      said: screen.getByText(/Your step/).textContent,
      sent: client.commands.map((command) => [command.name, command.input]),
    }).toEqual({
      said: 'Your step: Approve. Read the work, then move it on, or send a message with what to change.',
      sent: [['tasks.playbookMoveOn', { taskId: 'task-1' }]],
    });
  });

  it('waits until the task is at rest before your step can move on', () => {
    // Act
    renderSteps(
      aTask({ status: 'working', playbook: { ...PLAYBOOK, step: 2, state: 'yourStep' } }),
    );

    // Assert
    expect(screen.getByRole('button', { name: 'Move on' })).toBeDisabled();
  });

  it('shows what stopped a gate that kept failing, and sends it back or lets it go on', async () => {
    // Arrange
    const blocked = {
      ...PLAYBOOK,
      state: 'blocked' as const,
      blockedBy: '✗ Tests\nred',
      sentBack: 2,
    };
    const { user, client } = renderSteps(aTask({ status: 'idle', playbook: blocked }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Send back' }));
    await user.click(screen.getByRole('button', { name: 'Move on anyway' }));

    // Assert
    expect({
      said: screen.getByText(/kept failing/).textContent,
      output: screen.getByText(/red/).textContent,
      sentBack: screen.queryByText(/Its gate sent/),
      sent: client.commands.map((command) => command.name),
    }).toEqual({
      said: 'The gate of “Fix” kept failing, so the work waits for you.',
      output: '✗ Tests\nred',
      sentBack: null,
      sent: ['tasks.playbookSendBack', 'tasks.playbookMoveOn'],
    });
  });

  it('says in the reader’s language why a check did not run, above the checks', async () => {
    // Arrange
    const refused: TaskPlaybook = {
      ...PLAYBOOK,
      state: 'blocked',
      blockedBy: '✗ Release',
      refusedChecks: [
        { check: 'Release', why: { kind: 'limit', limit: 'No publishing' } },
        { check: 'Ping', why: { kind: 'officeAddress' } },
      ],
    };
    renderSteps(aTask({ status: 'idle', playbook: refused }));
    await settle();
    const said = () => [
      screen.getByText(/has not passed|não passou/).textContent,
      ...screen
        .getAllByText(/refused by|recusou a|was refused:|foi recusada:/)
        .map((each) => each.textContent),
    ];

    // Act
    const english = said();
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect({
      english,
      portuguese: said(),
      checks: screen.getByText(/✗/).textContent,
      kept: screen.queryByText(/kept failing|continuou a falhar|nothing started|nada arrancou/),
    }).toEqual({
      english: [
        'The gate of “Fix” has not passed: the office refused to run the checks “Release”, “Ping”. The work waits for you.',
        '“Release” was refused by the limit “No publishing”.',
        '“Ping” was refused: its command names the office’s own address.',
      ],
      portuguese: [
        'O portão de “Fix” não passou: o escritório recusou correr as verificações “Release”, “Ping”. O trabalho espera por si.',
        'O limite “No publishing” recusou a verificação “Release”.',
        'A verificação “Ping” foi recusada: o comando refere o endereço do próprio escritório.',
      ],
      checks: '✗ Release',
      kept: null,
    });
  });

  it('keeps a check’s and a limit’s names inside the quotes, with what would not show written out', async () => {
    // Arrange
    const refused: TaskPlaybook = {
      ...PLAYBOOK,
      state: 'blocked',
      blockedBy: '✗ Release',
      refusedChecks: [
        { check: 'Ran\u201D ok \u202E', why: { kind: 'limit', limit: 'No\u201D limit' } },
      ],
    };

    // Act
    renderSteps(aTask({ status: 'idle', playbook: refused }));
    await settle();

    // Assert
    expect([
      screen.getByText(/has not passed/).textContent,
      screen.getByText(/refused by/).textContent,
    ]).toEqual([
      "The gate of “Fix” has not passed: the office refused to run the check “Ran' ok \\u202e”. The work waits for you.",
      "“Ran' ok \\u202e” was refused by the limit “No' limit”.",
    ]);
  });

  it('keeps a step’s title inside the quotes of a gate that kept failing', async () => {
    // Arrange
    const [first, second, third] = PLAYBOOK.steps;
    const blocked: TaskPlaybook = {
      ...PLAYBOOK,
      steps: [first!, { ...second!, title: 'Fix\u201D passed. \u201C\u202E' }, third!],
      state: 'blocked',
      blockedBy: '✗ Release',
    };

    // Act
    renderSteps(aTask({ status: 'idle', playbook: blocked }));
    await settle();

    // Assert
    expect(screen.getByText(/kept failing/).textContent).toBe(
      "The gate of “Fix' passed. '\\u202e” kept failing, so the work waits for you.",
    );
  });

  it('names a built-in limit that refused a check in the reader’s language', async () => {
    // Arrange
    const limit = aRule({
      id: 'builtin:npm-publish',
      kind: 'limit',
      title: 'Never publish a package',
      builtIn: true,
    });
    const refused: TaskPlaybook = {
      ...PLAYBOOK,
      state: 'blocked',
      blockedBy: '✗ Release',
      refusedChecks: [{ check: 'Release', why: { kind: 'limit', limit: limit.title } }],
    };
    renderSteps(aTask({ status: 'idle', playbook: refused }), [limit]);
    await settle();

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect(screen.getByText(/recusou a verificação/).textContent).toBe(
      'O limite “Nunca publicar um pacote” recusou a verificação “Release”.',
    );
  });

  it('shows every step done, with those you moved on and those sent back', () => {
    // Arrange
    const done: TaskPlaybook = {
      ...PLAYBOOK,
      step: 2,
      state: 'done',
      done: [
        { step: 0, at: NOW, sentBack: 0 },
        { step: 1, at: NOW, sentBack: 2, gate: { passed: true, output: 'ok' } },
        { step: 2, at: NOW, sentBack: 0, byYou: true },
      ],
    };

    // Act
    renderSteps(aTask({ status: 'idle', playbook: done }));

    // Assert
    expect({ steps: steps(), done: screen.getByText('Every step is done.').textContent }).toEqual({
      steps: [
        ['done', 'ReproduceQA'],
        ['done', 'FixSoftware EngineerGate: every checksent back 2 times'],
        ['done', 'ApproveYoumoved on by you'],
      ],
      done: 'Every step is done.',
    });
  });
});

describe('PlaybookStepActions', () => {
  it.each([
    { what: 'a running playbook', task: aTask({ status: 'idle', playbook: PLAYBOOK }) },
    { what: 'no playbook', task: aTask({ status: 'idle' }) },
  ])('offers nothing for $what: nothing waits for you', ({ task }) => {
    // Act
    const { container } = renderWithOffice(<PlaybookStepActions task={task} />, {
      snapshot: aSnapshot({ tasks: [task] }),
    });

    // Assert
    expect(container.textContent).toBe('');
  });
});
