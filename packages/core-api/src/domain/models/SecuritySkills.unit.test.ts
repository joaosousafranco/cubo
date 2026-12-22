import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { BUILT_IN_SKILLS } from './BuiltInSkills';
import { SECURITY_SKILLS } from './SecuritySkills';

const models = new TestModels();
const PRODUCTS =
  /\b(claude|anthropic|openai|gpt|gemini|codex|github|gitlab|snyk|semgrep|dependabot|npm audit)\b/i;
const withSecurityReview = () => [
  ...SECURITY_SKILLS,
  ...BUILT_IN_SKILLS.filter((skill) => skill.id === 'security-review'),
];

describe('SECURITY_SKILLS', () => {
  it('ships the eight security skills, each given to the types that use it', () => {
    // Act
    const given = SECURITY_SKILLS.map((skill) => [skill.id, skill.types]);

    // Assert
    expect(given).toEqual([
      ['threat-model', ['tech-lead', 'security-architect']],
      ['security-requirements', ['business-analyst', 'product-owner', 'security-architect']],
      [
        'secure-backend',
        ['software-engineer', 'code-reviewer', 'automation-qa', 'backend-security-engineer'],
      ],
      ['secure-frontend', ['software-engineer', 'code-reviewer', 'frontend-security-engineer']],
      [
        'supply-chain-check',
        ['software-engineer', 'code-reviewer', 'supply-chain-security-engineer'],
      ],
      ['secrets-hygiene', ['software-engineer', 'code-reviewer', 'supply-chain-security-engineer']],
      ['spot-social-engineering', ['customer-success', 'product-owner', 'unit-director']],
      [
        'agent-safety-review',
        ['tech-lead', 'code-reviewer', 'security-architect', 'backend-security-engineer'],
      ],
    ]);
  });

  it('are each a valid skill named for its id, given only to built-in types', () => {
    // Arrange
    const types = new Set(BUILT_IN_AGENT_TYPES.map((type) => type.id));

    // Act
    const read = withSecurityReview().map((skill) => {
      const [manifest, failure] = models.skillFiles.parseSkill(skill.text);
      return {
        named: manifest?.id === skill.id,
        failure,
        typesKnown: skill.types.every((type) => types.has(type)),
      };
    });

    // Assert
    expect(read).toEqual(
      withSecurityReview().map(() => ({ named: true, failure: undefined, typesKnown: true })),
    );
  });

  it('are each 40 to 90 lines long and name no product', () => {
    // Act
    const checked = withSecurityReview().map((skill) => {
      const lines = skill.text.split('\n').length;
      return {
        id: skill.id,
        sized: lines >= 40 && lines <= 90,
        product: PRODUCTS.test(skill.text),
      };
    });

    // Assert
    expect(checked).toEqual(
      withSecurityReview().map((skill) => ({ id: skill.id, sized: true, product: false })),
    );
  });

  it('each has the trade-offs section: the user decides, accepting the risk is an option, decisions are recorded', () => {
    // Act
    const found = withSecurityReview().map((skill) => ({
      id: skill.id,
      section: skill.text.includes('## Trade-offs: the user decides'),
      risk: skill.text.includes('accepting the risk'),
      record: skill.text.includes('`record-a-decision`'),
    }));

    // Assert
    expect(found).toEqual(
      withSecurityReview().map((skill) => ({
        id: skill.id,
        section: true,
        risk: true,
        record: true,
      })),
    );
  });

  it('name the standards they follow and keep reports private', () => {
    // Act
    const text = (id: string) => withSecurityReview().find((skill) => skill.id === id)?.text ?? '';
    const found = {
      threat: ['STRIDE', 'Given', 'CVSS'].map((word) => text('threat-model').includes(word)),
      requirements: ['ASVS', 'Level 2'].map((word) => text('security-requirements').includes(word)),
      backend: ['OWASP API Security Top 10', 'SSRF', 'Host'].map((word) =>
        text('secure-backend').includes(word),
      ),
      agents: ['Rule of Two', 'OWASP Top 10 for LLM'].map((word) =>
        text('agent-safety-review').includes(word),
      ),
      private: withSecurityReview().every((skill) => skill.text.includes('private while')),
      noPersona: withSecurityReview().every((skill) => !/act as an? /i.test(skill.text)),
    };

    // Assert
    expect(found).toEqual({
      threat: [true, true, true],
      requirements: [true, true],
      backend: [true, true, true],
      agents: [true, true],
      private: true,
      noPersona: true,
    });
  });

  it('forbids force-pushing as a fix for a leaked secret and revokes first', () => {
    // Act
    const text = SECURITY_SKILLS.find((skill) => skill.id === 'secrets-hygiene')?.text ?? '';

    // Assert
    expect({
      revokeFirst: text.includes('**Revoke and rotate first.**'),
      noRewrite: text.includes('Rewriting history is not the fix'),
    }).toEqual({ revokeFirst: true, noRewrite: true });
  });

  it('updates the security review: needs validation, hardening notes, CVSS and pointers to the area skills', () => {
    // Arrange
    const review = BUILT_IN_SKILLS.find((skill) => skill.id === 'security-review');

    // Act
    const text = review?.text ?? '';

    // Assert
    expect({
      earlier: review?.earlier,
      types: review?.types,
      points: [
        'secure-backend',
        'secure-frontend',
        'supply-chain-check',
        'secrets-hygiene',
        'agent-safety-review',
      ].map((id) => text.includes(`\`${id}\``)),
      principles: [
        'needs validation',
        'hardening note',
        'CVSS',
        'likelihood × impact',
        'Criticise, then improve',
      ].map((word) => text.includes(word)),
    }).toEqual({
      earlier: ['48270539'],
      types: [
        'code-reviewer',
        'tech-lead',
        'software-engineer',
        'backend-security-engineer',
        'frontend-security-engineer',
        'supply-chain-security-engineer',
      ],
      points: [true, true, true, true, true],
      principles: [true, true, true, true, true],
    });
  });
});
