/** ACP has no model tiers, so each harness maps these to models of its own, the way it maps run modes. */
export const MODEL_TIERS = ['pro', 'standard', 'lite'] as const;

export type ModelTier = (typeof MODEL_TIERS)[number];

export type TierMap = Readonly<Partial<Record<ModelTier, string>>>;

const TIER_PREFIX = 'tier:';

/** How a tier is written where a model is chosen: a person's or an agent type's model is a tier or a model's id. */
export function tierChoice(tier: ModelTier): string {
  return `${TIER_PREFIX}${tier}`;
}

/** The tier a model choice names, or nothing when it names a model. */
export function tierOf(choice: string): ModelTier | undefined {
  return MODEL_TIERS.find((tier) => choice === tierChoice(tier));
}
