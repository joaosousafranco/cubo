import { TestModels } from '../../../test/TestModels';
import type { ReviewInput } from './ReviewInput';

const { exactRequests } = new TestModels();

const REQUEST = {
  title: 'npm test',
  toolKind: 'execute' as const,
  options: [
    { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
    { id: 'no', name: 'Reject', kind: 'reject_once' as const },
  ],
};
const INPUT: ReviewInput = { title: 'npm test', input: { command: 'npm test' } };
const START = {
  command: 'npm',
  args: ['test'],
  env: {},
  cwd: '/work',
  taskFolder: '/work',
};

describe('ExactRequests', () => {
  describe('ofRequest', () => {
    it('keeps the same digest for the same request, whatever the order of its input', () => {
      // Arrange
      const one = { title: 'npm test', input: { command: 'npm test', timeout: 5 } };
      const other = { title: 'npm test', input: { timeout: 5, command: 'npm test' } };

      // Act
      const digests = [one, other].map((input) => exactRequests.ofRequest(REQUEST, input));

      // Assert
      expect(digests[0]).toMatch(/^[0-9a-f]{64}$/);
      expect(digests[1]).toBe(digests[0]);
    });

    it.each([
      ['another title', { ...REQUEST, title: 'npm run test' }, INPUT],
      ['another case', { ...REQUEST, title: 'NPM test' }, INPUT],
      ['another kind', { ...REQUEST, toolKind: 'edit' as const }, INPUT],
      ['another row of the dial', { ...REQUEST, actionKind: 'outside' as const }, INPUT],
      ['another text', { ...REQUEST, detail: 'x' }, INPUT],
      ['another path', { ...REQUEST, paths: ['a.ts'] }, INPUT],
      ['other input', REQUEST, { ...INPUT, input: { command: 'npm test -- -u' } }],
      ['a line break', REQUEST, { ...INPUT, input: { command: 'npm\ntest' } }],
      ['another tool', REQUEST, { ...INPUT, tool: 'Bash' }],
    ])('differs for %s', (_, request, input) => {
      // Act
      const digest = exactRequests.ofRequest(request, input);

      // Assert
      expect(digest).not.toBe(exactRequests.ofRequest(REQUEST, INPUT));
      expect(digest).toBeDefined();
    });

    const deep = () => {
      let value: unknown = 'x';
      for (let level = 0; level < 100_000; level += 1) value = [value];
      return value;
    };

    it.each([
      ['a question', { ...REQUEST, question: true as const }, INPUT],
      ['a plan', { ...REQUEST, toolKind: 'switch_mode' as const }, INPUT],
      ['no one-time allow', { ...REQUEST, options: [REQUEST.options[1]!] }, INPUT],
      [
        'two one-time allows',
        { ...REQUEST, options: [...REQUEST.options, { ...REQUEST.options[0]!, id: 'all' }] },
        INPUT,
      ],
      ['no full text', REQUEST, undefined],
      ['a full text that says nothing of what runs', REQUEST, { title: 'npm test' }],
      ['a full text not read whole', REQUEST, { ...INPUT, unread: true as const }],
      ['a full text cut for its length', REQUEST, { ...INPUT, tooLong: true as const }],
      ['what depends on a page or a shell', REQUEST, { ...INPUT, onceOnly: true as const }],
      ['an input too deep to write out', REQUEST, { title: 'x', input: { command: deep() } }],
    ])('is not offered for %s', (_, request, input) => {
      // Act
      const digest = exactRequests.ofRequest(request, input);

      // Assert
      expect(digest).toBeUndefined();
    });
  });

  describe('ofStart', () => {
    it('keeps the command and its arguments apart, in whichever task’s own folder', () => {
      // Act
      const digests = [
        START,
        { ...START, cwd: '/other', taskFolder: '/other' },
        { ...START, args: ['TEST'] },
        { ...START, command: 'npm test', args: [] },
      ].map((run) => exactRequests.ofStart(run));

      // Assert
      expect(digests[1]).toBe(digests[0]);
      expect(new Set(digests).size).toBe(3);
    });

    it.each([
      ['another folder', { ...START, cwd: '/work/sub' }],
      ['a variable', { ...START, env: { CI: '1' } }],
    ])('is not offered in %s', (_, run) => {
      // Act
      const digest = exactRequests.ofStart(run);

      // Assert
      expect(digest).toBeUndefined();
    });
  });

  describe('sameAs', () => {
    it('gives two cards one row only when the office holds the very same', () => {
      // Act
      const rows = [
        exactRequests.sameAs('one', REQUEST, INPUT),
        exactRequests.sameAs('two', REQUEST, INPUT),
        exactRequests.sameAs('three', { ...REQUEST, title: 'npm test\u200B' }, INPUT),
        exactRequests.sameAs('four', REQUEST, { ...INPUT, input: { command: 'rm' } }),
        exactRequests.sameAs('five', { ...REQUEST, options: [REQUEST.options[0]!] }, INPUT),
        exactRequests.sameAs('six', REQUEST, undefined),
      ];

      // Assert
      expect(rows[1]).toBe(rows[0]);
      expect(new Set(rows).size).toBe(5);
    });

    it.each([
      ['not read whole', { ...INPUT, unread: true as const }],
      ['cut for its length', { ...INPUT, tooLong: true as const }],
      ['dependent on a page or a shell', { ...INPUT, onceOnly: true as const }],
      ['too deep to write out', { title: 'x', input: [] as unknown[] }],
    ])('keeps a request %s on a row of its own', (name, input) => {
      // Arrange
      if (name === 'too deep to write out') {
        let value: unknown = 'x';
        for (let level = 0; level < 100_000; level += 1) value = [value];
        Object.assign(input, { input: value });
      }

      // Act
      const row = exactRequests.sameAs('card-1', REQUEST, input);

      // Assert
      expect(row).toBe('card-1');
    });

    it('tells terminal starts apart by folder and variables, values included', () => {
      // Act
      const rows = [
        START,
        { ...START },
        { ...START, cwd: '/work/sub' },
        { ...START, env: { A: '1' } },
        { ...START, env: { A: '2' } },
      ].map((run) => exactRequests.startSameAs(run));

      // Assert
      expect(rows[1]).toBe(rows[0]);
      expect(new Set(rows).size).toBe(4);
    });
  });

  describe('what a rule shows', () => {
    it('keeps no secret in its title or text, and cuts both', () => {
      // Arrange
      const token = `ghp_${'A1b2C3d4'.repeat(5)}`;

      // Act
      const shown = exactRequests.shown(`Allow: ${token} ${'x'.repeat(200)}`, {
        title: 'curl',
        detail: `${token}\n${'y'.repeat(500)}`,
      });

      // Assert
      expect(JSON.stringify(shown)).not.toContain(token);
      expect(shown.title).toHaveLength(80);
      expect(shown.text).toHaveLength(400);
      expect(shown.text.startsWith('curl\n')).toBe(true);
    });

    it('never cuts a character in half', () => {
      // Act
      const shown = exactRequests.shown(`${'a'.repeat(79)}😀`, { title: 'ls' });

      // Assert
      expect(shown).toEqual({ title: 'a'.repeat(79), text: 'ls' });
    });
  });
});
