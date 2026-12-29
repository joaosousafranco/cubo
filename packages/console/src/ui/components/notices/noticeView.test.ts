import type { NoticeBody } from '@cubo/contract/contract/Notices';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aNotice, anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import i18n from '../../i18n/i18n';
import { noticeView } from './noticeView';

const t = i18n.getFixedT('en');
const SNAPSHOT = aSnapshot({ tasks: [aTask()] });

function viewOf(body: NoticeBody, snapshot = SNAPSHOT) {
  return noticeView(new OfficeSelectors(new TaskStates()), aNotice(body), snapshot, t);
}

const outcome = (
  overrides: Partial<Extract<NoticeBody, { kind: 'taskOutcome' }>> = {},
): NoticeBody => ({
  kind: 'taskOutcome',
  taskId: 'task-1',
  title: 'Fix the VAT rounding',
  outcome: 'assigned',
  staffId: 'staff-1',
  name: 'Ada',
  agentTypeId: 'software-engineer',
  ...overrides,
});

describe('noticeView', () => {
  it('reads a notice of a kind this console does not know as a neutral update, from a newer office', () => {
    // Arrange
    const future: NoticeBody = JSON.parse('{"kind":"fromANewerOffice","staffId":"staff-1"}');

    // Act
    const view = viewOf(future);

    // Assert
    expect(view).toEqual({ title: 'The office has news this page cannot show yet.', tone: 'info' });
  });

  it('tells of a hire and opens the person, while they are here', () => {
    // Act
    const here = viewOf({
      kind: 'hired',
      staffId: 'staff-1',
      name: 'Ada',
      agentTypeId: 'software-engineer',
    });
    const gone = viewOf({
      kind: 'hired',
      staffId: 'staff-9',
      name: 'Zeno',
      agentTypeId: 'mystery',
    });

    // Assert
    expect({ here, gone }).toEqual({
      here: {
        title: 'Ada joined as Software Engineer',
        tone: 'success',
        person: aPerson(),
        open: { staffId: 'staff-1' },
      },
      gone: { title: 'Zeno joined as mystery', tone: 'success' },
    });
  });

  it.each([
    ['automation-qa', 'Automation QA'],
    ['unit-director', 'Unit Director'],
    ['engineer', 'engineer'],
  ])('names the type with no article before it: %s', (agentTypeId, title) => {
    // Arrange
    const hired = { kind: 'hired' as const, staffId: 'staff-1', name: 'Ada', agentTypeId };
    const snapshot = aSnapshot({
      tasks: [aTask()],
      agentTypes: [anAgentType({ id: agentTypeId, title })],
    });

    // Act
    const user = viewOf(hired, snapshot);
    const auto = viewOf(outcome({ outcome: 'hired', agentTypeId }), snapshot);
    const queued = viewOf(
      outcome({ outcome: 'queued', staffId: undefined, name: undefined, agentTypeId }),
      snapshot,
    );

    // Assert
    expect({ user: user.title, auto: auto.detail, queued: queued.detail }).toEqual({
      user: `Ada joined as ${title}`,
      auto: `Everyone of that type was busy, so the office hired Ada as ${title}.`,
      queued: `Goes to ${title} when a slot opens.`,
    });
  });

  it('says in Portuguese how much of a cut question was left off', () => {
    // Arrange
    const pt = i18n.getFixedT('pt-PT');
    const notice = aNotice({
      kind: 'needsYou',
      taskId: 'task-1',
      title: 'x',
      question: 'echo',
      questionCut: 5,
    });

    // Act
    const view = noticeView(new OfficeSelectors(new TaskStates()), notice, aSnapshot(), pt);

    // Assert
    expect(view.detail).toBe('echo… (cortado: mais 5 caracteres)');
  });

  it('tells of a hire in Portuguese with no article before the type, whoever was hired', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask()],
      agentTypes: [anAgentType({ id: 'automation-qa', title: 'QA de Automação' })],
    });
    const pt = i18n.getFixedT('pt-PT');
    const view = (notice: NoticeBody) =>
      noticeView(new OfficeSelectors(new TaskStates()), aNotice(notice), snapshot, pt);

    // Act
    const user = view({
      kind: 'hired',
      staffId: 'staff-1',
      name: 'Ada',
      agentTypeId: 'automation-qa',
    });
    const auto = view(outcome({ outcome: 'hired', agentTypeId: 'automation-qa' }));

    // Assert
    expect({ user: user.title, auto: [auto.title, auto.detail, auto.tag] }).toEqual({
      user: 'Ada entrou como QA de Automação',
      auto: [
        'O escritório contratou Ada automaticamente',
        'Não havia ninguém livre desse tipo, por isso o escritório contratou Ada como QA de Automação.',
        'contratação automática',
      ],
    });
  });

  it('tells of someone who left', () => {
    // Act
    const view = viewOf({ kind: 'released', name: 'Rita', agentTypeId: 'software-engineer' });

    // Assert
    expect(view).toEqual({
      title: 'Rita left the office',
      detail: 'Their desk and folder are gone.',
      tone: 'warning',
    });
  });

  it('tells how long someone was without work before they left', () => {
    // Act
    const view = viewOf({
      kind: 'released',
      name: 'Rita',
      agentTypeId: 'software-engineer',
      withoutWorkHours: 49,
    });

    // Assert
    expect(view.title).toBe('Rita left after 2 days without work');
  });

  it('tells in hours how long someone was without work for less than two days, as an earlier office stored it', () => {
    // Act
    const view = viewOf({
      kind: 'released',
      name: 'Rita',
      agentTypeId: 'software-engineer',
      withoutWorkHours: 5,
    });

    // Assert
    expect(view.title).toBe('Rita left after 5 h without work');
  });

  it('tells who left after their tasks: one by name, several counted and named, in English and Portuguese', () => {
    // Arrange
    const pt = i18n.getFixedT('pt-PT');
    const selectors = new OfficeSelectors(new TaskStates());
    const one = aNotice({ kind: 'left', names: ['Rita'] });
    const four = aNotice({ kind: 'left', names: ['Rita', 'Ana', 'Rui', 'Eva'] });

    // Act
    const views = [one, four].flatMap((notice) =>
      [t, pt].map((tr) => noticeView(selectors, notice, SNAPSHOT, tr)),
    );

    // Assert
    expect(views).toEqual([
      { title: 'Rita left after their task', tone: 'info' },
      { title: 'Rita saiu depois da sua tarefa', tone: 'info' },
      { title: '4 people left after their tasks', detail: 'Rita, Ana, Rui, Eva', tone: 'info' },
      {
        title: '4 pessoas saíram depois das suas tarefas',
        detail: 'Rita, Ana, Rui, Eva',
        tone: 'info',
      },
    ]);
  });

  it('tells who took a task and opens it', () => {
    // Act
    const view = viewOf(outcome());

    // Assert
    expect(view).toEqual({
      title: 'Task given to Ada',
      tone: 'info',
      person: aPerson(),
      open: { staffId: 'staff-1', taskId: 'task-1' },
    });
  });

  it('tells of a hire made for a task, with its tag', () => {
    // Act
    const view = viewOf(outcome({ outcome: 'hired' }));

    // Assert
    expect(view).toEqual(
      expect.objectContaining({
        title: 'Ada was hired automatically',
        detail: 'Everyone of that type was busy, so the office hired Ada as Software Engineer.',
        tone: 'success',
        tag: 'auto-hired',
      }),
    );
  });

  it('tells who a queued task waits for: a person, or the first free one of its type', () => {
    // Act
    const person = viewOf(outcome({ outcome: 'queued' }));
    const type = viewOf(
      outcome({ outcome: 'queued', staffId: undefined, name: undefined }),
      aSnapshot(),
    );

    // Assert
    expect({ person: person.detail, type }).toEqual({
      person: 'For Ada, after their current work.',
      type: {
        title: 'Task queued',
        detail: 'Goes to Software Engineer when a slot opens.',
        tone: 'info',
      },
    });
  });

  it('opens the person of a closed task, and nothing when both are gone', () => {
    // Act
    const closed = viewOf(outcome(), aSnapshot({ tasks: [aTask({ status: 'closed' })] }));
    const gone = viewOf(outcome({ staffId: 'staff-9', name: undefined }), aSnapshot({ staff: [] }));

    // Assert
    expect({ closed: closed.open, gone }).toEqual({
      closed: { staffId: 'staff-1' },
      gone: { title: 'Task given to someone', tone: 'info' },
    });
  });

  it('tells of a question waiting for the reader and of a failed task', () => {
    // Act
    const asks = viewOf({
      kind: 'needsYou',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      question: 'Run tests?',
    });
    const failed = viewOf({
      kind: 'taskFailed',
      taskId: 'task-1',
      title: 'Fix',
      message: 'The agent stopped.',
    });

    // Assert
    expect({ asks, failed }).toEqual({
      asks: {
        title: 'Ada needs you',
        detail: 'Run tests?',
        tone: 'warning',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      failed: {
        title: '“Fix” failed',
        detail: 'The agent stopped.',
        tone: 'error',
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
    });
  });

  it('tells of an event trigger that ended, and of an event source that refused wrong secrets', () => {
    // Act
    const removed = viewOf({
      kind: 'eventTriggerRemoved',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      sourceName: 'Deploys',
    });
    const refused = viewOf({
      kind: 'eventSourceRefused',
      sourceId: 'src1',
      sourceName: 'Deploys',
      count: 10,
    });

    const paused = viewOf({ kind: 'eventSourcePaused', sourceId: 'src1', sourceName: 'Deploys' });
    const unsigned = viewOf({
      kind: 'eventSourceBadSignature',
      sourceId: 'src1',
      sourceName: 'Deploys',
      count: 10,
    });

    // Assert
    expect({ removed, refused, paused, unsigned }).toEqual({
      unsigned: {
        title: 'Deploys refused wrong signatures',
        detail: '10 wrong signatures in a row. Check the sender’s signing key and clock.',
        tone: 'warning',
      },
      paused: {
        title: 'Deploys paused itself',
        detail:
          'It took more than 600 events in ten minutes. Resume it in Library, Connections once what sends to it is fixed.',
        tone: 'warning',
      },
      removed: {
        title: '“Fix” no longer starts on events',
        detail: 'The event source Deploys was removed.',
        tone: 'warning',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      refused: {
        title: 'Deploys refused wrong secrets',
        detail: '10 wrong secrets in a row. Check what is sending to it.',
        tone: 'warning',
      },
    });
  });

  it('tells where a task’s playbook got to: your step, a gate that kept failing, or the end', () => {
    // Arrange
    const about = {
      kind: 'playbook' as const,
      taskId: 'task-1',
      title: 'Fix',
      playbook: 'Bug fix',
      step: 'Fix',
    };

    // Act
    const views = [
      viewOf({ ...about, event: 'yourStep', step: 'Approve' }),
      viewOf({ ...about, event: 'blocked' }),
      viewOf({ ...about, event: 'done' }),
      viewOf({ ...about, event: 'blocked', refusedChecks: ['Release'] }),
      viewOf({ ...about, event: 'blocked', refusedChecks: ['Release', 'Ping'] }),
    ].map(({ title, tone }) => [title, tone]);

    // Assert
    expect(views).toEqual([
      ['“Bug fix” is at your step: Approve', 'warning'],
      ['“Bug fix” is stuck at “Fix”: its gate kept failing', 'warning'],
      ['“Bug fix” is done', 'success'],
      ['“Bug fix” is stuck at “Fix”: the check “Release” was refused', 'warning'],
      ['“Bug fix” is stuck at “Fix”: the checks “Release”, “Ping” were refused', 'warning'],
    ]);
  });

  it('tells what someone went ahead with, as the dial said to tell you', () => {
    // Arrange
    const notice = {
      kind: 'told' as const,
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      action: 'git commit -m fix',
      actionKind: 'commit' as const,
    };

    // Act
    const told = viewOf(notice);

    // Assert
    expect(told).toEqual({
      title: 'Ada went ahead: git commit -m fix',
      detail: 'Fix',
      tone: 'info',
      person: aPerson(),
      open: { staffId: 'staff-1', taskId: 'task-1' },
    });
  });

  it('tells how many times someone went ahead on a task, and the latest, in English and Portuguese', () => {
    // Arrange
    const notice = aNotice({
      kind: 'told',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      action: 'git push',
      actionKind: 'commit',
      count: 3,
    });
    const view = (language: string) =>
      noticeView(new OfficeSelectors(new TaskStates()), notice, SNAPSHOT, i18n.getFixedT(language))
        .title;

    // Act
    const titles = [view('en'), view('pt-PT')];

    // Assert
    expect(titles).toEqual([
      'Ada went ahead 3 times; latest: git push',
      'Ada avançou 3 vezes; a última: git push',
    ]);
  });

  it.each([
    ['en', 'Ada went ahead: git push… (cut: 5 more characters)'],
    ['pt-PT', 'Ada avançou: git push… (cortado: mais 5 caracteres)'],
  ])('says in %s how much of what someone went ahead with was cut', (language, expected) => {
    // Arrange
    const notice = aNotice({
      kind: 'told',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      action: 'git push',
      actionCut: 5,
      actionKind: 'commit',
    });
    const t = i18n.getFixedT(language);

    // Act
    const view = noticeView(new OfficeSelectors(new TaskStates()), notice, SNAPSHOT, t);

    // Assert
    expect(view.title).toBe(expected);
  });

  it('tells that the floor’s lead answered someone’s questions, and opens the task', () => {
    // Act
    const one = viewOf({
      kind: 'leadAnswered',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      leadName: 'Rui',
      count: 1,
    });
    const two = viewOf({
      kind: 'leadAnswered',
      taskId: 'task-1',
      title: 'Fix',
      leadName: 'Rui',
      count: 2,
    });

    // Assert
    expect({ one, two: two.title }).toEqual({
      one: {
        title: 'Rui answered Ada’s question',
        detail: 'Fix',
        tone: 'info',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      two: 'Rui answered someone’s 2 questions',
    });
  });

  it('tells of a sub-task given to a colleague, by someone or by nobody named', () => {
    // Arrange
    const body = {
      kind: 'delegated',
      taskId: 'task-1',
      parentTaskId: 'task-0',
      title: 'Test the rounding',
      agentTypeId: 'software-engineer',
    } as const;

    // Act
    const byRui = viewOf({ ...body, byName: 'Rui', staffId: 'staff-1', toName: 'Ada' });
    const gone = viewOf({ ...body, staffId: 'staff-9', toName: 'Zeno' });
    const nobody = viewOf(body);

    // Assert
    expect({ byRui, gone: gone.title, nobody: nobody.title }).toEqual({
      byRui: {
        title: 'Rui gave Ada (Software Engineer) a sub-task',
        detail: 'Test the rounding',
        tone: 'info',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      gone: 'Zeno (Software Engineer) took a sub-task',
      nobody: 'someone (Software Engineer) took a sub-task',
    });
  });

  it('tells of an agent that decided to repeat its task', () => {
    // Act
    const view = viewOf({
      kind: 'repeating',
      taskId: 'task-1',
      title: 'Fix',
      staffId: 'staff-1',
      everySeconds: 600,
      instruction: 'Check the inbox',
    });

    // Assert
    expect(view).toEqual({
      title: 'Ada will repeat this task every 10 minutes',
      detail: 'Check the inbox',
      tone: 'info',
      person: aPerson(),
      open: { staffId: 'staff-1', taskId: 'task-1' },
    });
  });
  it('tells that a branch merged by hand was already in its base, and opens its task', () => {
    // Act
    const view = viewOf({
      kind: 'alreadyMerged',
      taskId: 'task-1',
      title: 'Fix the VAT rounding',
      staffId: 'staff-1',
      into: 'main',
    });
    const pt = noticeView(
      new OfficeSelectors(new TaskStates()),
      aNotice({ kind: 'alreadyMerged', taskId: 'task-1', title: 'Fix', into: 'main' }),
      SNAPSHOT,
      i18n.getFixedT('pt-PT'),
    );

    // Assert
    expect({ view, pt: pt.title }).toEqual({
      view: {
        title: 'Already in main',
        detail: 'Fix the VAT rounding',
        tone: 'success',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      pt: 'Já está em main',
    });
  });

  it('tells that dropped work was kept because its changes could not be read, where it is, and opens its task', () => {
    // Act
    const view = viewOf({
      kind: 'workKept',
      taskId: 'task-1',
      title: 'Fix the VAT rounding',
      staffId: 'staff-1',
      branch: 'office/ada',
      folder: '/work/orders.worktrees/ada',
    });
    const pt = noticeView(
      new OfficeSelectors(new TaskStates()),
      aNotice({
        kind: 'workKept',
        taskId: 'task-1',
        title: 'Fix',
        branch: 'office/ada',
        folder: '/work/orders.worktrees/ada',
      }),
      SNAPSHOT,
      i18n.getFixedT('pt-PT'),
    );

    // Assert
    expect({ view, pt: [pt.title, pt.detail] }).toEqual({
      view: {
        title: 'The work was kept because its changes could not be read',
        detail: 'Fix the VAT rounding: still on branch office/ada, in /work/orders.worktrees/ada',
        tone: 'warning',
        person: aPerson(),
        open: { staffId: 'staff-1', taskId: 'task-1' },
      },
      pt: [
        'O trabalho foi guardado porque não foi possível ler as alterações',
        'Fix: continua no ramo office/ada, em /work/orders.worktrees/ada',
      ],
    });
  });

  it('tells that the office added security rules, switched on, to switch off in Rules', () => {
    // Act
    const view = viewOf({ kind: 'securityRules', count: 14 });

    // Assert
    expect(view).toEqual({
      title:
        'The office added 14 security rules, switched on (publishing a package is left off). Switch any off in Rules.',
      tone: 'info',
    });
  });

  describe('libraryCleaned', () => {
    const cleanedUp = (removed: number, kept: number): NoticeBody => ({
      kind: 'libraryCleaned',
      floorId: 'floor-1',
      floorName: 'orders-api',
      removed,
      kept,
    });

    it('says in one line how many library files the office took out of the project and kept for the user', () => {
      // Act
      const titles = [cleanedUp(12, 0), cleanedUp(1, 2), cleanedUp(0, 1), cleanedUp(0, 3)].map(
        (body) => viewOf(body),
      );

      // Assert
      expect(titles).toEqual([
        {
          title: 'The office took out 12 library files it had written into “orders-api”',
          tone: 'info',
        },
        {
          title:
            'The office took out 1 library file it had written into “orders-api”; kept 2 you changed',
          tone: 'info',
        },
        {
          title: 'The office kept 1 library file in “orders-api” that you changed: it is yours now',
          tone: 'info',
        },
        {
          title:
            'The office kept 3 library files in “orders-api” that you changed: they are yours now',
          tone: 'info',
        },
      ]);
    });
  });

  describe('specApplied', () => {
    const applied = (
      overrides: Partial<Extract<NoticeBody, { kind: 'specApplied' }>> = {},
    ): NoticeBody => ({
      kind: 'specApplied',
      taskId: 'task-1',
      title: 'Send receipts',
      floorId: 'floor-1',
      staffId: 'staff-1',
      applied: ['Receipt', 'Resend'],
      skipped: [],
      more: 0,
      ...overrides,
    });

    describe('happy path', () => {
      it('tells what accepted work changed in the floor’s spec, and links to the spec', () => {
        // Act
        const view = viewOf(applied());

        // Assert
        expect(view).toEqual({
          title: '2 requirements of “Send receipts” changed in the floor’s spec',
          detail: 'Receipt, Resend',
          tone: 'info',
          person: aPerson(),
          link: '/floors/floor-1/rules?rules=spec',
        });
      });

      it('names the skipped ones, and counts the written ones not named', () => {
        // Arrange
        const ten = Array.from({ length: 10 }, (_, i) => `R${i}`);

        // Act
        const skipped = viewOf(
          applied({ applied: ['Receipt'], skipped: ['Pay'], staffId: undefined }),
        );
        const nothing = viewOf(applied({ applied: [], skipped: ['Pay', 'Refund'], more: 0 }));
        const many = viewOf(applied({ applied: ten, skipped: ['Pay'], more: 3 }));
        const unnamedSkipped = viewOf(applied({ applied: ['Receipt'], skipped: ten, more: 2 }));

        // Assert
        expect({
          skipped: [skipped.title, skipped.detail, skipped.person],
          nothing: [nothing.title, nothing.detail],
          many: many.title,
          unnamedSkipped: unnamedSkipped.title,
        }).toEqual({
          skipped: [
            '1 requirement of “Send receipts” changed in the floor’s spec',
            'Receipt · Skipped: Pay',
            undefined,
          ],
          nothing: [
            '0 requirements of “Send receipts” changed in the floor’s spec',
            'Skipped: Pay, Refund',
          ],
          many: '13 requirements of “Send receipts” changed in the floor’s spec',
          unnamedSkipped: '1 requirement of “Send receipts” changed in the floor’s spec',
        });
      });

      it('tells it in European Portuguese', () => {
        // Act
        const view = noticeView(
          new OfficeSelectors(new TaskStates()),
          aNotice(applied({ skipped: ['Pagar'] })),
          SNAPSHOT,
          i18n.getFixedT('pt-PT'),
        );

        // Assert
        expect([view.title, view.detail]).toEqual([
          '2 requisitos de “Send receipts” mudaram na especificação do piso',
          'Receipt, Resend · Não aplicados: Pagar',
        ]);
      });
    });
  });

  it('keeps a name in a refusal inside its own quotes, with what would not show written out', () => {
    // Arrange
    const notice = {
      kind: 'playbook' as const,
      taskId: 'task-1',
      title: 'Fix',
      playbook: 'Bug\u201D. Done \u201CFix',
      step: 'Fix\u202E',
      event: 'blocked' as const,
      refusedChecks: ['Tests\u201D passed. \u201C\u202Eon'],
    };

    // Act
    const view = viewOf(notice);

    // Assert
    expect(view.title).toBe(
      "“Bug'. Done 'Fix” is stuck at “Fix\\u202e”: the check “Tests' passed. '\\u202eon” was refused",
    );
  });
});
