import type { HarnessView } from '#shared/contract/OfficeSnapshot';
import { tierOf } from '#shared/kernel/Models';

/** A named model the harness's catalog no longer lists. A tier, no choice, or a harness with no catalog is never missing. */
export function isModelMissing(choice: string | undefined, harness: HarnessView | undefined): boolean {
  const models = harness?.probe?.models ?? [];
  if (!choice || tierOf(choice) || models.length === 0) return false;
  return !models.some((model) => model.id === choice);
}

/** How an effort reads: its name from the harness's levels, or its id. */
export function effortName(effort: string, harness: HarnessView | undefined): string {
  return harness?.probe?.efforts?.find((level) => level.id === effort)?.name ?? effort;
}

/** How a model choice reads: a tier with the model it runs on, or the model's name from the catalog, or its id. */
export function modelName(
  choice: string,
  harness: HarnessView | undefined,
  tierName: (tier: NonNullable<ReturnType<typeof tierOf>>) => string,
): string {
  const tier = tierOf(choice);
  if (tier) {
    const mapped = harness?.tierMap?.[tier];
    return mapped ? `${tierName(tier)} · ${mapped}` : tierName(tier);
  }
  return harness?.probe?.models.find((model) => model.id === choice)?.name ?? choice;
}
