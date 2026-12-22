import { BUILT_IN_AGENT_TYPES, FLOOR_DIRECTOR_TYPE_ID } from './BuiltInAgentTypes';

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
