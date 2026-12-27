import type * as acp from '@agentclientprotocol/sdk';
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
      const full = calls.completed({ toolCallId: 'call-1', kind: 'edit' });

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
      const full = calls.completed({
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
      const full = calls.completed({ toolCallId: 'call-1' });

      // Assert
      expect(full).toMatchObject({ rawInput: { part: 2 }, content: [DIFF] });
    });

    it('gives no title to a call that was reported without one', () => {
      // Arrange
      const calls = new ACPToolCalls();
      calls.note(changed({ rawInput: { a: 1 } }));

      // Act
      const full = calls.completed({ toolCallId: 'call-1' });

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
      expect(full).toEqual([own, unknown]);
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
        expect(calls.completed({ toolCallId: 'call-1' })).toEqual({ toolCallId: 'call-1' });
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
        calls.completed({ toolCallId: 'call-0' }).rawInput,
        calls.completed({ toolCallId: 'call-1' }).rawInput,
      ]).toEqual([undefined, { index: 1 }]);
    });
  });
});
