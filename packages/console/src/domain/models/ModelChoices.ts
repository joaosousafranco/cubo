import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import type { ModelTiers } from '@cubo/contract/kernel/ModelTiers';

/** How a harness's models and efforts read, and whether a choice is still in its catalog. */
export class ModelChoices {
  constructor(private readonly modelTiers: ModelTiers) {}

  /** A named model the harness's catalog no longer lists. A tier, no choice, or a harness with no catalog is never missing. */
  isModelMissing(choice: string | undefined, harness: HarnessView | undefined): boolean {
    const models = harness?.probe?.models ?? [];
    if (!choice || this.modelTiers.tierOf(choice) || models.length === 0) return false;
    return !models.some((model) => model.id === choice);
  }

  /** How an effort reads: its name from the harness's levels, or its id. */
  effortName(effort: string, harness: HarnessView | undefined): string {
    return harness?.probe?.efforts?.find((level) => level.id === effort)?.name ?? effort;
  }

  /** How a model choice reads: a tier with the model it runs on, or the model's name from the catalog, or its id. */
  modelName(
    choice: string,
    harness: HarnessView | undefined,
    tierName: (tier: NonNullable<ReturnType<ModelTiers['tierOf']>>) => string,
  ): string {
    const tier = this.modelTiers.tierOf(choice);
    if (tier) {
      const mapped = harness?.tierMap?.[tier];
      return mapped ? `${tierName(tier)} · ${mapped}` : tierName(tier);
    }
    return harness?.probe?.models.find((model) => model.id === choice)?.name ?? choice;
  }
}
