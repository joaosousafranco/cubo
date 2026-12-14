import { InvalidRuleFailure } from '../rule/failures/InvalidRuleFailure';
import { isInside, parseRuleDraft, workshopDecision, workshopPersona, workshopTitle } from './Workshop';

const OPTIONS = [
  { id: 'yes', name: 'Allow', kind: 'allow_once' },
  { id: 'no', name: 'Reject', kind: 'reject_once' },
] as const;

describe('Workshop', () => {
  it('tells the agent which file it writes, in which format, starting from the current one when it changes it', () => {
    // Act
    const fresh = workshopPersona('agentType');
    const change = workshopPersona('skill', '---\nname: lint\n---');
    const rule = workshopPersona('rule');

    // Assert
    expect([
      fresh.includes('an agent type') && fresh.includes('AGENT.md') && fresh.includes('Start AGENT.md'),
      change.includes('a skill') && change.includes('holds the current version'),
      rule.includes('a guard rail') && rule.includes('limit-on'),
    ]).toEqual([true, true, true]);
  });

  it('titles a workshop with the draft’s own name or title, else the one it had', () => {
    // Act
    const titles = [
      workshopTitle('agentType', '---\ntitle: Reviewer\n---\n', 'Fallback'),
      workshopTitle('skill', '---\nname: lint\n---\n', 'Fallback'),
      workshopTitle('rule', '---\nkind: limit\n---\n', 'Fallback'),
      workshopTitle('agentType', 'no frontmatter', 'Fallback'),
      workshopTitle('agentType', undefined, 'Fallback'),
    ];

    // Assert
    expect(titles).toEqual(['Reviewer', 'lint', 'Fallback', 'Fallback', 'Fallback']);
  });

  it('knows a path inside the folder, with either separator, and nothing above it', () => {
    // Act
    const answers = [
      isInside('/w/1/AGENT.md', '/w/1'),
      isInside('C:\\w\\1\\AGENT.md', 'C:\\w\\1'),
      isInside('/w/1', '/w/1'),
      isInside('/w/10/AGENT.md', '/w/1'),
      isInside('/w/1/../2/AGENT.md', '/w/1'),
      isInside('/w/1/./AGENT.md', '/w/1'),
    ];

    // Assert
    expect(answers).toEqual([true, true, true, false, false, false]);
  });

  it('lets the agent read and write in its folder, and refuses anything else', () => {
    // Act
    const answers = [
      workshopDecision({ toolKind: 'read', options: OPTIONS }, '/w/1'),
      workshopDecision({ toolKind: 'edit', paths: ['/w/1/AGENT.md'], options: OPTIONS }, '/w/1'),
      workshopDecision({ toolKind: 'edit', paths: ['/src/app.ts'], options: OPTIONS }, '/w/1'),
      workshopDecision({ toolKind: 'delete', options: OPTIONS }, '/w/1'),
      workshopDecision({ toolKind: 'move', paths: ['/w/1/a', '/w/1/b'], options: OPTIONS }, '/w/1'),
      workshopDecision({ toolKind: 'execute', paths: ['/w/1/a'], options: OPTIONS }, '/w/1'),
    ];

    // Assert
    expect(answers.map((answer) => (answer.outcome === 'selected' ? answer.optionId : 'cancelled'))).toEqual([
      'yes',
      'yes',
      'no',
      'no',
      'yes',
      'no',
    ]);
  });

  it('reads a RULE.md', () => {
    // Act
    const [instruction] = parseRuleDraft(
      '---\r\nkind: instruction\r\ntitle: Tests first\r\n---\r\n\r\nWrite the test.',
    );
    const [limit] = parseRuleDraft('---\nkind: limit\nlimit-on: command\n---\nrm -rf*');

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
    ['a limit without what it limits', '---\nkind: allow\n---\nx', 'limit-on'],
    ['a limit on something else', '---\nkind: limit\nlimit-on: network\n---\nx', 'limit-on'],
  ])('refuses a RULE.md with %s', (_case, text, reason) => {
    // Act
    const [, failure] = parseRuleDraft(text);

    // Assert
    expect(failure).toBeInstanceOf(InvalidRuleFailure);
    expect(failure?.message).toContain(reason);
  });
});
