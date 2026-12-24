import {
  BUILT_IN_AGENT_TYPES,
  BUILT_IN_DEPARTMENTS,
  FLOOR_DIRECTOR_TYPE_ID,
} from './BuiltInAgentTypes';
import { MARKETING_SKILLS } from './MarketingSkills';

describe('BuiltInAgentTypes', () => {
  describe('happy path', () => {
    it('ships a hidden floor director type', () => {
      // Arrange
      const director = BUILT_IN_AGENT_TYPES.find((type) => type.id === FLOOR_DIRECTOR_TYPE_ID);

      // Act
      const shipped = {
        id: director?.id,
        title: director?.title,
        hidden: director?.hidden,
        builtIn: director?.builtIn,
        defaultRunMode: director?.defaultRunMode,
        routes: director?.instructions.includes('route'),
        neverBuilds: director?.instructions.includes('never build'),
      };

      // Assert
      expect(shipped).toEqual({
        id: 'floor-director',
        title: 'Floor director',
        hidden: true,
        builtIn: true,
        defaultRunMode: 'manual',
        routes: true,
        neverBuilds: true,
      });
    });

    it('tells the product owner and the tech lead that security trade-offs go to the user as options with costs', () => {
      // Arrange
      const ids = ['product-owner', 'tech-lead'];

      // Act
      const lines = ids.map((id) => {
        const instructions =
          BUILT_IN_AGENT_TYPES.find((type) => type.id === id)?.instructions ?? '';
        return (
          instructions.includes('security measure with a cost') &&
          instructions.includes('accepting the risk')
        );
      });

      // Assert
      expect(lines).toEqual([true, true]);
    });

    it('gives the eight security lines to the types they name', () => {
      // Arrange
      const marks: Record<string, string> = {
        'product-owner': '`security-review`',
        'business-analyst': '`security-requirements`',
        'tech-lead': '`threat-model`',
        'software-engineer': 'secure defaults',
        'code-reviewer': 'tell the person who asked at once',
        'automation-qa': 'negative tests',
        'customer-success': '`spot-social-engineering`',
        'unit-director': 'security risk',
      };

      // Act
      const found = Object.entries(marks).map(([id, mark]) =>
        BUILT_IN_AGENT_TYPES.find((type) => type.id === id)?.instructions.includes(mark),
      );

      // Assert
      expect(found).toEqual(Object.values(marks).map(() => true));
    });

    it('lists the security skills on the built-in types that use them', () => {
      // Arrange
      const wanted: Record<string, string[]> = {
        'tech-lead': ['threat-model', 'agent-safety-review'],
        'business-analyst': ['security-requirements'],
        'product-owner': ['security-requirements', 'spot-social-engineering'],
        'software-engineer': [
          'secure-backend',
          'secure-frontend',
          'supply-chain-check',
          'secrets-hygiene',
        ],
        'code-reviewer': [
          'secure-backend',
          'secure-frontend',
          'supply-chain-check',
          'secrets-hygiene',
          'agent-safety-review',
        ],
        'automation-qa': ['secure-backend'],
        'customer-success': ['spot-social-engineering'],
        'unit-director': ['spot-social-engineering'],
      };

      // Act
      const listed = Object.entries(wanted).map(([id, skills]) => {
        const has = BUILT_IN_AGENT_TYPES.find((type) => type.id === id)?.skills ?? [];
        return skills.filter((skill) => !has.includes(skill));
      });

      // Assert
      expect(listed).toEqual(Object.values(wanted).map(() => []));
    });

    it('ships the four security types in the Security department, with their skills and the safety lines', () => {
      // Arrange
      const wanted: Record<string, { title: string; mode: string; skills: string[] }> = {
        'security-architect': {
          title: 'Security Architect',
          mode: 'plan',
          skills: [
            'threat-model',
            'security-requirements',
            'agent-safety-review',
            'record-a-decision',
            'explore-options-before-building',
            'delegate-work',
            'draw-mockups-and-decks',
          ],
        },
        'backend-security-engineer': {
          title: 'Backend & API Security Engineer',
          mode: 'plan',
          skills: [
            'secure-backend',
            'security-review',
            'agent-safety-review',
            'test-first-change',
            'delegate-work',
          ],
        },
        'frontend-security-engineer': {
          title: 'Frontend & Client Security Engineer',
          mode: 'plan',
          skills: ['secure-frontend', 'security-review', 'test-first-change', 'delegate-work'],
        },
        'supply-chain-security-engineer': {
          title: 'Supply Chain & Platform Security Engineer',
          mode: 'manual',
          skills: [
            'supply-chain-check',
            'secrets-hygiene',
            'security-review',
            'test-first-change',
            'delegate-work',
          ],
        },
      };

      // Act
      const found = Object.entries(wanted).map(([id, want]) => {
        const type = BUILT_IN_AGENT_TYPES.find((candidate) => candidate.id === id);
        return {
          id,
          title: type?.title,
          mode: type?.defaultRunMode,
          department: BUILT_IN_DEPARTMENTS[id],
          skills: [...(type?.skills ?? [])].sort(),
          hire: type?.description.includes('Hire one when'),
          lines: [
            '## Before you report',
            'accepting the risk included',
            'private while a defect is unfixed',
            'does not own',
            'only in a sandbox',
          ].map((mark) => type?.instructions.includes(mark)),
          want,
        };
      });

      // Assert
      expect(found).toEqual(
        Object.entries(wanted).map(([id, want]) => ({
          id,
          title: want.title,
          mode: want.mode,
          department: 'Security',
          skills: [...want.skills].sort(),
          hire: true,
          lines: [true, true, true, true, true],
          want,
        })),
      );
    });

    it('routes security work from the product owner and the tech lead', () => {
      // Arrange
      const text = (id: string) =>
        BUILT_IN_AGENT_TYPES.find((type) => type.id === id)?.instructions ?? '';

      // Act
      const routed = [
        ['product-owner', 'backend-security-engineer'],
        ['product-owner', 'frontend-security-engineer'],
        ['product-owner', 'supply-chain-security-engineer'],
        ['product-owner', 'security-architect'],
        ['tech-lead', 'security-architect'],
      ].map(([id, target]) => text(id!).includes(target!));

      // Assert
      expect(routed).toEqual([true, true, true, true, true]);
    });

    it('ships the Product Marketer in the Marketing department, in plan mode, with the marketing skills', () => {
      // Act
      const type = BUILT_IN_AGENT_TYPES.find((candidate) => candidate.id === 'product-marketer');

      // Assert
      expect({
        title: type?.title,
        mode: type?.defaultRunMode,
        department: BUILT_IN_DEPARTMENTS['product-marketer'],
        hidden: type?.hidden,
        hire: type?.description.includes('Hire one when'),
        skills: [...(type?.skills ?? [])].sort(),
        lines: [
          '## Before you report',
          'until the user approves',
          'dark pattern',
          'security-architect',
        ].map((mark) => type?.instructions.includes(mark)),
      }).toEqual({
        title: 'Product Marketer',
        mode: 'plan',
        department: 'Marketing',
        hidden: undefined,
        hire: true,
        skills: [
          'audit-search-visibility',
          'delegate-work',
          'draw-mockups-and-decks',
          'plan-a-launch',
          'position-the-product',
          'profile-competitors',
          'research-customers',
          'review-conversion',
          'verify-before-claiming-done',
          'write-a-marketing-plan',
          'write-marketing-copy',
        ],
        lines: [true, true, true, true],
      });
    });

    it('gives the existing types only the marketing skills the plan names', () => {
      // Act
      const given = [
        'product-owner',
        'business-analyst',
        'customer-success',
        'software-engineer',
        'unit-director',
      ].map((id) => [
        id,
        (BUILT_IN_AGENT_TYPES.find((type) => type.id === id)?.skills ?? []).filter((skill) =>
          MARKETING_SKILLS.some((one) => one.id === skill),
        ),
      ]);

      // Assert
      expect(given).toEqual([
        ['product-owner', ['position-the-product', 'plan-a-launch']],
        ['business-analyst', ['research-customers', 'profile-competitors']],
        ['customer-success', ['write-marketing-copy']],
        ['software-engineer', ['audit-search-visibility']],
        ['unit-director', ['write-a-marketing-plan']],
      ]);
    });

    it('hides no other built-in', () => {
      // Arrange
      const others = BUILT_IN_AGENT_TYPES.filter((type) => type.id !== FLOOR_DIRECTOR_TYPE_ID);

      // Act
      const hidden = others.filter((type) => type.hidden);

      // Assert
      expect(hidden).toEqual([]);
    });
  });
});
