import { MODEL_TIERS, type ModelTier } from './Models';

const TIER_PREFIX = 'tier:';

/** How a model tier is written where a model is chosen, and read back. */
export class ModelTiers {
  /** How a tier is written where a model is chosen: a person's or an agent type's model is a tier or a model's id. */
  tierChoice(tier: ModelTier): string {
    return `${TIER_PREFIX}${tier}`;
  }

  /** The tier a model choice names, or nothing when it names a model. */
  tierOf(choice: string): ModelTier | undefined {
    return MODEL_TIERS.find((tier) => choice === this.tierChoice(tier));
  }
}
