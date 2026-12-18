import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { aHarness, NOW } from '../../../test/fixtures';
import { ModelChoices } from './ModelChoices';

const modelChoices = new ModelChoices(new ModelTiers());

const catalog = aHarness({
  tierMap: { pro: 'opus' },
  probe: {
    agentName: 'claude',
    models: [{ id: 'sonnet', name: 'Sonnet' }],
    efforts: [{ id: 'high', name: 'High' }],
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
      gone: modelChoices.isModelMissing('gpt-old', catalog),
      listed: modelChoices.isModelMissing('sonnet', catalog),
      tier: modelChoices.isModelMissing('tier:lite', catalog),
      none: modelChoices.isModelMissing(undefined, catalog),
      noCatalog: modelChoices.isModelMissing('gpt-old', aHarness()),
      noHarness: modelChoices.isModelMissing('gpt-old', undefined),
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
      modelChoices.modelName('tier:pro', catalog, tierName),
      modelChoices.modelName('tier:lite', catalog, tierName),
      modelChoices.modelName('tier:pro', undefined, tierName),
      modelChoices.modelName('sonnet', catalog, tierName),
      modelChoices.modelName('gpt-old', catalog, tierName),
      modelChoices.modelName('gpt-old', undefined, tierName),
    ];

    // Assert
    expect(names).toEqual(['PRO · opus', 'LITE', 'PRO', 'Sonnet', 'gpt-old', 'gpt-old']);
  });

  it('names an effort from the harness levels, or by its id', () => {
    // Act
    const names = [
      modelChoices.effortName('high', catalog),
      modelChoices.effortName('max', catalog),
      modelChoices.effortName('high', aHarness()),
      modelChoices.effortName('high', undefined),
    ];

    // Assert
    expect(names).toEqual(['High', 'max', 'high', 'high']);
  });
});
