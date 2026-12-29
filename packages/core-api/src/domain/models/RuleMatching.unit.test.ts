import { TestModels } from '../../../test/TestModels';
import { CommandPattern } from './CommandPattern';
import { CommandReadings } from './CommandReadings';
import { InvalidRuleFailure } from './InvalidRuleFailure';
import { BUILT_IN_RULES, type Rule } from './Rule';

const models = new TestModels();

function aRule(overrides: Partial<Rule> = {}): Rule {
  return {
    id: 'r1',
    kind: 'instruction',
    title: 'Tests',
    text: 'Write tests.',
    builtIn: false,
    createdAt: '2026-12-12T10:00:00.000Z',
    ...overrides,
  };
}

describe('RuleMatching', () => {
  describe('ruleText', () => {
    it('trims a rule’s title and text', () => {
      // Arrange
      const input = { kind: 'instruction' as const, title: '  Tests ', text: ' Write tests. ' };

      // Act
      const [text] = models.ruleMatching.ruleText(input);

      // Assert
      expect(text).toEqual({ title: 'Tests', text: 'Write tests.' });
    });

    it.each([
      [
        { kind: 'instruction' as const, title: ' ', text: 'x' },
        "A rule's title has 1 to 80 characters.",
      ],
      [
        { kind: 'instruction' as const, title: 'x'.repeat(81), text: 'x' },
        "A rule's title has 1 to 80 characters.",
      ],
      [
        { kind: 'check' as const, title: 'Build', text: '' },
        "This rule's text has 1 to 1000 characters.",
      ],
      [
        { kind: 'limit' as const, title: 'Paths', text: 'x'.repeat(401), limitOn: 'path' as const },
        "This rule's text has 1 to 400 characters.",
      ],
      [
        { kind: 'limit' as const, title: 'Paths', text: '.env' },
        'A limit says whether it stops edits to paths or commands.',
      ],
    ])('refuses %o', (input, message) => {
      // Arrange
      const expected = new InvalidRuleFailure(message);

      // Act
      const [, failure] = models.ruleMatching.ruleText(input);

      // Assert
      expect(failure).toEqual(expected);
    });
  });

  describe('ruleText, a rule written as a sentence', () => {
    const SENTENCE = 'Ask me before anything is published';

    it('titles the rule with its sentence when no title is given', () => {
      // Arrange
      const input = {
        kind: 'sentence' as const,
        title: '',
        text: ` ${SENTENCE} `,
        outcome: 'ask' as const,
      };

      // Act
      const [text] = models.ruleMatching.ruleText(input);

      // Assert
      expect(text).toEqual({ title: SENTENCE, text: SENTENCE });
    });

    it.each([
      [
        'a long sentence, on one line',
        `${'x'.repeat(60)}\n${'y'.repeat(60)}`,
        `${'x'.repeat(60)} ${'y'.repeat(18)}…`,
      ],
      ['a pair of code units at the cut', `${'x'.repeat(78)}😀 and more`, `${'x'.repeat(78)}…`],
    ])('cuts the title it derives from %s', (_case, sentence, title) => {
      // Arrange
      const input = {
        kind: 'sentence' as const,
        title: '',
        text: sentence,
        outcome: 'block' as const,
      };

      // Act
      const [text] = models.ruleMatching.ruleText(input);

      // Assert
      expect(text?.title).toBe(title);
    });

    it.each([10, 400])('takes a sentence of %i characters', (length) => {
      // Arrange
      const input = {
        kind: 'sentence' as const,
        title: 'Mine',
        text: 'x'.repeat(length),
        outcome: 'ask' as const,
      };

      // Act
      const [text] = models.ruleMatching.ruleText(input);

      // Assert
      expect(text).toEqual({ title: 'Mine', text: 'x'.repeat(length) });
    });

    it.each([
      [
        { title: '', text: '  email   ', outcome: 'ask' as const },
        'Write the rule as a full sentence.',
      ],
      [
        { title: '', text: 'x'.repeat(9), outcome: 'ask' as const },
        'Write the rule as a full sentence.',
      ],
      [
        { title: '', text: 'x'.repeat(401), outcome: 'ask' as const },
        'A rule in your own words has at most 400 characters.',
      ],
      [
        { title: 'x'.repeat(81), text: SENTENCE, outcome: 'ask' as const },
        "A rule's title has 1 to 80 characters.",
      ],
      [{ title: '', text: SENTENCE }, 'A rule in your own words says what happens: block or ask.'],
    ])('refuses %o', (input, message) => {
      // Arrange
      const rule = { kind: 'sentence' as const, ...input };

      // Act
      const [, failure] = models.ruleMatching.ruleText(rule);

      // Assert
      expect(failure).toEqual(new InvalidRuleFailure(message));
    });

    it('refuses an outcome on any other rule', () => {
      // Arrange
      const rule = {
        kind: 'instruction' as const,
        title: 'Tests',
        text: 'Write tests.',
        outcome: 'ask' as const,
      };

      // Act
      const [, failure] = models.ruleMatching.ruleText(rule);

      // Assert
      expect(failure).toEqual(
        new InvalidRuleFailure('Only a rule in your own words has an outcome.'),
      );
    });

    it('keeps a sentence rule out of the block a prompt carries', () => {
      // Arrange
      const rule = aRule({ kind: 'sentence', text: SENTENCE, outcome: 'ask' });

      // Act
      const block = models.ruleMatching.rulesBlock([rule]);

      // Assert
      expect(block).toBe('');
    });
  });

  it('knows the built-in rules', () => {
    // Arrange
    const ids = BUILT_IN_RULES.map((rule) => rule.id);

    // Act
    const known = [
      models.ruleMatching.isBuiltInRule(ids[0]!),
      models.ruleMatching.isBuiltInRule('r1'),
    ];

    // Assert
    expect(known).toEqual([true, false]);
  });

  it('applies a rule that is on and accepted, where its scope covers the place', () => {
    // Arrange
    const place = { floorId: 'f1', agentTypeId: 'software-engineer' };

    // Act
    const applies = [
      models.ruleMatching.appliesTo(aRule(), place),
      models.ruleMatching.appliesTo(aRule({ off: true }), place),
      models.ruleMatching.appliesTo(aRule({ suggested: true }), place),
      models.ruleMatching.appliesTo(aRule({ floorId: 'f2' }), place),
      models.ruleMatching.appliesTo(aRule({ floorId: 'f1', agentTypeId: 'tester' }), place),
      models.ruleMatching.appliesTo(
        aRule({ floorId: 'f1', agentTypeId: 'software-engineer' }),
        place,
      ),
    ];

    // Assert
    expect(applies).toEqual([true, false, false, false, false, true]);
  });

  describe('allowedBy', () => {
    const typed = aRule({ id: 'tests', kind: 'allow', byTitle: true, text: 'run the tests' });
    const exact = aRule({ id: 'exact', kind: 'exact', digest: 'd-1', text: 'npm test' });

    it.each([
      ['as written', 'run the tests', 'tests'],
      ['in another case', 'Run the tests', undefined],
      ['with other spacing', 'run  the tests', undefined],
      ['with a space around it', ' run the tests ', undefined],
      ['with a line break for a space', 'run the\ntests', undefined],
    ])('matches a rule you typed by its title, letter for letter: %s', (_, title, expected) => {
      // Arrange
      const rules = [aRule({ text: 'run the tests' }), typed];

      // Act
      const found = models.ruleMatching.allowedBy(rules, { title })?.id;

      // Assert
      expect(found).toBe(expected);
    });

    it('takes the exact rule over a typed one, so its command is not asked about twice', () => {
      // Arrange
      const rules = [{ ...typed, text: 'npm test' }, exact];

      // Act
      const found = models.ruleMatching.allowedBy(rules, { title: 'npm test' }, 'd-1');

      // Assert
      expect(found).toBe(exact);
    });

    it('allows nothing from a rule that only holds a title', () => {
      // Arrange
      const old = aRule({ kind: 'allow', text: 'npm test' });

      // Act
      const found = models.ruleMatching.allowedBy([old], { title: 'npm test' }, 'd-1');

      // Assert
      expect(found).toBeUndefined();
    });

    it('matches an exact rule by its digest alone', () => {
      // Act
      const found = [
        models.ruleMatching.allowedBy([exact], { title: 'another title' }, 'd-1')?.id,
        models.ruleMatching.allowedBy([exact], { title: 'npm test' }, 'd-2'),
        models.ruleMatching.allowedBy([exact], { title: 'npm test' }),
        models.ruleMatching.allowedBy([aRule({ kind: 'exact' })], { title: 'npm test' }),
      ];

      // Assert
      expect(found).toEqual(['exact', undefined, undefined, undefined]);
    });

    it.each([
      ['whose own title differs', { asAsked: { title: 'Permission requested' } }, undefined],
      ['whose own text alone differs', { asAsked: { title: 'run the tests' } }, 'tests'],
      ['part of which was not read', { partlyUnread: true as const }, undefined],
      ['reported as a plan', { reportedKind: 'switch_mode' as const }, undefined],
    ])('by a typed title, on a request %s', (_, given, expected) => {
      // Act
      const found = models.ruleMatching.allowedBy([typed], { title: 'run the tests', ...given });

      // Assert
      expect(found?.id).toBe(expected);
    });

    it('allows no request part of which was not read, even by its digest', () => {
      // Arrange
      const request = { title: 'npm test', partlyUnread: true as const };

      // Act
      const found = models.ruleMatching.allowedBy([exact], request, 'd-1');

      // Assert
      expect(found).toBeUndefined();
    });

    it('allows no plan, by a title or by a digest', () => {
      // Arrange
      const plan = { title: 'run the tests', toolKind: 'switch_mode' as const };

      // Act
      const found = models.ruleMatching.allowedBy([typed, exact], plan, 'd-1');

      // Assert
      expect(found).toBeUndefined();
    });
  });

  describe('brokenLimit', () => {
    const secrets = aRule({ id: 'secrets', kind: 'limit', limitOn: 'path', text: '**/.env*' });
    const lock = aRule({ id: 'lock', kind: 'limit', limitOn: 'path', text: './package-lock.json' });
    const force = aRule({
      id: 'force',
      kind: 'limit',
      limitOn: 'command',
      text: 'git push*--force',
    });
    const rules = [aRule(), secrets, lock, force];

    it('finds a path limit an edit breaks, in the task’s folder or outside it', () => {
      // Arrange
      const edit = (paths: string[]) => ({ toolKind: 'edit' as const, title: 'Edit', paths });

      // Act
      const broken = [
        models.ruleMatching.brokenLimit(rules, edit(['/work/app/config/.env.local']), '/work/app/'),
        models.ruleMatching.brokenLimit(
          rules,
          edit(['C:\\work\\app\\package-lock.json']),
          'C:\\work\\app',
        ),
        models.ruleMatching.brokenLimit(rules, edit(['/elsewhere/package-lock.json']), '/work/app'),
        models.ruleMatching.brokenLimit(
          rules,
          { toolKind: 'delete', title: 'Delete' },
          '/work/app',
        ),
      ];

      // Assert
      expect(broken.map((rule) => rule?.id)).toEqual(['secrets', 'lock', undefined, undefined]);
    });

    it.each([
      './package-lock.json',
      'src/../package-lock.json',
      '.\\package-lock.json',
      '/work/app/./package-lock.json',
      '/work/app/src//..//package-lock.json',
      '/elsewhere/../work/app/package-lock.json',
      '../app/../app/./config/.env',
      '../app/package-lock.json',
      '/../work/app/package-lock.json',
      '../../work/app/package-lock.json',
    ])('reads the path %s for what it names', (path) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        { toolKind: 'edit', title: 'Edit', paths: [path] },
        '/work/app',
      );

      // Assert
      expect(broken).toBeDefined();
    });

    it.each([
      ['C:\\work\\app', 'C:\\..\\work\\app\\package-lock.json'],
      ['C:\\work\\app', '..\\app\\package-lock.json'],
      ['\\\\host\\share\\app', './package-lock.json'],
      ['\\\\host\\share\\app', 'a/../package-lock.json'],
      ['\\\\host\\share\\app', '\\\\host\\share\\app\\x\\..\\package-lock.json'],
      ['\\\\host\\share\\app', '\\\\host\\share\\..\\app\\package-lock.json'],
      ['/work/x/../app/', '/work/app/package-lock.json'],
      ['/work/./app', 'package-lock.json'],
    ])('reads under %s the path %s for what it names', (root, path) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        { toolKind: 'edit', title: 'Edit', paths: [path] },
        root,
        { host: { isWindows: () => root.includes('\\'), isMac: () => false } },
      );

      // Assert
      expect(broken?.id).toBe('lock');
    });

    const hostOf = (system: 'linux' | 'mac' | 'windows') => ({
      isWindows: () => system === 'windows',
      isMac: () => system === 'mac',
    });

    const editOf = (path: string) => ({ toolKind: 'edit' as const, title: 'Edit', paths: [path] });

    it.each([
      ['mac', '/work/App', '/Work/app/package-lock.json', 'lock'],
      ['windows', 'C:\\Work\\App', 'c:/work/app/package-lock.json', 'lock'],
      ['linux', '/work/App', '/Work/app/package-lock.json', undefined],
    ] as const)('compares the folder as %s names it', (system, root, path, broken) => {
      // Act
      const limit = models.ruleMatching.brokenLimit(rules, editOf(path), root, {
        host: hostOf(system),
      });

      // Assert
      expect(limit?.id).toBe(broken);
    });

    it.each([
      [
        'the folder',
        '/work/caf\u00e9',
        '/work/cafe\u0301/package-lock.json',
        './package-lock.json',
      ],
      ['the file', '/work/app', '/work/app/cafe\u0301.txt', 'caf\u00e9.txt'],
      ['the limit', '/work/app', '/work/app/caf\u00e9.txt', 'cafe\u0301.txt'],
      ['a name with a line break', '/work/app', '/work/app/config/a\nb', 'config/**'],
      ['two leading slashes', '/work/app', '//work/app/package-lock.json', './package-lock.json'],
    ])('reads %s for what it names', (_case, root, path, text) => {
      // Arrange
      const limit = aRule({ id: 'named', kind: 'limit', limitOn: 'path', text });

      // Act
      const broken = models.ruleMatching.brokenLimit([limit], editOf(path), root);

      // Assert
      expect(broken?.id).toBe('named');
    });

    it('keeps the two leading slashes of a Windows share', () => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        editOf('//work/app/package-lock.json'),
        '/work/app',
        { host: hostOf('windows') },
      );

      // Assert
      expect(broken).toBeUndefined();
    });

    const other = (input: unknown, extra: object = {}) => ({
      toolKind: 'other' as const,
      title: 'Write',
      paths: ['/work/app/.env'],
      reviewInput: { title: 'Write', input, ...extra },
    });

    it.each([
      ['new text', other({ path: '/work/app/.env', content: 'KEY=1' })],
      ['text to replace', other({ path: '.env', before: 'a', after: 'b' })],
      ['a list of changes', other({ edits: [{ path: '.env', new_str: 'x' }] })],
      ['only a change to show', other({ path: '.env' }, { content: [{ type: 'diff' }] })],
      ['text the office could not read', other(undefined, { unread: true })],
      ['text too long to read', other(undefined, { tooLong: true })],
      ['an empty text to write', other({ path: '.env', content: '' })],
      ['a switch that deletes', other({ path: '.env', delete: true })],
      [
        'a new name for a file it locates too',
        other({ path: 'a', new_path: '.env' }, { locations: [{ path: 'a' }, { path: '.env' }] }),
      ],
      ['text under a file field', other({ file: { path: '.env', content: 'x' } })],
      ['text in a list of paths', other({ paths: [{ path: '.env', content: 'x' }] })],
      ['an object as a description', other({ path: '.env', description: { content: 'x' } })],
      ['a list as a command’s description', other({ path: '.env', command_description: ['x'] })],
      ['an object as a folder to run in', other({ path: '.env', cwd: { content: 'x' } })],
      ['a list as a server name', other({ path: '.env', serverName: ['x'] })],
    ])('holds a path limit for a request of no particular kind with %s', (_, request) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(rules, request, '/work/app');

      // Assert
      expect(broken?.id).toBe('secrets');
    });

    it.each([
      ['new text', other({ path: '.env', content: 'x' })],
      ['a change to show', other({ path: '.env' }, { content: [{ type: 'diff' }] })],
    ])('holds a path limit for a request that names no kind, with %s', (_, request) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        { ...request, toolKind: undefined },
        '/work/app',
      );

      // Assert
      expect(broken?.id).toBe('secrets');
    });

    it.each([
      ['only a path', other({ path: '/work/app/.env' })],
      ['a path and words about it', other({ path: '.env', description: 'Look', timeout: 5 })],
      [
        'a path the request locates too',
        other('/work/app/.env', { locations: [{ path: '/work/app/.env' }] }),
      ],
      ['a list of paths', other({ paths: ['.env', 'a.ts'] })],
      ['a field with nothing in it', other({ path: '.env', content: null })],
      ['no kind and only a path', { ...other({ path: '.env' }), toolKind: undefined }],
      ['no input', other(undefined)],
      ['no full text', { ...other({}), reviewInput: undefined }],
      ['another file', { ...other({ text: 'x' }), paths: ['/work/app/a.ts'] }],
      ['the kind of a read', { ...other({ path: '.env', text: 'x' }), toolKind: 'read' as const }],
    ])('lets a request with %s pass a path limit', (_, request) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(rules, request, '/work/app');

      // Assert
      expect(broken).toBeUndefined();
    });

    it('holds a path limit for where a move sends a file', () => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        {
          toolKind: 'move',
          title: 'Move',
          paths: ['/work/app/a'],
          destinations: ['/work/app/package-lock.json'],
        },
        '/work/app',
      );

      // Assert
      expect(broken?.id).toBe('lock');
    });

    it('holds a path limit under the second folder given too', () => {
      // Act
      const broken = models.ruleMatching.brokenLimit(
        rules,
        editOf('/work/app/package-lock.json'),
        '/copies/task-1',
        { otherRoot: '/work/app' },
      );

      // Assert
      expect(broken?.id).toBe('lock');
    });

    it.each([
      ['inside the task’s own folder', '/floors/t/copy/files/src/a.ts', undefined],
      ['relative to the task’s own folder', 'src/a.ts', undefined],
      ['in the floor’s folder', '/work/files/a.ts', 'files'],
    ])('reads a path %s against one folder', (_case, path, broken) => {
      // Arrange
      const limit = aRule({ id: 'files', kind: 'limit', limitOn: 'path', text: '**/files/**' });

      // Act
      const held = models.ruleMatching.brokenLimit([limit], editOf(path), '/floors/t/copy/files', {
        otherRoot: '/work/files',
      });

      // Assert
      expect(held?.id).toBe(broken);
    });

    it('leaves a file whose name only ends like a `**/name` limit', () => {
      // Arrange
      const limit = aRule({ id: 'named', kind: 'limit', limitOn: 'path', text: '**/name' });

      // Act
      const held = models.ruleMatching.brokenLimit([limit], editOf('othername'), '/work/app');

      // Assert
      expect(held).toBeUndefined();
    });

    it.each([
      ['mac', undefined],
      ['windows', undefined],
      ['linux', 'floor'],
    ] as const)('knows its own folder in another case as %s names it', (system, broken) => {
      // Arrange
      const limit = aRule({ id: 'floor', kind: 'limit', limitOn: 'path', text: 't/**' });

      // Act
      const held = models.ruleMatching.brokenLimit(
        [limit],
        editOf('/floors/t/copy/Files/a.ts'),
        '/floors/t/copy/files',
        { host: hostOf(system), otherRoot: '/floors' },
      );

      // Assert
      expect(held?.id).toBe(broken);
    });

    it.each([
      ['by a `..` out of its own folder', '/copies/task-1/../../work/app/package-lock.json'],
      ['by its whole path', '/work/app/package-lock.json'],
    ])('holds a limit on a file of the floor’s folder reached %s', (_case, path) => {
      // Act
      const broken = models.ruleMatching.brokenLimit(rules, editOf(path), '/copies/task-1', {
        otherRoot: '/work/app',
      });

      // Assert
      expect(broken?.id).toBe('lock');
    });

    it('holds a limit written as a whole path on a file of the floor’s folder', () => {
      // Arrange
      const limit = aRule({ id: 'whole', kind: 'limit', limitOn: 'path', text: '/work/app/a.ts' });

      // Act
      const broken = models.ruleMatching.brokenLimit(
        [limit],
        editOf('/work/app/a.ts'),
        '/copies/task-1',
        { otherRoot: '/work/app' },
      );

      // Assert
      expect(broken?.id).toBe('whole');
    });

    it('builds the pattern of each path limit once, however many paths the request names', () => {
      // Arrange
      const built = vi.spyOn(models.ruleMatching, 'globPattern');

      // Act
      models.ruleMatching.brokenLimit(
        rules,
        { toolKind: 'edit', title: 'Edit', paths: ['a', 'b', 'c'] },
        '/work/app',
      );

      // Assert
      expect(built.mock.calls).toEqual([['**/.env*'], ['./package-lock.json']]);
      built.mockRestore();
    });

    it('finds a command limit a command breaks, whatever its spacing and case', () => {
      // Arrange
      const run = (title: string, detail?: string) => ({
        toolKind: 'execute' as const,
        title,
        ...(detail ? { detail } : {}),
      });

      // Act
      const broken = [
        models.ruleMatching.brokenLimit(rules, run('git   PUSH origin main --force'), '/work/app'),
        models.ruleMatching.brokenLimit(
          rules,
          run('Run a command', 'git push origin --force-with-lease'),
          '/work/app',
        ),
        models.ruleMatching.brokenLimit(rules, run('git push origin main'), '/work/app'),
        models.ruleMatching.brokenLimit(
          rules,
          { toolKind: 'read', title: 'git push --force' },
          '/work/app',
        ),
      ];

      // Assert
      expect(broken.map((rule) => rule?.id)).toEqual(['force', 'force', undefined, undefined]);
    });
  });

  it('reads path and command patterns', () => {
    // Arrange
    const glob = models.ruleMatching.globPattern('src/?/*.ts');
    const command = models.ruleMatching.commandPattern('ls  -a?');
    const word = models.ruleMatching.commandPattern('sudo');
    const symbol = models.ruleMatching.commandPattern('$(sudo');

    // Act
    const matches = [
      glob.test('src/a/b.ts'),
      glob.test('src/ab/b.ts'),
      command.test('run ls -a? now'),
      command.test('ls -ab'),
      word.test('/usr/bin/sudo ls'),
      word.test('echo $(sudo ls)'),
      word.test('cat visudo.txt'),
      symbol.test('x$(sudo ls)'),
    ];

    // Assert
    expect(matches).toEqual([true, false, true, false, true, true, false, true]);
  });

  it.each([
    ['nothing to take off', 'ls', ['ls']],
    ['quotes', 'ls "a"', ['ls "a"', 'ls a']],
  ])('matches each way of reading a command once, with %s', (_name, command, readings) => {
    // Arrange
    const test = vi.spyOn(CommandPattern.prototype, 'test');
    const limit = aRule({ kind: 'limit', limitOn: 'command', text: 'sudo' });

    // Act
    models.ruleMatching.brokenLimit([limit], { title: command, command }, '/work/app');

    // Assert
    expect(test.mock.calls.map(([text]) => text)).toEqual(readings);
  });

  it('works out the readings of each text once, whatever the number of limits', () => {
    // Arrange
    const read = vi.spyOn(CommandReadings.prototype, 'of');
    const limits = ['doas', 'runas', 'pkexec'].map((text) =>
      aRule({ kind: 'limit', limitOn: 'command', text }),
    );

    // Act
    models.ruleMatching.brokenLimit(
      limits,
      { title: 'ls', command: 'ls', commandContext: ['cwd'] },
      '/work/app',
    );

    // Assert
    expect(read.mock.calls).toEqual([['cwd'], ['ls']]);
  });

  it('says who may have refused an edit or a command wherever there is a limit', () => {
    // Arrange
    const path = aRule({ kind: 'limit', limitOn: 'path', title: 'Secrets', text: '.env' });
    const command = aRule({ kind: 'limit', limitOn: 'command', title: 'Force', text: 'push -f' });
    const instruction = aRule({ kind: 'instruction', title: 'Tests', text: 'Write them first.' });

    // Act
    const blocks = [[path], [command], [instruction]].map((rules) =>
      models.ruleMatching.rulesBlock(rules),
    );

    // Assert
    expect(
      blocks.map((block) =>
        block.includes('an edit or a command that is refused, the office may have refused it'),
      ),
    ).toEqual([true, true, false]);
  });

  it('writes the block every prompt starts with, or nothing without rules', () => {
    // Arrange
    const rules = [
      aRule({ title: 'Tests', text: 'Write tests\n  first.' }),
      aRule({ kind: 'check', title: 'Build', text: 'npm run build' }),
    ];

    // Act
    const blocks = [models.ruleMatching.rulesBlock(rules), models.ruleMatching.rulesBlock([])];

    // Assert
    expect(blocks).toEqual([
      '[Rules: follow these in everything you do]\n- Tests: Write tests first.\n\n',
      '',
    ]);
  });
});
