import { ModelUnavailableFailure } from './failures/ModelUnavailableFailure';
import { checkModel, modelFor } from './ModelChoice';

describe('ModelChoice', () => {
  describe('modelFor', () => {
    it('runs a tier on the model the harness maps it to, and a named model as named', () => {
      // Arrange
      const tierMap = { pro: 'opus', lite: 'haiku' };

      // Act
      const models = {
        pro: modelFor('tier:pro', tierMap),
        unmapped: modelFor('tier:standard', tierMap),
        noMap: modelFor('tier:pro', undefined),
        named: modelFor('sonnet', tierMap),
        none: modelFor(undefined, tierMap),
      };

      // Assert
      expect(models).toEqual({ pro: 'opus', unmapped: undefined, noMap: undefined, named: 'sonnet', none: undefined });
    });
  });

  describe('checkModel', () => {
    const offered = [
      { id: 'opus', name: 'Opus' },
      { id: 'sonnet', name: 'Sonnet' },
    ];

    it('takes a model the session offers, and any model when it lists none', () => {
      // Act
      const checks = [checkModel('sonnet', offered), checkModel('anything', [])];

      // Assert
      expect(checks.map(([, failure]) => failure)).toEqual([undefined, undefined]);
    });

    it('refuses a model the session does not offer, naming what it offers', () => {
      // Act
      const [, failure] = checkModel('gpt-old', offered);

      // Assert
      expect({ failure, message: failure?.message }).toEqual({
        failure: new ModelUnavailableFailure('gpt-old', ['Opus', 'Sonnet']),
        message: 'The model "gpt-old" is not available now. Choose another: Opus, Sonnet.',
      });
    });
  });
});
