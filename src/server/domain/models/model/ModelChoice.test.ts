import { EffortUnavailableFailure } from './failures/EffortUnavailableFailure';
import { ModelUnavailableFailure } from './failures/ModelUnavailableFailure';
import { checkEffort, checkModel, modelFor } from './ModelChoice';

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

  describe('checkEffort', () => {
    const offered = [
      { id: 'low', name: 'Low' },
      { id: 'high', name: 'High' },
    ];

    it('takes an effort the model offers', () => {
      // Act
      const [, failure] = checkEffort('high', offered);

      // Assert
      expect(failure).toBeUndefined();
    });

    it('refuses an effort the model does not offer, naming what it offers', () => {
      // Act
      const [, failure] = checkEffort('max', offered);

      // Assert
      expect({ failure, message: failure?.message }).toEqual({
        failure: new EffortUnavailableFailure('max', ['Low', 'High']),
        message: 'The effort "max" is not available for this model. Choose another: Low, High.',
      });
    });
  });
});
