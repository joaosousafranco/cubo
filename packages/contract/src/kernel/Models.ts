/** ACP has no model tiers, so each harness maps these to models of its own, the way it maps run modes. */
export const MODEL_TIERS = ['pro', 'standard', 'lite'] as const;

export type ModelTier = (typeof MODEL_TIERS)[number];

export type TierMap = Readonly<Partial<Record<ModelTier, string>>>;
