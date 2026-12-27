import { MAX_TOOL_OUTPUT, Transcript, type TranscriptEntry } from './Transcript';

const NOW = '2026-12-11T10:00:00.000Z';

function context(ids: string[] = ['e1', 'e2', 'e3']) {
  const queue = [...ids];
  return { now: NOW, newId: () => queue.shift()! };
}

describe('Transcript', () => {
  const transcript = new Transcript();
  describe('applyMessage', () => {
    it('starts an agent message', () => {
      const change = transcript.applyMessage(
        [],
        { type: 'message', role: 'agent', text: 'Hel', messageId: 'm1' },
        context(),
      );

      expect(change).toEqual({
        entries: [{ kind: 'agent', id: 'e1', text: 'Hel', at: NOW, messageId: 'm1' }],
        changed: [{ kind: 'agent', id: 'e1', text: 'Hel', at: NOW, messageId: 'm1' }],
      });
    });

    it('appends chunks of the same message to the last entry', () => {
      const start = transcript.applyMessage(
        [],
        { type: 'message', role: 'agent', text: 'Hel', messageId: 'm1' },
        context(),
      );

      const change = transcript.applyMessage(
        start.entries,
        { type: 'message', role: 'agent', text: 'lo', messageId: 'm1' },
        context(),
      );

      expect(change.entries).toEqual([
        { kind: 'agent', id: 'e1', text: 'Hello', at: NOW, messageId: 'm1' },
      ]);
      expect(change.changed).toEqual([
        { kind: 'agent', id: 'e1', text: 'Hello', at: NOW, messageId: 'm1' },
      ]);
    });

    it('appends chunks without message ids to the last message of the same role', () => {
      const start = transcript.applyMessage(
        [],
        { type: 'message', role: 'thought', text: 'Think' },
        context(),
      );

      const change = transcript.applyMessage(
        start.entries,
        { type: 'message', role: 'thought', text: 'ing' },
        context(['x']),
      );

      expect(change.entries).toEqual([{ kind: 'thought', id: 'e1', text: 'Thinking', at: NOW }]);
    });

    it('starts a new entry when the message id changes', () => {
      const start = transcript.applyMessage(
        [],
        { type: 'message', role: 'agent', text: 'One', messageId: 'm1' },
        context(),
      );

      const change = transcript.applyMessage(
        start.entries,
        { type: 'message', role: 'agent', text: 'Two', messageId: 'm2' },
        context(['e2']),
      );

      expect(change.entries.map((entry) => entry.id)).toEqual(['e1', 'e2']);
    });

    it('starts a new entry when the role changes', () => {
      const start = transcript.applyMessage(
        [],
        { type: 'message', role: 'thought', text: 'Hmm' },
        context(),
      );

      const change = transcript.applyMessage(
        start.entries,
        { type: 'message', role: 'agent', text: 'Done' },
        context(['e2']),
      );

      expect(change.entries).toEqual([
        { kind: 'thought', id: 'e1', text: 'Hmm', at: NOW },
        { kind: 'agent', id: 'e2', text: 'Done', at: NOW },
      ]);
    });

    it('records user messages and merges their chunks', () => {
      const start = transcript.applyMessage(
        [],
        { type: 'message', role: 'user', text: 'Fix ' },
        context(),
      );

      const change = transcript.applyMessage(
        start.entries,
        { type: 'message', role: 'user', text: 'it' },
        context(['x']),
      );

      expect(change.entries).toEqual([{ kind: 'user', id: 'e1', text: 'Fix it', at: NOW }]);
    });

    it('does not merge into an entry that is not a message', () => {
      const notice: TranscriptEntry = {
        kind: 'notice',
        id: 'n1',
        severity: 'info',
        text: 'x',
        at: NOW,
      };

      const change = transcript.applyMessage(
        [notice],
        { type: 'message', role: 'agent', text: 'Hi' },
        context(['e2']),
      );

      expect(change.entries).toHaveLength(2);
    });
  });

  describe('applyTool', () => {
    it('adds a tool call with defaults', () => {
      const change = transcript.applyTool([], { type: 'tool', toolCallId: 't1' }, context());

      expect(change.entries).toEqual([
        {
          kind: 'tool',
          id: 't1',
          title: '',
          toolKind: 'other',
          status: 'pending',
          diffs: [],
          locations: [],
          at: NOW,
        },
      ]);
    });

    it('adds a tool call with every field', () => {
      const change = transcript.applyTool(
        [],
        {
          type: 'tool',
          toolCallId: 't1',
          title: 'Run tests',
          kind: 'execute',
          status: 'in_progress',
          output: 'ok',
          diffs: [{ path: '/a.ts', newText: 'x' }],
          locations: ['/a.ts'],
        },
        context(),
      );

      expect(change.changed).toEqual([
        {
          kind: 'tool',
          id: 't1',
          title: 'Run tests',
          toolKind: 'execute',
          status: 'in_progress',
          output: 'ok',
          diffs: [{ path: '/a.ts', newText: 'x' }],
          locations: ['/a.ts'],
          at: NOW,
        },
      ]);
    });

    it('updates only the fields an update carries', () => {
      const start = transcript.applyTool(
        [],
        { type: 'tool', toolCallId: 't1', title: 'Read', kind: 'read' },
        context(),
      );

      const change = transcript.applyTool(
        start.entries,
        { type: 'tool', toolCallId: 't1', status: 'completed', output: 'text' },
        context(),
      );

      expect(change.entries).toEqual([
        {
          kind: 'tool',
          id: 't1',
          title: 'Read',
          toolKind: 'read',
          status: 'completed',
          output: 'text',
          diffs: [],
          locations: [],
          at: NOW,
        },
      ]);
    });

    it('replaces title, kind, diffs and locations when an update brings them', () => {
      const start = transcript.applyTool([], { type: 'tool', toolCallId: 't1' }, context());

      const change = transcript.applyTool(
        start.entries,
        {
          type: 'tool',
          toolCallId: 't1',
          title: 'Edit',
          kind: 'edit',
          diffs: [{ path: '/b', oldText: 'a', newText: 'b' }],
          locations: ['/b'],
        },
        context(),
      );

      expect(change.changed[0]).toEqual({
        kind: 'tool',
        id: 't1',
        title: 'Edit',
        toolKind: 'edit',
        status: 'pending',
        diffs: [{ path: '/b', oldText: 'a', newText: 'b' }],
        locations: ['/b'],
        at: NOW,
      });
    });

    it('leaves the other entries untouched when updating a tool call', () => {
      const first = transcript.applyTool([], { type: 'tool', toolCallId: 't1' }, context());
      const both = transcript.applyTool(
        first.entries,
        { type: 'tool', toolCallId: 't2' },
        context(),
      );

      const change = transcript.applyTool(
        both.entries,
        { type: 'tool', toolCallId: 't2', status: 'failed' },
        context(),
      );

      expect(change.entries).toEqual([both.entries[0], { ...both.entries[1], status: 'failed' }]);
    });

    it('keeps only the tail of a very long output', () => {
      const output = `${'a'.repeat(MAX_TOOL_OUTPUT)}END`;

      const change = transcript.applyTool(
        [],
        { type: 'tool', toolCallId: 't1', output },
        context(),
      );

      const entry = change.entries[0]!;
      expect(entry.kind === 'tool' && entry.output!.length).toBe(MAX_TOOL_OUTPUT);
      expect(entry.kind === 'tool' && entry.output!.endsWith('END')).toBe(true);
    });
  });

  describe('appendEntry and upsertEntries', () => {
    it('appends an entry', () => {
      const entry: TranscriptEntry = {
        kind: 'notice',
        id: 'n1',
        severity: 'error',
        text: 'Boom',
        at: NOW,
      };

      expect(transcript.appendEntry([], entry)).toEqual({ entries: [entry], changed: [entry] });
    });

    it('keeps the rule reviewer’s check on a permission entry', () => {
      // Arrange
      const entry: TranscriptEntry = {
        kind: 'permission',
        id: 'p1',
        title: 'git push',
        outcome: 'allowed',
        rule: 'Ask me before anything is pushed',
        review: { verdict: 'ask', reason: 'It pushes.', ms: 900, tokens: { input: 10, output: 5 } },
        at: NOW,
      };

      // Act
      const change = transcript.appendEntry([], entry);

      // Assert
      expect(change.entries).toEqual([entry]);
    });

    it('replaces entries with the same id and appends new ones', () => {
      const first: TranscriptEntry = { kind: 'agent', id: 'a', text: 'Hi', at: NOW };
      const second: TranscriptEntry = { kind: 'agent', id: 'b', text: 'There', at: NOW };
      const updatedFirst: TranscriptEntry = { kind: 'agent', id: 'a', text: 'Hi!', at: NOW };
      const third: TranscriptEntry = { kind: 'user', id: 'c', text: 'Ok', at: NOW };

      expect(transcript.upsertEntries([first, second], [updatedFirst, third])).toEqual([
        updatedFirst,
        second,
        third,
      ]);
    });
  });
});
