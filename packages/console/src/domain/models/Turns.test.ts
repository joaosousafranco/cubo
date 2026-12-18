import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

import { Turns } from './Turns';

const turnModel = new Turns();

const AT = '2026-12-12T10:00:00.000Z';

const tool = (id: string, paths: string[]): TranscriptEntry => ({
  kind: 'tool',
  id,
  title: `Edit ${id}`,
  toolKind: 'edit',
  status: 'completed',
  diffs: paths.map((path) => ({ path, newText: '' })),
  locations: [],
  at: AT,
});

describe('Turns', () => {
  it('splits a conversation into turns, each with its operations, files and checkpoint', () => {
    // Arrange
    const entries: TranscriptEntry[] = [
      { kind: 'notice', id: 'n0', severity: 'info', text: 'Before anything', at: AT },
      tool('t0', ['ignored.ts']),
      { kind: 'user', id: 'u1', text: 'Fix it', at: AT },
      tool('t1', ['src/a.ts']),
      tool('t2', ['src/a.ts', 'src/b.ts']),
      { kind: 'agent', id: 'a1', text: 'Done', at: AT },
      { kind: 'user', id: 'u2', text: 'Thanks', at: AT },
    ];

    // Act
    const turns = turnModel.turnsOf(entries, [{ entryId: 'u1', at: AT }]);

    // Assert
    expect(
      turns.map((turn) => ({
        number: turn.number,
        message: turn.message.text,
        operations: turn.operations.map((operation) => operation.id),
        files: turn.files,
        checkpoint: turn.checkpoint,
      })),
    ).toEqual([
      {
        number: 1,
        message: 'Fix it',
        operations: ['t1', 't2'],
        files: ['src/a.ts', 'src/b.ts'],
        checkpoint: { entryId: 'u1', at: AT },
      },
      { number: 2, message: 'Thanks', operations: [], files: [], checkpoint: undefined },
    ]);
  });

  it('reads a task with no checkpoints, and rewinds only a task that is still and open', () => {
    // Act
    const turns = turnModel.turnsOf([{ kind: 'user', id: 'u1', text: 'Go', at: AT }]);
    const statuses = (['idle', 'stopped', 'failed', 'working', 'closed'] as const).map((status) =>
      turnModel.canRewind({ status }),
    );

    // Assert
    expect({ checkpoint: turns[0]?.checkpoint, statuses }).toEqual({
      checkpoint: undefined,
      statuses: [true, true, true, false, false],
    });
  });

  it('reads what a rewind would do, and nothing from an answer that does not say it', () => {
    // Act
    const read = [
      turnModel.readPreview({ files: ['a.ts'] }),
      turnModel.readPreview({
        files: [],
        blockedBy: { taskId: 't', title: 'Totals', file: 'a.ts' },
      }),
      turnModel.readPreview(null),
    ];

    // Assert
    expect(read).toEqual([
      { files: ['a.ts'] },
      { files: [], blockedBy: { taskId: 't', title: 'Totals', file: 'a.ts' } },
      undefined,
    ]);
  });
});
