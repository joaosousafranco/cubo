import { aHarness, NOW } from '../../test/fixtures';
import { isModelMissing, modelName } from './ModelChoices';

const catalog = aHarness({
  tierMap: { pro: 'opus' },
  probe: {
    agentName: 'claude',
    models: [{ id: 'sonnet', name: 'Sonnet' }],
    modes: [],
    authMethods: [],
    supportsResume: true,
    needsSignIn: false,
    probedAt: NOW,
  },
});

const tierName = (tier: string) => tier.toUpperCase();

describe('ModelChoices', () => {
  it('finds a named model missing only when the catalog lists models and not it', () => {
    // Act
    const missing = {
      gone: isModelMissing('gpt-old', catalog),
      listed: isModelMissing('sonnet', catalog),
      tier: isModelMissing('tier:lite', catalog),
      none: isModelMissing(undefined, catalog),
      noCatalog: isModelMissing('gpt-old', aHarness()),
      noHarness: isModelMissing('gpt-old', undefined),
    };

    // Assert
    expect(missing).toEqual({
      gone: true,
      listed: false,
      tier: false,
      none: false,
      noCatalog: false,
      noHarness: false,
    });
  });

  it('reads a tier with the model it runs on, and a model by its catalog name or id', () => {
    // Act
    const names = [
      modelName('tier:pro', catalog, tierName),
      modelName('tier:lite', catalog, tierName),
      modelName('tier:pro', undefined, tierName),
      modelName('sonnet', catalog, tierName),
      modelName('gpt-old', catalog, tierName),
      modelName('gpt-old', undefined, tierName),
    ];

    // Assert
    expect(names).toEqual(['PRO · opus', 'LITE', 'PRO', 'Sonnet', 'gpt-old', 'gpt-old']);
  });
});
