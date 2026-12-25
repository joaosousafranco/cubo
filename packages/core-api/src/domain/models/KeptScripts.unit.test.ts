import { MAX_LISTED_SCRIPTS, MAX_SCRIPT_BYTES } from '@cubo/contract/kernel/KeptScripts';
import { TestModels } from '../../../test/TestModels';
import { InvalidKeptScriptFailure } from './InvalidKeptScriptFailure';
import type { KeptScript } from './KeptScript';

const models = new TestModels();
const rules = models.keptScripts;

const PROPOSAL = {
  path: '.cubo/scripts/db-report.mjs',
  name: 'db-report',
  description: '  Counts orders by status.  ',
  usage: ' node {path} <database file> ',
};

const aScript = (fields: Partial<KeptScript> = {}): KeptScript => ({
  id: 'script-1',
  floorId: 'floor-1',
  scope: 'floor',
  name: 'db-report',
  file: 'db-report.mjs',
  description: 'Counts orders.',
  usage: 'node {path}',
  source: { kind: 'you' },
  kept: true,
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
  ...fields,
});

const bytes = (text: string) => new TextEncoder().encode(text);

describe('KeptScripts', () => {
  describe('happy path', () => {
    it('reads a proposal, trimmed, with its staged path and extension', () => {
      // Act
      const [read] = rules.readProposal(PROPOSAL);

      // Assert
      expect(read).toEqual({
        stagedPath: '.cubo/scripts/db-report.mjs',
        name: 'db-report',
        extension: 'mjs',
        description: 'Counts orders by status.',
        usage: 'node {path} <database file>',
      });
    });

    it('reads what a proposal saves and the tools it uses, trimmed and without repeats', () => {
      // Act
      const [read] = rules.readProposal({
        ...PROPOSAL,
        saves: ` ${'a'.repeat(200)} `,
        uses: [' node ', 'jq', 'node', ' '],
      });

      // Assert
      expect({ saves: read?.saves, uses: read?.uses }).toEqual({
        saves: 'a'.repeat(200),
        uses: ['node', 'jq'],
      });
    });

    it('accepts ten tools, and counts a tool named twice once', () => {
      // Arrange
      const ten = Array.from({ length: 10 }, (_, index) => `tool${index}`);

      // Act
      const [exact] = rules.readProposal({ ...PROPOSAL, uses: ten });
      const [repeated] = rules.readProposal({ ...PROPOSAL, uses: [...ten, 'tool0', ' tool1 '] });

      // Assert
      expect({ exact: exact?.uses, repeated: repeated?.uses }).toEqual({
        exact: ten,
        repeated: ten,
      });
    });

    it('reads a proposal without what it saves or uses, as it is proposed today', () => {
      // Act
      const [read] = rules.readProposal({ ...PROPOSAL, saves: '  ', uses: [] });

      // Assert
      expect(read).toEqual({
        stagedPath: '.cubo/scripts/db-report.mjs',
        name: 'db-report',
        extension: 'mjs',
        description: 'Counts orders by status.',
        usage: 'node {path} <database file>',
      });
    });

    it('reads a script’s text', () => {
      // Act
      const [text] = rules.readText(bytes("print('é')\n"));

      // Assert
      expect(text).toBe("print('é')\n");
    });

    it('reads a script from a text file of the task’s folder', () => {
      // Act
      const [text] = rules.readContent({ kind: 'text', text: 'echo hi\n', size: 8 });

      // Assert
      expect(text).toBe('echo hi\n');
    });

    it('reads a script’s details, trimmed', () => {
      // Act
      const [details] = rules.readDetails({
        name: 'db-report',
        description: ' Counts. ',
        usage: ' sh {path} ',
      });

      // Assert
      expect(details).toEqual({ name: 'db-report', description: 'Counts.', usage: 'sh {path}' });
    });

    it('names a script’s file and place', () => {
      // Act
      const named = [
        rules.fileOf('db-report', 'mjs'),
        rules.placeOf(aScript()),
        rules.placeOf(aScript({ scope: 'global' })),
      ];

      // Assert
      expect(named).toEqual([
        'db-report.mjs',
        { scope: 'floor', floorId: 'floor-1' },
        { scope: 'global' },
      ]);
    });

    it('sees on a floor its own kept scripts and the global ones, oldest first', () => {
      // Arrange
      const scripts = [
        aScript({ id: 'newer', createdAt: '2026-12-19T12:00:00.000Z' }),
        aScript({
          id: 'global',
          scope: 'global',
          floorId: 'floor-2',
          createdAt: '2026-12-19T11:00:00.000Z',
        }),
        aScript({ id: 'elsewhere', floorId: 'floor-2' }),
        aScript({ id: 'proposal', kept: false }),
        aScript({ id: 'older', createdAt: '2026-12-19T09:00:00.000Z' }),
      ];

      // Act
      const visible = rules.visibleOn(scripts, 'floor-1').map((script) => script.id);

      // Assert
      expect(visible).toEqual(['older', 'global', 'newer']);
    });

    it('finds the kept script a name means on a floor', () => {
      // Arrange
      const scripts = [
        aScript({ id: 'mine' }),
        aScript({ id: 'theirs', floorId: 'floor-2', name: 'other' }),
      ];

      // Act
      const found = [
        rules.matching(scripts, 'floor-1', 'db-report')?.id,
        rules.matching(scripts, 'floor-1', 'other'),
      ];

      // Assert
      expect(found).toEqual(['mine', undefined]);
    });

    it('says which floor blocks moving a script to every floor, or back to its own', () => {
      // Arrange
      const moving = aScript({ id: 'moving' });
      const global = aScript({ id: 'global-one', scope: 'global' });
      const toGlobal = [moving, aScript({ id: 'theirs', floorId: 'floor-2' })];
      const toFloor = [global, aScript({ id: 'mine' })];

      // Act
      const clashes = [
        rules.scopeClash(toGlobal, moving, 'global'),
        rules.scopeClash([moving], moving, 'global'),
        rules.scopeClash(toFloor, global, 'floor'),
        rules.scopeClash([global], global, 'floor'),
        rules.scopeClash(
          [moving, aScript({ id: 'proposal', floorId: 'floor-2', kept: false })],
          moving,
          'global',
        ),
      ];

      // Assert
      expect(clashes).toEqual(['floor-2', undefined, 'floor-1', undefined, undefined]);
    });

    it('lists kept scripts for a first prompt, quoting a path with spaces', () => {
      // Act
      const block = rules.scriptsBlock([
        {
          name: 'db-report',
          description: 'Counts orders.',
          usage: 'node {path} <db>',
          path: '/home/ana/.cubo/global/scripts/db-report.mjs',
        },
        {
          name: 'tidy',
          description: 'Tidies logs.',
          usage: 'pwsh {path}',
          path: 'C:\\Users\\Ana Lima\\.cubo\\global\\scripts\\tidy.ps1',
        },
      ]);

      // Assert
      expect(block).toBe(
        '[Kept scripts: run one of these instead of redoing its work]\n' +
          '- db-report: Counts orders. Run: node /home/ana/.cubo/global/scripts/db-report.mjs <db>\n' +
          '- tidy: Tidies logs. Run: pwsh "C:\\Users\\Ana Lima\\.cubo\\global\\scripts\\tidy.ps1"\n\n',
      );
    });

    it('quotes a path once when the usage already quotes it, and a path with shell characters', () => {
      // Act
      const block = rules.scriptsBlock([
        {
          name: 'a',
          description: 'A.',
          usage: 'node "{path}"',
          path: '/Users/Ana Lima/.cubo/global/scripts/a.mjs',
        },
        {
          name: 'b',
          description: 'B.',
          usage: "sh '{path}'",
          path: '/Users/Ana Lima/.cubo/global/scripts/b.sh',
        },
        {
          name: 'c',
          description: 'C.',
          usage: 'sh {path}',
          path: '/home/o(n)e/.cubo/global/scripts/c.sh',
        },
      ]);

      // Assert
      expect(block.trim().split('\n').slice(1)).toEqual([
        '- a: A. Run: node "/Users/Ana Lima/.cubo/global/scripts/a.mjs"',
        "- b: B. Run: sh '/Users/Ana Lima/.cubo/global/scripts/b.sh'",
        '- c: C. Run: sh "/home/o(n)e/.cubo/global/scripts/c.sh"',
      ]);
    });

    it('lists the newest scripts when there are too many, still oldest first, and nothing for none', () => {
      // Arrange
      const many = Array.from({ length: MAX_LISTED_SCRIPTS + 1 }, (_, index) => ({
        name: `s${index}`,
        description: 'D.',
        usage: 'sh {path}',
        path: `/p/s${index}.sh`,
      }));

      // Act
      const lines = rules.scriptsBlock(many).trim().split('\n').slice(1);

      // Assert
      expect({
        count: lines.length,
        first: lines[0],
        last: lines.at(-1),
        none: rules.scriptsBlock([]),
      }).toEqual({
        count: MAX_LISTED_SCRIPTS,
        first: '- s1: D. Run: sh /p/s1.sh',
        last: `- s${MAX_LISTED_SCRIPTS}: D. Run: sh /p/s${MAX_LISTED_SCRIPTS}.sh`,
        none: '',
      });
    });
  });

  describe('error handling', () => {
    it.each([
      ['a long saves', { saves: 'a'.repeat(201) }, 'saves', 'saves: at most 200 characters'],
      [
        'too many tools',
        { uses: Array.from({ length: 11 }, (_, index) => `tool${index}`) },
        'uses',
        undefined,
      ],
      ['a tool that is not a command name', { uses: ['node;whoami'] }, 'uses', undefined],
      ['a long tool name', { uses: ['a'.repeat(41)] }, 'uses', undefined],
    ])('refuses %s', (_case, change, why, message) => {
      // Act
      const [, failure] = rules.readProposal({ ...PROPOSAL, ...change });

      // Assert
      expect({
        why: failure instanceof InvalidKeptScriptFailure ? failure.why : undefined,
        ...(message ? { message: failure?.message } : {}),
      }).toEqual({ why, ...(message ? { message } : {}) });
    });

    it.each([
      ['a path outside the staging folder', { path: 'scripts/db-report.mjs' }],
      ['a path that climbs out', { path: '.cubo/scripts/../../.env' }],
      ['a path with a dot segment', { path: '.cubo/scripts/./db-report.mjs' }],
      ['an absolute path', { path: '/tmp/.cubo/scripts/db-report.mjs' }],
      ['a backslash', { path: '.cubo\\scripts\\db-report.mjs' }],
      ['the staging folder itself', { path: '.cubo/scripts' }],
      ['no extension', { path: '.cubo/scripts/db-report' }],
      ['an odd extension', { path: '.cubo/scripts/db-report.m js' }],
      ['a name that is not kebab-case', { name: 'DB Report' }],
      ['an empty description', { description: '   ' }],
      ['a long description', { description: 'a'.repeat(301) }],
      ['an empty usage', { usage: ' ' }],
      ['a long usage', { usage: `node {path} ${'a'.repeat(300)}` }],
      ['a usage without the path', { usage: 'node db-report.mjs' }],
    ])('refuses %s', (_case, change) => {
      // Act
      const [, failure] = rules.readProposal({ ...PROPOSAL, ...change });

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });

    it('asks for forward slashes when the path has backslashes', () => {
      // Act
      const [, failure] = rules.readProposal({
        ...PROPOSAL,
        path: '.cubo\\scripts\\db-report.ps1',
      });

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'Write the path with forward slashes, such as .cubo/scripts/db-report.mjs.',
          'backslash',
        ),
      );
    });

    it.each([
      ['binary', { kind: 'binary', size: 4 } as const],
      ['too large to read', { kind: 'tooLarge', size: 5_000_000 } as const],
      ['not UTF-8', { kind: 'text', text: 'a\uFFFDb', size: 5 } as const],
      [
        'larger than a script may be',
        {
          kind: 'text',
          text: 'a'.repeat(MAX_SCRIPT_BYTES + 1),
          size: MAX_SCRIPT_BYTES + 1,
        } as const,
      ],
    ])('refuses a file of the task’s folder that is %s', (_case, content) => {
      // Act
      const [, failure] = rules.readContent(content);

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });

    it.each([
      ['too large', new Uint8Array(MAX_SCRIPT_BYTES + 1).fill(97)],
      ['binary, with a NUL', bytes('a\0b')],
      ['not UTF-8', new Uint8Array([0xff, 0xfe])],
    ])('refuses a script that is %s', (_case, content) => {
      // Act
      const [, failure] = rules.readText(content);

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });
  });
});
