import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { aNotice, aRule, aSnapshot, aTask } from '../../../test/fixtures';
import { Attention } from './Attention';
import { OfficeSelectors } from './OfficeSelectors';

const attention = new Attention(new OfficeSelectors(new TaskStates()));

const request = (title: string, requestedAt: string, detail?: string) => ({
  id: `p-${requestedAt}`,
  title,
  options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
  requestedAt,
  ...(detail ? { detail } : {}),
});

describe('Attention', () => {
  it('groups identical requests into one row and orders everything by how long it has waited', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 't1',
          status: 'waiting',
          pendingPermission: request('Run  npm test', '2026-12-12T10:05:00.000Z'),
        }),
        aTask({
          id: 't2',
          staffId: 'staff-2',
          status: 'waiting',
          pendingPermission: request('run npm test', '2026-12-12T10:01:00.000Z'),
        }),
        aTask({
          id: 't3',
          status: 'waiting',
          pendingPermission: request('Edit a.ts', '2026-12-12T10:03:00.000Z', 'diff'),
        }),
        aTask({ id: 't4', status: 'failed', updatedAt: '2026-12-12T10:00:00.000Z' }),
        aTask({
          id: 't5',
          status: 'idle',
          updatedAt: '2026-12-12T10:04:00.000Z',
          needsReply: [{ text: 'Which one?', options: [] }],
        }),
        aTask({
          id: 't6',
          status: 'closed',
          pendingPermission: request('Old', '2026-12-12T09:00:00.000Z'),
        }),
      ],
      rules: [
        {
          id: 'r1',
          kind: 'instruction',
          title: 'Docs',
          text: 'Write docs.',
          suggested: true,
          builtIn: false,
          createdAt: '2026-12-12T10:02:00.000Z',
        },
        {
          id: 'r2',
          kind: 'instruction',
          title: 'Mine',
          text: 'x',
          builtIn: false,
          createdAt: '2026-12-12T09:00:00.000Z',
        },
      ],
    });

    // Act
    const rows = attention.decisions(snapshot);

    // Assert
    expect(
      rows.map((row) => [
        row.kind,
        row.key,
        row.since,
        row.kind === 'permission' ? row.asks.map((ask) => ask.task.id) : undefined,
      ]),
    ).toEqual([
      ['failed', 'failed:t4', '2026-12-12T10:00:00.000Z', undefined],
      ['permission', 'permission:run npm test\n', '2026-12-12T10:01:00.000Z', ['t1', 't2']],
      ['rule', 'rule:r1', '2026-12-12T10:02:00.000Z', undefined],
      ['permission', 'permission:edit a.ts\ndiff', '2026-12-12T10:03:00.000Z', ['t3']],
      ['question', 'question:t5', '2026-12-12T10:04:00.000Z', undefined],
    ]);
  });

  it('counts the people and tasks behind a request', () => {
    // Arrange
    const asks = [
      { task: aTask({ id: 't1' }), request: request('x', 'a') },
      { task: aTask({ id: 't2' }), request: request('x', 'b') },
      { task: aTask({ id: 't3', staffId: undefined }), request: request('x', 'c') },
    ];

    // Act
    const counted = attention.askers(asks);

    // Assert
    expect(counted).toEqual({ people: 2, tasks: 3 });
  });

  it('keys a request by its words and detail, and counts whole minutes', () => {
    // Arrange
    const now = Date.parse('2026-12-12T10:06:30.000Z');

    // Act
    const facts = [
      attention.askKey({ title: ' A  b ' }),
      attention.minutesSince('2026-12-12T10:00:00.000Z', now),
      attention.minutesSince('2026-12-12T11:00:00.000Z', now),
    ];

    // Assert
    expect(facts).toEqual(['permission:a b\n', 6, 0]);
  });

  it('tells health and decisions apart from the other notices', () => {
    // Arrange
    const notices = [
      aNotice({ kind: 'health', event: 'recovered', count: 2 }),
      aNotice({ kind: 'taskFailed', taskId: 't', title: 'x', message: 'm' }),
      aNotice({ kind: 'needsYou', taskId: 't', title: 'x', question: 'q' }),
      aNotice({ kind: 'released', name: 'Ada', agentTypeId: 'software-engineer' }),
    ];

    // Act
    const kinds = notices.map((notice) => [
      attention.isHealth(notice),
      attention.isDecisionNotice(notice),
    ]);

    // Assert
    expect(kinds).toEqual([
      [true, false],
      [true, true],
      [false, true],
      [false, false],
    ]);
  });

  it('hears a standing instruction in English or Portuguese', () => {
    // Arrange
    const replies = [
      'Always run the linter first',
      'Nunca apagues a pasta dist',
      'Yes, go ahead',
      "Don't ever push to main",
    ];

    // Act
    const standing = replies.map((value) => attention.soundsStanding(value));

    // Assert
    expect(standing).toEqual([true, true, false, true]);
  });

  it('rings the bell for requests and proposed rules, counting a request’s notice once', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 't1',
          status: 'waiting',
          pendingPermission: request('Run tests', '2026-12-12T10:05:00.000Z'),
        }),
      ],
      rules: [aRule({ suggested: true })],
      notices: [
        aNotice(
          { kind: 'needsYou', taskId: 't1', title: 'Docs', question: 'Run tests?' },
          { read: false },
        ),
      ],
    });

    // Act
    const bell = attention.bellOf(snapshot);

    // Assert
    expect(bell).toEqual({ decisions: 2, tone: 'warning' });
  });

  it("leaves the director's desk and an idle task with nothing pending off the bell", () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 'desk-asks',
          desk: true,
          status: 'waiting',
          pendingPermission: request('Run tests?', '2026-12-12T10:00:00.000Z'),
        }),
        aTask({
          id: 'desk-replied',
          desk: true,
          status: 'idle',
          needsReply: [{ text: 'Which floor?', options: [] }],
        }),
        aTask({ id: 'finishing', status: 'idle' }),
      ],
    });

    // Act
    const shown = { decisions: attention.decisions(snapshot), bell: attention.bellOf(snapshot) };

    // Assert
    expect(shown).toEqual({ decisions: [], bell: { decisions: 0 } });
  });

  it('leaves the bell quiet when nothing waits and everything is read', () => {
    // Act
    const bell = attention.bellOf(
      aSnapshot({
        notices: [aNotice({ kind: 'health', event: 'recovered', count: 1 }, { read: true })],
      }),
    );

    // Assert
    expect(bell).toEqual({ decisions: 0 });
  });

  it('leaves unread updates off the bell: only decisions ring it', () => {
    // Arrange
    const updates = [
      aNotice(
        { kind: 'told', taskId: 't', title: 'Ship', action: 'push', actionKind: 'commit' },
        { read: false },
      ),
      aNotice(
        {
          kind: 'playbook',
          event: 'blocked',
          taskId: 't',
          title: 'Ship',
          playbook: 'Release',
          step: 'Sign off',
        },
        { read: false },
      ),
      aNotice(
        { kind: 'taskFailed', taskId: 'gone', title: 'Fix', message: 'It broke.' },
        { read: false },
      ),
    ];
    const asking = aTask({
      id: 't1',
      status: 'idle',
      needsReply: [{ text: 'Docs?', options: [] }],
    });
    const failed = aTask({ id: 't2', status: 'failed' });

    // Act
    const bells = [
      attention.bellOf(aSnapshot({ notices: updates })),
      attention.bellOf(aSnapshot({ tasks: [asking], notices: updates })),
      attention.bellOf(aSnapshot({ tasks: [asking, failed], notices: updates })),
    ];

    // Assert
    expect(bells).toEqual([
      { decisions: 0 },
      { decisions: 1, tone: 'warning' },
      { decisions: 2, tone: 'error' },
    ]);
  });

  it('lists the work ready for review, the oldest first, and nothing else', () => {
    // Arrange
    const review = { since: '2026-12-12T10:00:00.000Z', summary: 'Done', checks: [] };
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 't1', status: 'idle', review, updatedAt: '2026-12-12T10:05:00.000Z' }),
        aTask({ id: 't2', status: 'idle', review, updatedAt: '2026-12-12T10:01:00.000Z' }),
        aTask({ id: 't3', status: 'working' }),
        aTask({ id: 't4', status: 'idle' }),
      ],
    });

    // Act
    const ready = attention.readyForReview(snapshot);

    // Assert
    expect(ready.map((task) => task.id)).toEqual(['t2', 't1']);
  });
});
