import type * as acp from '@agentclientprotocol/sdk';
import { PayloadSecrets } from '../../domain/models/PayloadSecrets';
import { RuleReviewing } from '../../domain/models/RuleReviewing';
import { MAX_REVIEW_INPUT } from '../../domain/models/RuleReviewPolicy';
import { ACPToolCalls, REMEMBERED_CALLS } from './ACPToolCalls';

const DIFF: acp.ToolCallContent = { type: 'diff', path: '/work/a.ts', oldText: 'a', newText: 'b' };
const SAID: acp.ToolCallContent = { type: 'content', content: { type: 'text', text: 'why' } };

const started = (fields: Partial<acp.ToolCall> = {}, toolCallId = 'call-1'): acp.SessionUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId,
  title: 'Edit files',
  ...fields,
});

const changed = (fields: Partial<acp.ToolCallUpdate>): acp.SessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call-1',
  ...fields,
});

describe('ACPToolCalls', () => {
  describe('happy path', () => {
    it('fills a bare request with the input, diff and title reported before it', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ rawInput: { tool: 'delete' }, content: [DIFF, SAID] }));
      calls.note(changed({ status: 'in_progress' }));

      // Act
      const { toolCall: full } = calls.completed({ toolCallId: 'call-1', kind: 'edit' });

      // Assert
      expect(full).toEqual({
        toolCallId: 'call-1',
        kind: 'edit',
        title: 'Edit files',
        rawInput: { tool: 'delete' },
        content: [DIFF],
      });
    });

    it('keeps what the request itself says, adding the diff it lacks before its own words', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ rawInput: { command: 'old' }, content: [DIFF] }));

      // Act
      const { toolCall: full } = calls.completed({
        toolCallId: 'call-1',
        title: 'Run',
        rawInput: { command: 'new' },
        content: [SAID],
      });

      // Assert
      expect(full).toEqual({
        toolCallId: 'call-1',
        title: 'Run',
        rawInput: { command: 'new' },
        content: [DIFF, SAID],
      });
    });

    it('takes a later report of the same call over an earlier one, field by field', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ rawInput: { part: 1 }, content: [DIFF] }));
      calls.note(changed({ rawInput: { part: 2 } }));

      // Act
      const { toolCall: full } = calls.completed({ toolCallId: 'call-1' });

      // Assert
      expect(full).toMatchObject({ rawInput: { part: 2 }, content: [DIFF] });
    });

    it('fills in the files a call names, so one it shows no change for leaves the request missing', () => {
      // Arrange
      const calls = new ACPToolCalls();
      const locations = [{ path: '/work/a.ts' }, { path: '/work/big.ts' }];
      calls.note(started({ rawInput: {}, content: [DIFF], locations }));
      calls.note(changed({ status: 'in_progress' }));

      // Act
      const { toolCall } = calls.completed({ toolCallId: 'call-1' });
      const whole = new RuleReviewing(new PayloadSecrets()).saysWhatRuns({
        title: 'Edit files',
        content: toolCall.content ?? [],
        locations: toolCall.locations ?? [],
      });

      // Assert
      expect([toolCall.locations, whole]).toEqual([locations, false]);
    });

    it('keeps the files the request names itself, and fills an empty list', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ locations: [{ path: '/work/a.ts' }] }));

      // Act
      const named = [[{ path: '/work/own.ts' }], []].map(
        (locations) => calls.completed({ toolCallId: 'call-1', locations }).toolCall.locations,
      );

      // Assert
      expect(named).toEqual([[{ path: '/work/own.ts' }], [{ path: '/work/a.ts' }]]);
    });

    it('gives no title to a call that was reported without one', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ title: '', rawInput: { a: 1 } }));

      // Act
      const { toolCall: full } = calls.completed({ toolCallId: 'call-1' });

      // Assert
      expect(full).toEqual({ toolCallId: 'call-1', rawInput: { a: 1 } });
    });

    it('leaves a request of its own diff, or of a call never reported, as it is', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started({ content: [DIFF] }));
      const own: acp.ToolCallUpdate = { toolCallId: 'call-1', title: 'Own', content: [DIFF] };
      const unknown: acp.ToolCallUpdate = { toolCallId: 'other' };

      // Act
      const full = [calls.completed(own), calls.completed(unknown)];

      // Assert
      expect(full).toEqual([{ toolCall: own }, { toolCall: unknown }]);
    });
  });

  describe('happy path, what is let go', () => {
    it.each<['completed' | 'failed']>([['completed'], ['failed']])(
      'forgets a call that has %s',
      (status) => {
        // Arrange
        const calls = new ACPToolCalls();
        calls.note(started({ rawInput: { a: 1 } }));

        // Act
        calls.note(changed({ status }));

        // Assert
        expect(calls.completed({ toolCallId: 'call-1' })).toEqual({
          toolCall: { toolCallId: 'call-1' },
        });
      },
    );

    it('keeps only the newest calls that never end, and notes no other update', () => {
      // Arrange
      const calls = new ACPToolCalls();
      for (let index = 0; index <= REMEMBERED_CALLS; index += 1)
        calls.note(started({ rawInput: { index } }, `call-${index}`));

      // Act
      calls.note({ sessionUpdate: 'plan', entries: [] });

      // Assert
      expect([
        calls.completed({ toolCallId: 'call-0' }).toolCall.rawInput,
        calls.completed({ toolCallId: 'call-1' }).toolCall.rawInput,
      ]).toEqual([undefined, { index: 1 }]);
    });
  });
});

describe('ACPToolCalls, an id used again', () => {
  it('starts afresh with a new call, taking nothing of one that never ended', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ rawInput: { old: true }, content: [DIFF] }));

    // Act
    calls.note(started({ title: 'Run' }));

    // Assert
    expect(calls.completed({ toolCallId: 'call-1' })).toEqual({
      toolCall: { toolCallId: 'call-1', title: 'Run' },
    });
  });

  it('is not brought back by a late report once it has ended, only by a new call', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ rawInput: { a: 1 } }));
    calls.note(changed({ status: 'completed' }));

    // Act
    calls.note(changed({ rawInput: { late: true } }));
    const after = calls.completed({ toolCallId: 'call-1' });
    calls.note(started({ rawInput: { a: 2 } }));

    // Assert
    expect([after, calls.completed({ toolCallId: 'call-1' }).toolCall.rawInput]).toEqual([
      { toolCall: { toolCallId: 'call-1' } },
      { a: 2 },
    ]);
  });

  it('forgets what every call was reported with when the turn ends', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ rawInput: { a: 1 } }));
    calls.note(started({ rawInput: { b: 1 } }, 'call-2'));
    calls.note(changed({ status: 'failed' }));

    // Act
    calls.clear();
    const cleared = calls.completed({ toolCallId: 'call-2' });

    // Assert
    expect([cleared, calls.completed({ toolCallId: 'call-1' })]).toEqual([
      { toolCall: { toolCallId: 'call-2' } },
      { toolCall: { toolCallId: 'call-1' } },
    ]);
  });
});

describe('ACPToolCalls, a report longer than the reviewer is sent', () => {
  const long = 'x'.repeat(MAX_REVIEW_INPUT);

  it.each<[string, Partial<acp.ToolCall>]>([
    ['input', { rawInput: { text: long } }],
    ['diff', { content: [{ type: 'diff', path: '/a', newText: long }] }],
    ['list of files', { locations: [{ path: long }] }],
  ])(
    'keeps of a %s only that it was too long, for a request that leaves it out',
    (_case, report) => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(started(report));
      calls.note(changed({ status: 'in_progress' }));

      // Act
      const full = calls.completed({ toolCallId: 'call-1' });

      // Assert
      expect(full).toEqual({
        toolCall: { toolCallId: 'call-1', title: 'Edit files' },
        tooLong: true,
      });
    },
  );

  it('says nothing of it when the request brings its own input and diff', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ rawInput: { text: long }, content: [{ ...DIFF, newText: long }] }));
    const own: acp.ToolCallUpdate = { toolCallId: 'call-1', rawInput: { a: 1 }, content: [DIFF] };

    // Act
    const full = calls.completed(own);

    // Assert
    expect(full).toEqual({ toolCall: { ...own, title: 'Edit files' } });
  });

  it('keeps of a title that long only that it was too long', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ title: `${long}x` }));
    calls.note(changed({ status: 'in_progress' }));

    // Act
    const full = [
      calls.completed({ toolCallId: 'call-1' }),
      calls.completed({ toolCallId: 'call-1', title: 'Own' }),
    ];

    // Assert
    expect(full).toEqual([
      { toolCall: { toolCallId: 'call-1' }, tooLong: true },
      { toolCall: { toolCallId: 'call-1', title: 'Own' } },
    ]);
  });

  it('keeps nothing of a late report that comes after the turn ended, only of a new call', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ rawInput: { command: 'ls' } }));
    calls.clear();

    // Act
    calls.note(changed({ rawInput: { late: true } }));
    const late = calls.completed({ toolCallId: 'call-1' });
    calls.note(started({ rawInput: { command: 'pwd' } }));
    const again = calls.completed({ toolCallId: 'call-1' }).toolCall.rawInput;

    // Assert
    expect([late, again]).toEqual([{ toolCall: { toolCallId: 'call-1' } }, { command: 'pwd' }]);
  });

  it('remembers no more calls of past turns than it keeps', () => {
    // Arrange
    const calls = new ACPToolCalls();
    for (let turn = 0; turn <= REMEMBERED_CALLS; turn += 1) {
      calls.note(started({}, `call-${turn}`));
      calls.clear();
    }

    // Act
    calls.note(changed({ toolCallId: 'call-0', rawInput: { forgotten: true } }));

    // Assert
    expect(calls.completed({ toolCallId: 'call-0' })).toEqual({
      toolCall: { toolCallId: 'call-0' },
    });
  });

  it('keeps nothing of a report for a call that was never announced', () => {
    // Arrange
    const calls = new ACPToolCalls();

    // Act
    calls.note(changed({ title: 'Read a file', rawInput: { late: true } }));

    // Assert
    expect(calls.completed({ toolCallId: 'call-1' })).toEqual({
      toolCall: { toolCallId: 'call-1' },
    });
  });
});

describe('ACPToolCalls, the kind a call was reported with', () => {
  it('gives it apart, never as the kind of the request', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ kind: 'edit' }));
    calls.note(changed({ status: 'in_progress' }));

    // Act
    const full = calls.completed({ toolCallId: 'call-1' });

    // Assert
    expect(full).toEqual({
      toolCall: { toolCallId: 'call-1', title: 'Edit files' },
      reportedKind: 'edit',
    });
  });

  it('takes the kind of a later report', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ kind: 'read' }));
    calls.note(changed({ kind: 'execute' }));

    // Act
    const full = calls.completed({ toolCallId: 'call-1' });

    // Assert
    expect(full.reportedKind).toBe('execute');
  });

  it('gives none for a request that says its own', () => {
    // Arrange
    const calls = new ACPToolCalls();
    calls.note(started({ kind: 'read' }));

    // Act
    const full = calls.completed({ toolCallId: 'call-1', kind: 'edit' });

    // Assert
    expect(full).toEqual({
      toolCall: { toolCallId: 'call-1', title: 'Edit files', kind: 'edit' },
    });
  });
});

describe('ACPToolCalls, input nested deeply', () => {
  const nested = (levels: number, value: unknown) => {
    let held = value;
    for (let level = 0; level < levels; level += 1) held = [held];
    return held;
  };

  it.each<[string, string, boolean]>([
    ['keeps one of an ordinary size, for the limits to read', 'x', false],
    ['lets one longer than the reviewer is sent go', 'x'.repeat(MAX_REVIEW_INPUT + 1), true],
  ])('%s', (_case, text, tooLong) => {
    // Arrange
    const calls = new ACPToolCalls();
    const rawInput = nested(100_000, text);
    calls.note(started({ rawInput }));

    // Act
    const full = calls.completed({ toolCallId: 'call-1' });

    // Assert
    expect([full.toolCall.rawInput === rawInput, full.tooLong === true]).toEqual([
      !tooLong,
      tooLong,
    ]);
  });
});
