import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { MARKETING_SKILLS } from './MarketingSkills';

const models = new TestModels();
const PRODUCTS =
  /\b(claude|anthropic|openai|gpt|gemini|codex|github|gitlab|google|bing|semrush|ahrefs|moz|screaming frog|search console|analytics|mailchimp|hubspot|salesforce|meta ads|facebook|instagram|linkedin|twitter|tiktok|reddit|product hunt|hacker news|youtube|wordpress|shopify|stripe|zapier|figma|notion|slack)\b/i;

describe('MARKETING_SKILLS', () => {
  it('ships the eight marketing skills, each given to the types that use it', () => {
    // Act
    const given = MARKETING_SKILLS.map((skill) => [skill.id, skill.types]);

    // Assert
    expect(given).toEqual([
      ['position-the-product', ['product-marketer', 'product-owner']],
      ['research-customers', ['product-marketer', 'business-analyst']],
      ['profile-competitors', ['product-marketer', 'business-analyst']],
      ['write-marketing-copy', ['product-marketer', 'customer-success']],
      ['audit-search-visibility', ['product-marketer', 'software-engineer']],
      ['review-conversion', ['product-marketer']],
      ['plan-a-launch', ['product-marketer', 'product-owner']],
      ['write-a-marketing-plan', ['product-marketer', 'unit-director']],
    ]);
  });

  it('are each a valid skill named for its id, given only to built-in types', () => {
    // Arrange
    const types = new Set(BUILT_IN_AGENT_TYPES.map((type) => type.id));

    // Act
    const read = MARKETING_SKILLS.map((skill) => {
      const [manifest, failure] = models.skillFiles.parseSkill(skill.text);
      return {
        named: manifest?.id === skill.id,
        failure,
        typesKnown: skill.types.every((type) => types.has(type)),
      };
    });

    // Assert
    expect(read).toEqual(
      MARKETING_SKILLS.map(() => ({ named: true, failure: undefined, typesKnown: true })),
    );
  });

  it('are each 40 to 90 lines long, name no product and hold no dated or measured claim', () => {
    // Act
    const checked = MARKETING_SKILLS.map((skill) => ({
      id: skill.id,
      sized: skill.text.split('\n').length >= 40 && skill.text.split('\n').length <= 90,
      product: PRODUCTS.test(skill.text),
      year: /\b(19|20)\d{2}\b/.test(skill.text),
      percent: /\d+\s?%/.test(skill.text),
      paths: skill.text.includes('.agents/') || skill.text.includes('~/'),
    }));

    // Assert
    expect(checked).toEqual(
      MARKETING_SKILLS.map((skill) => ({
        id: skill.id,
        sized: true,
        product: false,
        year: false,
        percent: false,
        paths: false,
      })),
    );
  });

  it('each ends with the shared limits: approval, no invented claims, no dark patterns, personal data, no sign-ups', () => {
    // Act
    const found = MARKETING_SKILLS.map((skill) => {
      const limits = skill.text.slice(skill.text.lastIndexOf('## Limits'));
      return {
        id: skill.id,
        last: skill.text.lastIndexOf('## Limits') > 0 && !limits.slice(1).includes('\n## '),
        marks: [
          'without the user’s approval',
          'isn’t real and can’t be shown',
          'No dark patterns',
          'Personal data',
          'never sign up',
        ].map((mark) => limits.includes(mark)),
      };
    });

    // Assert
    expect(found).toEqual(
      MARKETING_SKILLS.map((skill) => ({
        id: skill.id,
        last: true,
        marks: [true, true, true, true, true],
      })),
    );
  });
});
