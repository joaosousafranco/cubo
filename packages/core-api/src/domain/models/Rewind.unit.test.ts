import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

const AT = '2026-12-12T10:00:00.000Z';
const LATER = '2026-12-12T11:00:00.000Z';

const user = (id: string, text: string): TranscriptEntry => ({ kind: 'user', id, text, at: AT });
const agent = (id: string, text: string): TranscriptEntry => ({ kind: 'agent', id, text, at: AT });
const tool = (
  id: string,
  at: string,
  diffs: string[],
  locations: string[] = [],
): TranscriptEntry => ({
  kind: 'tool',
  id,
  title: 'Edit',
  toolKind: 'edit',
  status: 'completed',
  diffs: diffs.map((path) => ({ path, newText: '' })),
  locations,
  at,
});

describe('Rewind', () => {
  it('keeps the conversation up to the end of a turn, all of it for the last turn or one it does not know', () => {
    // Arrange
    const entries = [
      user('u1', 'Fix it'),
      agent('a1', 'Done'),
      user('u2', 'Again'),
      agent('a2', 'Done again'),
    ];

    // Act
    const kept = [
      models.rewind.entriesUpTo(entries, 'u1'),
      models.rewind.entriesUpTo(entries, 'u2'),
      models.rewind.entriesUpTo(entries, 'gone'),
    ].map((each) => each.map((entry) => entry.id));

    // Assert
    expect(kept).toEqual([
      ['u1', 'a1'],
      ['u1', 'a1', 'u2', 'a2'],
      ['u1', 'a1', 'u2', 'a2'],
    ]);
  });

  it('writes files from the folder, on any system', () => {
    // Act
    const written = [
      models.rewind.fromFolder('/work/shop', '/work/shop/src/cart.ts'),
      models.rewind.fromFolder('C:\\work\\shop\\', 'C:\\work\\shop\\src\\cart.ts'),
      models.rewind.fromFolder('/work/shop', 'src/cart.ts'),
      models.rewind.fromFolder('/work/shop', '/elsewhere/x.ts'),
    ];

    // Assert
    expect(written).toEqual(['src/cart.ts', 'src/cart.ts', 'src/cart.ts', '/elsewhere/x.ts']);
  });

  it('finds the files a conversation’s tools changed or named after a moment', () => {
    // Arrange
    const entries = [
      tool('t1', AT, ['/work/shop/old.ts']),
      tool('t2', LATER, ['/work/shop/cart.ts'], ['/work/shop/docs.md']),
      agent('a1', 'Done'),
    ];

    // Act
    const touched = models.rewind.filesTouched(entries, AT, '/work/shop');

    // Assert
    expect([...touched]).toEqual(['cart.ts', 'docs.md']);
  });

  it('recaps the messages for a new session, clipping long ones and keeping the newest when it is long', () => {
    // Arrange
    const long = 'x'.repeat(500);
    const many = Array.from({ length: 40 }, (_, index) => user(`u${index}`, `${index} ${long}`));

    // Act
    const short = models.rewind.recapOf([
      user('u1', 'Fix it'),
      tool('t1', AT, []),
      agent('a1', long),
    ]);
    const trimmed = models.rewind.recapOf(many);

    // Assert
    expect({
      short,
      starts: trimmed.split('\n')[2]?.startsWith('The user: 11 '),
      length: trimmed.length < 12_200,
    }).toEqual({
      short: `[The user rewound this task to an earlier turn: the files are as they were then, and what came after is gone.\nThe conversation up to there]\nThe user: Fix it\nYou: ${'x'.repeat(399)}…\n\n`,
      starts: true,
      length: true,
    });
  });
});
