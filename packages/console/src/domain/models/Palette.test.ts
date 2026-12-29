import type { RuleView } from '@cubo/contract/contract/OfficeSnapshot';

import { aFloor, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { MAX_RECENT, MAX_RESULTS, NO_MEMORY, Palette, type PaletteEntry } from './Palette';
import { Repeats } from './Repeats';

const palette = new Palette(new Repeats());

const A_RULE: RuleView = {
  id: 'rule-1',
  kind: 'instruction',
  title: 'Run the tests before finishing',
  text: 'Always run the tests.',
  builtIn: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const command = (id: string, text: string): PaletteEntry<string> => ({
  kind: 'command',
  key: `command:${id}`,
  text,
  command: id,
});

describe('Palette', () => {
  describe('memory', () => {
    it('reads what was stored, and forgets anything it cannot read', () => {
      // Arrange
      const stored = JSON.stringify({ pinned: ['task:a'], recent: ['person:b'] });

      // Act
      const read = [stored, null, '{nope', JSON.stringify({ pinned: 'x' })].map((value) =>
        palette.readMemory(value),
      );

      // Assert
      expect(read).toEqual([
        { pinned: ['task:a'], recent: ['person:b'] },
        NO_MEMORY,
        NO_MEMORY,
        NO_MEMORY,
      ]);
    });

    it('puts what was just opened first among the recent ones, once, and keeps only the latest', () => {
      // Arrange
      const full = {
        pinned: [],
        recent: Array.from({ length: MAX_RECENT }, (_, index) => `task:${index}`),
      };

      // Act
      const again = palette.remember(full, 'task:3');
      const fresh = palette.remember(full, 'task:new');

      // Assert
      expect({
        again: again.recent.slice(0, 2),
        length: again.recent.length,
        fresh: fresh.recent.at(-1),
      }).toEqual({
        again: ['task:3', 'task:0'],
        length: MAX_RECENT,
        fresh: `task:${MAX_RECENT - 2}`,
      });
    });

    it('pins a result and unpins it', () => {
      // Act
      const pinned = palette.togglePin(NO_MEMORY, 'floor:1');
      const unpinned = palette.togglePin(pinned, 'floor:1');

      // Assert
      expect({ pinned: pinned.pinned, unpinned: unpinned.pinned }).toEqual({
        pinned: ['floor:1'],
        unpinned: [],
      });
    });
  });

  describe('matching', () => {
    it('folds case and accents away', () => {
      // Act
      const folded = palette.fold('Definições ÁGUA');

      // Assert
      expect(folded).toBe('definicoes agua');
    });

    it('scores a word at the start above one at a word start, above one inside a word, and none when a word is missing', () => {
      // Act
      const scores = [
        palette.scoreOf('Review desk', ['rev']),
        palette.scoreOf('Open the review', ['rev']),
        palette.scoreOf('Prereview', ['rev']),
        palette.scoreOf('Review desk', ['rev', 'nope']),
      ];

      // Assert
      expect(scores).toEqual([3, 2, 1, undefined]);
    });

    it('reads three words or more as a sentence', () => {
      // Act
      const read = ['fix the login', 'fix login', '  '].map((value) => palette.isSentence(value));

      // Assert
      expect(read).toEqual([true, false, false]);
    });
  });

  describe('new task', () => {
    it('puts a sentence first, unless a result begins with it', () => {
      // Arrange
      const results = [{ text: 'Open  the Library' }];

      // Act
      const first = [
        palette.newTaskFirst('open the library', results),
        palette.newTaskFirst('round the vat', results),
        palette.newTaskFirst('open library', []),
      ];

      // Assert
      expect(first).toEqual([false, true, false]);
    });
  });

  describe('entries', () => {
    it('lists open tasks first, the latest first, then people, floors and rules', () => {
      // Arrange
      const snapshot = aSnapshot({
        tasks: [
          aTask({ id: 'done', status: 'closed', updatedAt: '2026-12-11T12:00:00.000Z' }),
          aTask({ id: 'older', updatedAt: '2026-12-01T10:00:00.000Z' }),
          aTask({ id: 'newer', updatedAt: '2026-12-10T10:00:00.000Z' }),
        ],
        rules: [A_RULE],
      });

      // Act
      const keys = palette.officeEntries(snapshot).map((entry) => entry.key);

      // Assert
      expect(keys).toEqual([
        'task:newer',
        'task:older',
        'task:done',
        'person:staff-1',
        'floor:floor-1',
        'rule:rule-1',
      ]);
    });

    it.each([
      [undefined, ['rule:rule-1']],
      [true, ['rule:rule-1', 'rule:sentence']],
    ] as const)(
      'lists a rule in your own words only where such rules are in force: %s',
      (sentenceRules, listed) => {
        // Arrange
        const snapshot = aSnapshot({
          staff: [],
          floors: [],
          rules: [A_RULE, { ...A_RULE, id: 'sentence', kind: 'sentence' }],
          ...(sentenceRules ? { sentenceRules } : {}),
        });

        // Act
        const keys = palette.officeEntries(snapshot).map((entry) => entry.key);

        // Assert
        expect(keys).toEqual(listed);
      },
    );

    it('finds the remembered entries that are still there, in the order remembered', () => {
      // Arrange
      const entries = palette.officeEntries(
        aSnapshot({ staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })] }),
      );

      // Act
      const found = palette.rememberedEntries(entries, [
        'person:staff-2',
        'task:gone',
        'floor:floor-1',
      ]);

      // Assert
      expect(found.map((entry) => entry.key)).toEqual(['person:staff-2', 'floor:floor-1']);
    });
  });

  describe('files', () => {
    it('brings back the files pinned or opened lately on floors still there, once each', () => {
      // Arrange
      const memory = {
        pinned: ['file:floor-1:src/a:b.ts', 'file:gone:x.ts'],
        recent: ['file:floor-1:src/a:b.ts', 'file::x.ts', 'task:task-1', 'file:floor-1'],
      };

      // Act
      const files = palette.rememberedFiles(aSnapshot(), memory);

      // Assert
      expect(files).toEqual([palette.fileEntry('floor-1', 'src/a:b.ts')]);
    });
  });

  describe('search', () => {
    it('finds nothing for an empty search', () => {
      // Act
      const found = palette.search(palette.officeEntries(aSnapshot()), '   ', NO_MEMORY);

      // Assert
      expect(found).toEqual([]);
    });

    it('ranks the better match first, and keeps the kinds in order on a tie', () => {
      // Arrange
      const entries = [
        ...palette.officeEntries(
          aSnapshot({
            floors: [aFloor({ name: 'orders' })],
            staff: [aPerson({ name: 'Orla' })],
            tasks: [aTask({ title: 'Reorder the list' })],
          }),
        ),
        command('tasks', 'Open tasks'),
      ];

      // Act
      const found = palette.search(entries, 'or', NO_MEMORY);

      // Assert
      expect(found.map((entry) => entry.text)).toEqual(['Orla', 'orders', 'Reorder the list']);
    });

    it('puts pinned results first, then recent ones', () => {
      // Arrange
      const entries = [
        command('a', 'Tasks one'),
        command('b', 'Tasks two'),
        command('c', 'Tasks three'),
      ];

      // Act
      const found = palette.search(entries, 'tasks', {
        pinned: ['command:c'],
        recent: ['command:b'],
      });

      // Assert
      expect(found.map((entry) => entry.key)).toEqual(['command:c', 'command:b', 'command:a']);
    });

    it('shows at most the most results', () => {
      // Arrange
      const entries = Array.from({ length: MAX_RESULTS + 5 }, (_, index) =>
        command(String(index), `Item ${index}`),
      );

      // Act
      const found = palette.search(entries, 'item', NO_MEMORY);

      // Assert
      expect(found).toHaveLength(MAX_RESULTS);
    });
  });
});
