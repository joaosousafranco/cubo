import { TestModels } from '../../../test/TestModels';
import { InvalidRuleFailure } from './InvalidRuleFailure';

const models = new TestModels();

const OPTIONS = [
  { id: 'yes', name: 'Allow', kind: 'allow_once' },
  { id: 'no', name: 'Reject', kind: 'reject_once' },
] as const;

describe('WorkshopRules', () => {
  it('tells the agent which file it writes, in which format, starting from the current one when it changes it', () => {
    // Act
    const fresh = models.workshopRules.workshopPersona('agentType');
    const change = models.workshopRules.workshopPersona('skill', '---\nname: lint\n---');
    const rule = models.workshopRules.workshopPersona('rule');

    // Assert
    expect([
      fresh.includes('an agent type') &&
        fresh.includes('AGENT.md') &&
        fresh.includes('Start AGENT.md'),
      change.includes('a skill') && change.includes('holds the current version'),
      rule.includes('a guard rail') && rule.includes('limit-on'),
    ]).toEqual([true, true, true]);
  });

  it('turns the settings the user chose into one line of AGENT.md keys, and says nothing when none were chosen', () => {
    // Act
    const line = models.workshopRules.preferencesNote({
      defaultRunMode: 'streamlined',
      model: 'opus',
      effort: 'high',
      tools: [],
      skills: ['lint', 'review'],
      recurrent: true,
      mayWrite: false,
      mayRun: false,
    });
    const some = models.workshopRules.preferencesNote({ tools: ['web', 'browser'] });
    const none = models.workshopRules.preferencesNote({});

    // Assert
    expect({ line, some, none }).toEqual({
      line: 'The user chose these settings; keep them in the AGENT.md frontmatter unless asked to change them: run-mode: streamlined; model: opus; effort: high; tools: none; skills: lint, review; recurrent: true; may-write: false; may-run: false.',
      some: 'The user chose these settings; keep them in the AGENT.md frontmatter unless asked to change them: tools: web, browser.',
      none: undefined,
    });
  });

  it('tells a playbook’s agent the PLAYBOOK.md format and the agent types it may name', () => {
    // Act
    const persona = models.workshopRules.workshopPersona(
      'playbook',
      undefined,
      'Agent types: software-engineer — Software Engineer',
    );
    const bare = models.workshopRules.workshopPersona('playbook');

    // Assert
    expect({
      noun: persona.startsWith('You help the user write a playbook'),
      file: persona.includes('Start PLAYBOOK.md'),
      format: [
        'send-back',
        'Who:',
        'Gate:',
        'at most 10 steps',
        'from 0 to 5',
        'at most 64',
        'at most 60',
        'at most 300',
        'at most 80',
        'any, git or folder',
      ].filter((word) => !persona.includes(word)),
      context: persona.endsWith('Agent types: software-engineer — Software Engineer'),
      bare: bare.includes('Agent types:'),
    }).toEqual({ noun: true, file: true, format: [], context: true, bare: false });
  });

  it('titles a workshop with the draft’s own name or title, else the one it had', () => {
    // Act
    const titles = [
      models.workshopRules.workshopTitle('playbook', '---\ntitle: Spike\n---\n', 'Fallback'),
      models.workshopRules.workshopTitle('agentType', '---\ntitle: Reviewer\n---\n', 'Fallback'),
      models.workshopRules.workshopTitle('skill', '---\nname: lint\n---\n', 'Fallback'),
      models.workshopRules.workshopTitle('rule', '---\nkind: limit\n---\n', 'Fallback'),
      models.workshopRules.workshopTitle('agentType', 'no frontmatter', 'Fallback'),
      models.workshopRules.workshopTitle('agentType', undefined, 'Fallback'),
      models.workshopRules.workshopTitle('connection', '---\nname: Issues\n---\n', 'Fallback'),
      models.workshopRules.workshopTitle('harness', '---\nname: My agent\n---\n', 'Fallback'),
    ];

    // Assert
    expect(titles).toEqual([
      'Spike',
      'Reviewer',
      'lint',
      'Fallback',
      'Fallback',
      'Fallback',
      'Issues',
      'My agent',
    ]);
  });

  it.each([
    [
      'connection',
      'a connection',
      'CONNECTION.md',
      ['mcpStdio, mcpHttp, openapi or graphql', 'header <Header-Name>'],
    ],
    ['harness', 'a harness', 'HARNESS.md', ['## Environment', 'manual, plan, streamlined or yolo']],
  ] as const)(
    'tells a %s’s agent its format and never to write a secret',
    (kind, noun, file, format) => {
      // Act
      const persona = models.workshopRules.workshopPersona(kind);

      // Assert
      expect({
        noun: persona.includes(`write ${noun} for`),
        file: persona.includes(`the file ${file}`),
        format: format.map((text) => persona.includes(text)),
        secrets: persona.includes(
          'Never write a token, key, password or variable value. Name it; the user types it when they save.',
        ),
      }).toEqual({ noun: true, file: true, format: [true, true], secrets: true });
    },
  );

  it('knows a path inside the folder, with either separator, and nothing above it', () => {
    // Act
    const answers = [
      models.workshopRules.isInside('/w/1/AGENT.md', '/w/1'),
      models.workshopRules.isInside('C:\\w\\1\\AGENT.md', 'C:\\w\\1'),
      models.workshopRules.isInside('/w/1', '/w/1'),
      models.workshopRules.isInside('/w/10/AGENT.md', '/w/1'),
      models.workshopRules.isInside('/w/1/../2/AGENT.md', '/w/1'),
      models.workshopRules.isInside('/w/1/./AGENT.md', '/w/1'),
    ];

    // Assert
    expect(answers).toEqual([true, true, true, false, false, false]);
  });

  it('lets the agent read, and write its draft, and refuses anything else', () => {
    // Act
    const answers = [
      models.workshopRules.workshopDecision(
        { toolKind: 'read', options: OPTIONS },
        '/w/1',
        'agentType',
      ),
      models.workshopRules.workshopDecision(
        { toolKind: 'edit', paths: ['/w/1/AGENT.md'], options: OPTIONS },
        '/w/1',
        'agentType',
      ),
      models.workshopRules.workshopDecision(
        { toolKind: 'edit', paths: ['/src/app.ts'], options: OPTIONS },
        '/w/1',
        'agentType',
      ),
      models.workshopRules.workshopDecision(
        { toolKind: 'delete', options: OPTIONS },
        '/w/1',
        'agentType',
      ),
      models.workshopRules.workshopDecision(
        { toolKind: 'move', paths: ['/w/1/a', '/w/1/b'], options: OPTIONS },
        '/w/1',
        'agentType',
      ),
      models.workshopRules.workshopDecision(
        { toolKind: 'execute', paths: ['/w/1/a'], options: OPTIONS },
        '/w/1',
        'agentType',
      ),
    ];

    // Assert
    expect(
      answers.map((answer) => (answer.outcome === 'selected' ? answer.optionId : 'cancelled')),
    ).toEqual(['yes', 'yes', 'no', 'no', 'no', 'no']);
  });

  it('refuses a write part of which was not read', () => {
    // Arrange
    const request = {
      toolKind: 'edit' as const,
      paths: ['/w/1/AGENT.md'],
      partlyUnread: true as const,
      options: OPTIONS,
    };

    // Act
    const answer = models.workshopRules.workshopDecision(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it.each([
    ['/w/1', '/w/1/AGENT.md'],
    ['C:\\w\\1', 'C:\\w\\1\\AGENT.md'],
    ['C:\\w\\1', 'C:\\w\\1/AGENT.md'],
  ])('lets the agent of the workshop in %s write %s', (folder, path) => {
    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'edit', paths: [path], options: OPTIONS },
      folder,
      'agentType',
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'yes' });
  });

  it.each([
    '/w/1',
    '/w/1/SKILL.md',
    '/w/1/agent.md',
    '/w/1/notas/AGENT.md',
    '/w/1//AGENT.md',
    '/w/1/AGENT.md/',
    '/w/1/.git/config',
    '/w/1/.claude/settings.json',
    '/w/1/.mcp.json',
  ])('refuses a write of %s', (path) => {
    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'edit', paths: ['/w/1/AGENT.md', path], options: OPTIONS },
      '/w/1',
      'agentType',
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it.each([
    ['its draft onto itself', ['/w/1/AGENT.md'], ['/w/1/AGENT.md']],
    ['another file onto its draft', ['/w/1/b.md'], ['/w/1/AGENT.md']],
    ['its draft, with no destination read', ['AGENT.md'], undefined],
  ])('refuses a move of %s', (_case, paths, destinations) => {
    // Arrange
    const request = {
      toolKind: 'move' as const,
      paths,
      ...(destinations ? { destinations } : {}),
      options: OPTIONS,
    };

    // Act
    const answer = models.workshopRules.workshopDecision(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it('refuses an edit that sends content to another file than its draft', () => {
    // Arrange
    const request = {
      toolKind: 'edit' as const,
      paths: ['/w/1/AGENT.md'],
      destinations: ['/w/1/b.md'],
      options: OPTIONS,
    };

    // Act
    const answer = models.workshopRules.workshopDecision(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it.each([
    ['agentType', 'AGENT.md'],
    ['agentType', './AGENT.md'],
    ['skill', 'SKILL.md'],
    ['harness', './HARNESS.md'],
  ] as const)('lets the %s workshop’s agent write its draft by the name %s', (kind, path) => {
    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'edit', paths: [path], options: OPTIONS },
      '/w/1',
      kind,
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'yes' });
  });

  it.each([
    'SKILL.md',
    'agent.md',
    '.\\AGENT.md',
    './/AGENT.md',
    '././AGENT.md',
    'notas/AGENT.md',
    'AGENT.md ',
    'notas/revisão.md',
    '.env.example',
    '.npmrc',
    '.git',
    'config',
    'HEAD',
    '.mcp.json',
    '..',
    '.',
    '../AGENT.md',
  ])('refuses the relative name %s', (path) => {
    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'edit', paths: [path], options: OPTIONS },
      '/w/1',
      'agentType',
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it.each([
    ['its size alone', ['/w/1/AGENT.md'], true, true],
    ['its size, with no file read', undefined, true, true],
    ['a file that is not its draft', ['/w/1/b.md'], true, false],
    ['nothing unread', ['/w/1/AGENT.md'], undefined, false],
  ])('knows a write refused for %s', (_case, paths, partlyUnread, expected) => {
    // Arrange
    const request = {
      toolKind: 'edit' as const,
      ...(paths ? { paths } : {}),
      ...(partlyUnread ? { partlyUnread } : {}),
      options: OPTIONS,
    };

    // Act
    const answer = models.workshopRules.unreadOnly(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toBe(expected);
  });

  it('knows a move is refused for what it is, whatever was not read', () => {
    // Arrange
    const request = { toolKind: 'move' as const, partlyUnread: true as const, options: OPTIONS };

    // Act
    const answer = models.workshopRules.unreadOnly(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toBe(false);
  });

  it('refuses a write that reports no location, whatever its change or input names', () => {
    // Arrange
    const request = {
      toolKind: 'edit' as const,
      paths: ['/w/1/AGENT.md'],
      unlocated: true as const,
      options: OPTIONS,
    };

    // Act
    const answer = models.workshopRules.workshopDecision(request, '/w/1', 'agentType');

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it.each([
    ['AGENT.md', 'yes'],
    ['./AGENT.md', 'yes'],
    ['.\\notes\\a.md', 'no'],
    ['../AGENT.md', 'no'],
    ['a/../../AGENT.md', 'no'],
    ['~/AGENT.md', 'no'],
    ['\\\\host\\share', 'no'],
    ['C:AGENT.md', 'no'],
    ['file:///etc/passwd', 'no'],
    ['$HOME/AGENT.md', 'no'],
    ['%USERPROFILE%\\AGENT.md', 'no'],
    [' /etc/passwd', 'no'],
    ['a\n/etc/passwd', 'no'],
  ])('reads the path %s from the workshop’s own folder', (path, expected) => {
    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'edit', paths: ['/w/1/AGENT.md', path], options: OPTIONS },
      '/w/1',
      'agentType',
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: expected });
  });

  it('refuses a request with two ways to allow it once, as nobody is there to choose', () => {
    // Arrange
    const options = [
      ...OPTIONS,
      { id: 'all', name: 'Allow everything', kind: 'allow_once' as const },
    ];

    // Act
    const answer = models.workshopRules.workshopDecision(
      { toolKind: 'read', options },
      '/w/1',
      'agentType',
    );

    // Assert
    expect(answer).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it('reads a RULE.md', () => {
    // Act
    const [instruction] = models.workshopRules.parseRuleDraft(
      '---\r\nkind: instruction\r\ntitle: Tests first\r\n---\r\n\r\nWrite the test.',
    );
    const [limit] = models.workshopRules.parseRuleDraft(
      '---\nkind: limit\nlimit-on: command\n---\nrm -rf*',
    );

    // Assert
    expect({ instruction, limit }).toEqual({
      instruction: { kind: 'instruction', title: 'Tests first', text: 'Write the test.' },
      limit: { kind: 'limit', title: '', text: 'rm -rf*', limitOn: 'command' },
    });
  });

  it.each([
    ['no frontmatter', 'Write the test.', 'frontmatter'],
    ['a kind it does not know', '---\nkind: law\n---\nx', 'kind is one of'],
    ['no kind', '---\ntitle: Law\n---\nx', 'kind is one of'],
    [
      'a rule in your own words, which it does not draft',
      '---\nkind: sentence\n---\nx',
      'kind is one of limit, check, instruction, allow.',
    ],
    ['a limit without what it limits', '---\nkind: allow\n---\nx', 'limit-on'],
    ['a limit on something else', '---\nkind: limit\nlimit-on: network\n---\nx', 'limit-on'],
  ])('refuses a RULE.md with %s', (_case, text, reason) => {
    // Act
    const [, failure] = models.workshopRules.parseRuleDraft(text);

    // Assert
    expect(failure).toBeInstanceOf(InvalidRuleFailure);
    expect(failure?.message).toContain(reason);
  });
});
