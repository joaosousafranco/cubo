import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { modelsProviders } from './models.providers';

describe('modelsProviders', () => {
  describe('happy path', () => {
    it('builds every model class from the model classes it receives, with nothing from outside', async () => {
      // Arrange
      const module = await Test.createTestingModule({ providers: modelsProviders }).compile();

      // Act
      const classes = modelsProviders.filter(
        (provider): provider is Type => typeof provider === 'function',
      );
      const built = classes.filter((type) => module.get(type) instanceof type);

      // Assert
      expect({ classes: classes.length, built: built.length }).toEqual({
        classes: modelsProviders.length,
        built: 109,
      });
    });
  });
});
