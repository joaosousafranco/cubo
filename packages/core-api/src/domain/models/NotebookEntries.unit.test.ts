import { TestModels } from '../../../test/TestModels';
import { InvalidNotebookEntryFailure } from './InvalidNotebookEntryFailure';
import type { NotebookEntry } from './NotebookEntry';

const models = new TestModels();

const NOW = '2026-12-11T10:00:00.000Z';

function anEntry(overrides: Partial<NotebookEntry> = {}): NotebookEntry {
  return {
    id: 'entry-1',
    floorId: 'floor-1',
    kind: 'convention',
    text: 'Money is kept in cents.',
    paths: [],
    source: { kind: 'you' },
    kept: true,
    uses: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('NotebookEntries', () => {
  it('keeps an entry on one line, its paths trimmed, once each and with forward slashes', () => {
    // Act
    const [entry] = models.notebookEntries.readEntry({
      kind: 'gotcha',
      text: '  The VAT tests\n  need a fixed clock. ',
      paths: [' src\\vat.ts ', 'src/vat.ts', ' '],
    });

    // Assert
    expect([
      entry,
      models.notebookEntries.readEntry({ kind: 'link', text: 'See the wiki.' })[0],
    ]).toEqual([
      { kind: 'gotcha', text: 'The VAT tests need a fixed clock.', paths: ['src/vat.ts'] },
      { kind: 'link', text: 'See the wiki.', paths: [] },
    ]);
  });

  it.each([
    ['nothing said', { text: ' ' }, 'Say what the floor learned.'],
    ['too long', { text: 'x'.repeat(601) }, 'Keep an entry under 600 characters.'],
    ['too many files', { paths: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'Name at most 5 files.'],
    [
      'a file outside the folder',
      { paths: ['../secrets'] },
      "Name each file inside the floor's folder, as it is written from there.",
    ],
    [
      'an absolute path',
      { paths: ['/etc/hosts'] },
      "Name each file inside the floor's folder, as it is written from there.",
    ],
    [
      'a drive',
      { paths: ['C:\\work'] },
      "Name each file inside the floor's folder, as it is written from there.",
    ],
  ])('refuses an entry with %s', (_, overrides, message) => {
    // Act
    const [, failure] = models.notebookEntries.readEntry({
      kind: 'decision',
      text: 'Use cents.',
      ...overrides,
    });

    // Assert
    expect(failure).toEqual(new InvalidNotebookEntryFailure(message));
  });

  it('writes the kept entries as one block, oldest first, with their files', () => {
    // Arrange
    const entries = [
      anEntry({
        id: 'b',
        kind: 'link',
        text: 'Design notes live in docs/design.md.',
        paths: ['docs/design.md'],
      }),
      anEntry({ id: 'a', kind: 'gotcha', text: 'The clock is fixed in tests.' }),
      anEntry({
        id: 'old',
        kind: 'decision',
        text: 'Cents, not floats.',
        createdAt: '2026-12-01T10:00:00.000Z',
      }),
      anEntry({ id: 'proposed', text: 'Not yet.', kept: false }),
    ];

    // Act
    const block = models.notebookEntries.notebookBlock(entries);

    // Assert
    expect(block).toBe(
      '[Floor notebook: what this floor has learned]\n' +
        '- Decision: Cents, not floats.\n' +
        '- Gotcha: The clock is fixed in tests.\n' +
        '- Link: Design notes live in docs/design.md. (docs/design.md)\n\n',
    );
  });

  it('writes nothing without kept entries', () => {
    // Act
    const block = models.notebookEntries.notebookBlock([anEntry({ kept: false })]);

    // Assert
    expect(block).toBe('');
  });

  it('flags a kept entry no task started with for 60 days', () => {
    // Arrange
    const old = '2026-10-01T10:00:00.000Z';

    // Act
    const flags = [
      models.notebookEntries.isUnused(anEntry({ createdAt: old }), NOW),
      models.notebookEntries.isUnused(
        anEntry({ createdAt: old, lastUsedAt: '2026-12-10T10:00:00.000Z' }),
        NOW,
      ),
      models.notebookEntries.isUnused(anEntry({ createdAt: old, kept: false }), NOW),
      models.notebookEntries.isUnused(anEntry(), NOW),
    ];

    // Assert
    expect(flags).toEqual([true, false, false, false]);
  });

  it('asks for the entries to be added to the project’s agent instructions file', () => {
    // Act
    const instruction = models.notebookEntries.exportInstruction([anEntry()]);

    // Assert
    expect(instruction).toMatch(
      /agent instructions file[\s\S]*\[Floor notebook: what this floor has learned\]\n- Convention: Money is kept in cents\.$/,
    );
  });
});
