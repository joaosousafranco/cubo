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
