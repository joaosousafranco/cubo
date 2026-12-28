import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { aNotice, aRule, aSnapshot, aTask, aToolProposal } from '../../../test/fixtures';
import { Attention } from './Attention';
import { OfficeSelectors } from './OfficeSelectors';
import { Review } from './Review';

const attention = new Attention(
  new OfficeSelectors(new TaskStates()),
  new Review(new TaskStates()),
);

const request = (title: string, requestedAt: string, detail?: string) => ({
  id: `p-${requestedAt}`,
  title,
  options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
  requestedAt,
  ...(detail ? { detail } : {}),
});

describe('Attention', () => {
  it('groups identical requests into one row and orders everything the newest first, as the rail does', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 't1',
          status: 'waiting',
          pendingPermission: request('run npm test', '2026-12-12T10:05:00.000Z'),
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
      ['question', 'question:t5', '2026-12-12T10:04:00.000Z', undefined],
      ['permission', 'permission:["Edit a.ts",0,"diff"]', '2026-12-12T10:03:00.000Z', ['t3']],
      ['rule', 'rule:r1', '2026-12-12T10:02:00.000Z', undefined],
      ['permission', 'permission:["run npm test",0,""]', '2026-12-12T10:01:00.000Z', ['t1', 't2']],
      ['failed', 'failed:t4', '2026-12-12T10:00:00.000Z', undefined],
    ]);
  });

  it('lists what an agent proposes for an open automation, and none for a task that is not', () => {
    // Arrange
    const proposal = {
      id: 'p1',
      taskId: 't1',
      kind: 'change' as const,
      runs: { instruction: 'New', everySeconds: 3600 },
      requestedAt: '2026-12-12T10:00:00.000Z',
    };
    const snapshot = aSnapshot({
      tasks: [aTask({ id: 't1' })],
      eventTriggerProposals: [proposal, { ...proposal, id: 'p2', taskId: 'gone' }],
    });

    // Act
    const rows = attention.decisions(snapshot);

    // Assert
    expect(rows.map((row) => [row.kind, row.key])).toEqual([['proposal', 'proposal:p1']]);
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
      attention.askKey({ title: ' A  b ', detail: 'c' }),
      attention.minutesSince('2026-12-12T10:00:00.000Z', now),
      attention.minutesSince('2026-12-12T11:00:00.000Z', now),
    ];

    // Assert
    expect(facts).toEqual(['permission:[" A  b ",0,"c"]', 6, 0]);
  });

  it.each([
    ['upper and lower case', { title: 'rm a' }, { title: 'rm A' }],
    ['spaces in the title', { title: 'rm "a b"' }, { title: 'rm "a  b"' }],
    ['spaces in the text', { title: 'Run', detail: 'rm a b' }, { title: 'Run', detail: 'rm a  b' }],
  ])('keeps apart two requests that differ only in %s', (_, one, other) => {
    // Act
    const keys = [attention.askKey(one), attention.askKey(other)];

    // Assert
    expect(new Set(keys).size).toBe(2);
  });

  const whole = 'x'.repeat(300);
  it('gives a request with a cut title its own row beside the one whose title ends at the cut', () => {
    // Arrange
    const at = '2026-12-12T10:00:00.000Z';
    const uncut = request(whole, at, `${whole}; git push`);
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 't1', status: 'waiting', pendingPermission: uncut }),
        aTask({ id: 't2', status: 'waiting', pendingPermission: { ...uncut, titleCut: 10 } }),
      ],
    });

    // Act
    const rows = attention.decisions(snapshot);

    // Assert
    expect(rows.map((row) => row.kind === 'permission' && row.asks.map((a) => a.task.id))).toEqual([
      ['t1'],
      ['t2'],
    ]);
  });

  it.each([
    [
      'being cut or not',
      { title: whole, titleCut: 10, detail: `${whole}; git push` },
      { title: whole, detail: `${whole}; git push` },
    ],
    [
      'how much of the title was cut',
      { title: whole, titleCut: 1, detail: 'd' },
      { title: whole, titleCut: 2, detail: 'd' },
    ],
    [
      'where the title ends and the text starts',
      { title: 'a\nb', detail: 'c' },
      { title: 'a', detail: 'b\nc' },
    ],
  ])('keeps apart two requests that differ only in %s', (_, one, other) => {
    // Act
    const keys = [attention.askKey(one), attention.askKey(other)];

    // Assert
    expect(new Set(keys).size).toBe(2);
  });

  it.each([
    ['cut', { title: whole, titleCut: 10, detail: `${whole}; git push` }],
    ['not cut', { title: 'rm a', detail: 'b' }],
  ])('keys two requests exactly alike, %s, as one', (_, alike) => {
    // Act
    const keys = [attention.askKey(alike), attention.askKey({ ...alike })];

    // Assert
    expect(new Set(keys).size).toBe(1);
  });

  it('tells health and decisions apart from the other notices', () => {
    // Arrange
    const notices = [
      aNotice({ kind: 'health', event: 'recovered', count: 2 }),
      aNotice({ kind: 'taskFailed', taskId: 't', title: 'x', message: 'm' }),
      aNotice({ kind: 'needsYou', taskId: 't', title: 'x', question: 'q' }),
      aNotice({ kind: 'released', name: 'Ada', agentTypeId: 'software-engineer' }),
      aNotice({ kind: 'eventSourceRefused', sourceId: 's', sourceName: 'n', count: 10 }),
      aNotice({ kind: 'eventTriggerRemoved', taskId: 't', title: 'x', sourceName: 'n' }),
      aNotice({ kind: 'eventSourcePaused', sourceId: 's', sourceName: 'n' }),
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
      [true, false],
      [true, false],
      [true, false],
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

  it('keeps a failed install waiting since it was approved, until it is answered', () => {
    // Arrange
    const install = { approvedVersion: '1.7.1', approvedAt: '2026-12-12T11:00:00.000Z' };
    const failed = aToolProposal({ id: 'a', state: 'failed', install });
    const others = (['cancelled', 'expired', 'approved', 'installing', 'installed'] as const).map(
      (state) => aToolProposal({ id: state, state, install }),
    );

    // Act
    const decisions = attention.decisions(aSnapshot({ toolProposals: [failed, ...others] }));

    // Assert
    expect(decisions).toEqual([
      { kind: 'tool', key: 'tool:a', proposal: failed, since: install.approvedAt },
    ]);
  });

  it('does not wait on a failed install that a newer proposal replaced', () => {
    // Arrange
    const replaced = aToolProposal({ id: 'a', state: 'failed', replaced: true });

    // Act
    const decisions = attention.decisions(aSnapshot({ toolProposals: [replaced] }));

    // Assert
    expect(decisions).toEqual([]);
    expect(attention.waitingTool(replaced)).toBe(false);
  });

  it('waits on a tool proposal that is pending or cannot be installed, and on no other', () => {
    // Arrange
    const waiting = aToolProposal({ id: 'a', createdAt: '2026-12-12T10:00:00.000Z' });
    const note = aToolProposal({
      id: 'b',
      state: 'cannot-install',
      createdAt: '2026-12-12T10:01:00.000Z',
    });
    const snapshot = aSnapshot({
      toolProposals: [waiting, note, aToolProposal({ id: 'c', state: 'declined' })],
    });

    // Act
    const decisions = attention.decisions(snapshot);

    // Assert
    expect(decisions).toEqual([
      { kind: 'tool', key: 'tool:b', proposal: note, since: note.createdAt },
      { kind: 'tool', key: 'tool:a', proposal: waiting, since: waiting.createdAt },
    ]);
    expect(attention.bellOf(decisions)).toEqual({ decisions: 2, tone: 'warning' });
    expect(attention.floorDecisions(snapshot, 'floor-1')).toEqual([]);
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
    const bell = attention.bellOf(attention.decisions(snapshot));

    // Assert
    expect(bell).toEqual({ decisions: 2, tone: 'warning' });
  });

  it('counts tasks on the bell, as the rail and the wall do: two asking the same are 2, and a failure adds one', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 'a1',
          status: 'waiting',
          pendingPermission: request('Run tests', '2026-12-12T10:05:00.000Z'),
        }),
        aTask({
          id: 'a2',
          staffId: 'staff-2',
          status: 'waiting',
          pendingPermission: request('Run tests', '2026-12-12T10:06:00.000Z'),
        }),
        aTask({ id: 'broke', status: 'failed' }),
      ],
    });
    const decisions = attention.decisions(snapshot);

    // Act
    const bell = attention.bellOf(decisions);

    // Assert
    expect({ cards: decisions.length, bell }).toEqual({
      cards: 2,
      bell: { decisions: 3, tone: 'error' },
    });
  });

  it("rings the bell for what the director's desk asks, and leaves a desk or task with nothing pending off it", () => {
    // Arrange
    const asks = aTask({
      id: 'desk-asks',
      desk: true,
      status: 'waiting',
      pendingPermission: request('Run tests?', '2026-12-12T10:00:00.000Z'),
    });
    const replied = aTask({
      id: 'desk-replied',
      desk: true,
      status: 'idle',
      needsReply: [{ text: 'Which floor?', options: [] }],
    });
    const snapshot = aSnapshot({
      tasks: [
        asks,
        replied,
        aTask({ id: 'desk-quiet', desk: true, status: 'idle' }),
        aTask({ id: 'finishing', status: 'idle' }),
      ],
    });

    // Act
    const decisions = attention.decisions(snapshot);
    const shown = {
      keys: decisions.map((decision) => decision.key),
      bell: attention.bellOf(decisions),
    };

    // Assert
    expect(shown).toEqual({
      keys: ['permission:["Run tests?",0,""]', 'question:desk-replied'],
      bell: { decisions: 2, tone: 'warning' },
    });
  });

  it('counts each person needing you once, across floors, never a quiet desk, failed or closed work', () => {
    // Arrange
    const ask = [{ text: 'Which?', options: [] }];
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'a1', staffId: 'staff-1', floorId: 'f1', status: 'idle', needsReply: ask }),
        aTask({ id: 'a2', staffId: 'staff-1', floorId: 'f1', status: 'idle', needsReply: ask }),
        aTask({ id: 'b1', staffId: 'staff-2', floorId: 'f2', status: 'idle', needsReply: ask }),
        aTask({ id: 'd1', staffId: 'staff-3', desk: true, status: 'idle', needsReply: ask }),
        aTask({ id: 'd2', staffId: 'staff-4', desk: true, status: 'idle' }),
        aTask({ id: 'x', staffId: 'staff-5', status: 'failed' }),
        aTask({ id: 'y', staffId: 'staff-6', status: 'closed' }),
        aTask({ id: 'n', staffId: undefined, status: 'waiting' }),
      ],
    });

    // Act
    const count = attention.peopleNeedingYou(snapshot);

    // Assert
    expect(count).toBe(4);
  });

  it('rings the bell for a rewound task: it waits for the user to send it a message', () => {
    // Arrange
    const rewound = aTask({ id: 'rewound', status: 'idle', recap: 'The conversation up to there' });
    const snapshot = aSnapshot({ tasks: [rewound, aTask({ id: 'finishing', status: 'idle' })] });

    // Act
    const shown = {
      decisions: attention.decisions(snapshot),
      bell: attention.bellOf(attention.decisions(snapshot)),
    };

    // Assert
    expect(shown).toEqual({
      decisions: [
        {
          kind: 'question',
          key: 'question:rewound',
          task: rewound,
          display: { state: 'needsYou', need: 'message' },
          since: rewound.updatedAt,
        },
      ],
      bell: { decisions: 1, tone: 'warning' },
    });
  });

  it('lists a question the agent asks as a question, not as a permission, from when it asked', () => {
    // Arrange
    const asking = aTask({
      id: 'asking',
      status: 'waiting',
      pendingPermission: {
        ...request('Which colour?', '2026-12-12T10:02:00.000Z'),
        question: true,
      },
    });
    const snapshot = aSnapshot({ tasks: [asking] });

    // Act
    const decisions = attention.decisions(snapshot);

    // Assert
    expect(decisions).toEqual([
      {
        kind: 'question',
        key: 'question:asking',
        task: asking,
        display: { state: 'needsYou', need: 'question' },
        since: '2026-12-12T10:02:00.000Z',
      },
    ]);
  });

  it('leaves the bell quiet when nothing waits and everything is read', () => {
    // Act
    const bell = attention.bellOf(
      attention.decisions(
        aSnapshot({
          notices: [aNotice({ kind: 'health', event: 'recovered', count: 1 }, { read: true })],
        }),
      ),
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
      attention.bellOf(attention.decisions(aSnapshot({ notices: updates }))),
      attention.bellOf(attention.decisions(aSnapshot({ tasks: [asking], notices: updates }))),
      attention.bellOf(
        attention.decisions(aSnapshot({ tasks: [asking, failed], notices: updates })),
      ),
    ];

    // Assert
    expect(bells).toEqual([
      { decisions: 0 },
      { decisions: 1, tone: 'warning' },
      { decisions: 2, tone: 'error' },
    ]);
  });

  it('lists the work the Review page lists as ready, the newest packet first as the bell lists it, and nothing else', () => {
    // Arrange
    const review = (since: string) => ({ since, summary: 'Done', checks: [] });
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 'older-packet',
          status: 'idle',
          review: review('2026-12-12T10:00:00.000Z'),
          updatedAt: '2026-12-12T10:05:00.000Z',
        }),
        aTask({
          id: 'newer-packet',
          status: 'idle',
          review: review('2026-12-12T10:03:00.000Z'),
          updatedAt: '2026-12-12T10:01:00.000Z',
        }),
        aTask({ id: 'working', status: 'working' }),
        aTask({ id: 'finishing', status: 'idle' }),
        aTask({
          id: 'followed',
          status: 'idle',
          review: review('2026-12-12T09:00:00.000Z'),
          following: { since: '2026-12-12T09:30:00.000Z' },
        }),
      ],
    });

    // Act
    const ready = attention.readyForReview(snapshot);

    // Assert
    expect(ready.map((task) => task.id)).toEqual(['newer-packet', 'older-packet']);
  });

  it('lists one floor’s permissions, needs and failures, the newest first, without rules or other floors', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 'here-ask',
          status: 'waiting',
          pendingPermission: request('Run npm test', '2026-12-12T10:04:00.000Z'),
        }),
        aTask({
          id: 'there-ask',
          floorId: 'floor-2',
          status: 'waiting',
          pendingPermission: request('Run npm test', '2026-12-12T10:00:00.000Z'),
        }),
        aTask({
          id: 'there-only',
          floorId: 'floor-2',
          status: 'waiting',
          pendingPermission: request('Edit b.ts', '2026-12-12T10:00:00.000Z'),
        }),
        aTask({ id: 'here-failed', status: 'failed', updatedAt: '2026-12-12T10:01:00.000Z' }),
        aTask({
          id: 'here-question',
          status: 'idle',
          updatedAt: '2026-12-12T10:06:00.000Z',
          needsReply: [{ text: 'Which one?', options: [] }],
        }),
        aTask({
          id: 'there-failed',
          floorId: 'floor-2',
          status: 'failed',
          updatedAt: '2026-12-12T10:09:00.000Z',
        }),
      ],
      rules: [aRule({ id: 'r1', suggested: true })],
    });

    // Act
    const decisions = attention.floorDecisions(snapshot, 'floor-1');

    // Assert
    expect(
      decisions.map((decision) =>
        decision.kind === 'permission'
          ? `${decision.key}:${decision.asks.map((ask) => ask.task.id).join(',')}@${decision.since}`
          : decision.key,
      ),
    ).toEqual([
      'question:here-question',
      'permission:["Run npm test",0,""]:here-ask@2026-12-12T10:04:00.000Z',
      'failed:here-failed',
    ]);
  });

  it('lists only one floor’s work ready for review, the newest first, as the decisions above it', () => {
    // Arrange
    const review = (since: string) => ({ since, summary: 'Done', checks: [] });
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'older', status: 'idle', review: review('2026-12-12T10:00:00.000Z') }),
        aTask({ id: 'newer', status: 'idle', review: review('2026-12-12T10:05:00.000Z') }),
        aTask({
          id: 'there',
          floorId: 'floor-2',
          status: 'idle',
          review: review('2026-12-12T10:09:00.000Z'),
        }),
      ],
    });

    // Act
    const ready = attention.floorReady(snapshot, 'floor-1');

    // Assert
    expect(ready.map((task) => task.id)).toEqual(['newer', 'older']);
  });
});

describe('Attention, requests whose detail was cut', () => {
  it('never takes two for alike, as what was left off may differ', () => {
    // Arrange
    const cut = { title: 'Tracker: create_issue', detail: 'abc', detailCut: 5 };

    // Act
    const keys = [attention.askKey({ ...cut, id: 'p1' }), attention.askKey({ ...cut, id: 'p2' })];

    // Assert
    expect(new Set(keys).size).toBe(2);
  });
});
