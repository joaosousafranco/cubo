import { TestModels } from '../../../test/TestModels';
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
    it('finds the allow rule that holds the very same request, whatever its case and spacing', () => {
      // Arrange
      const tests = aRule({ id: 'tests', kind: 'allow', text: 'Run  the tests' });
      const rules = [
        aRule({ text: 'run the tests' }),
        aRule({ id: 'lint', kind: 'allow', text: 'npm run lint' }),
        tests,
      ];

      // Act
      const found = [
        models.ruleMatching.allowedBy(rules, { title: ' run the TESTS ' })?.id,
        models.ruleMatching.allowedBy(rules, { title: 'Run the build' }),
      ];

      // Assert
      expect(found).toEqual(['tests', undefined]);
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
