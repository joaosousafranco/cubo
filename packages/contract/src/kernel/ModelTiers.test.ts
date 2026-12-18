import { ModelTiers } from './ModelTiers';

describe('ModelTiers', () => {
  const modelTiers = new ModelTiers();
  describe('tierChoice and tierOf', () => {
    it('writes a tier as a choice and reads it back', () => {
      // Act
      const read = {
        pro: modelTiers.tierOf(modelTiers.tierChoice('pro')),
        lite: modelTiers.tierOf(modelTiers.tierChoice('lite')),
        model: modelTiers.tierOf('opus'),
      };

      // Assert
      expect(read).toEqual({ pro: 'pro', lite: 'lite', model: undefined });
    });
  });
});
