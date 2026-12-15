import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { SelectOption } from '#shared/kernel/AgentActivity';
import { type TierMap, tierOf } from '#shared/kernel/Models';

import { EffortUnavailableFailure } from './failures/EffortUnavailableFailure';
import { ModelUnavailableFailure } from './failures/ModelUnavailableFailure';

/**
 * The model a session uses for a choice: a tier through the harness's map, or the model named. Nothing when there is no
 * choice or the tier has no model mapped: the harness's own default then.
 */
export function modelFor(choice: string | undefined, tierMap: TierMap | undefined): string | undefined {
  if (!choice) return undefined;
  const tier = tierOf(choice);
  return tier ? tierMap?.[tier] : choice;
}

/** A model the session does not offer is refused, naming what it offers. A session that lists no models takes any. */
export function checkModel(modelId: string, offered: readonly SelectOption[]): Result<void, ModelUnavailableFailure> {
  if (offered.length === 0 || offered.some((model) => model.id === modelId)) return Ok(undefined);
  return Fail(
    new ModelUnavailableFailure(
      modelId,
      offered.map((model) => model.name),
    ),
  );
}

/** An effort the model does not offer is refused, naming what it offers. */
export function checkEffort(
  effortId: string,
  offered: readonly SelectOption[],
): Result<void, EffortUnavailableFailure> {
  if (offered.some((effort) => effort.id === effortId)) return Ok(undefined);
  return Fail(
    new EffortUnavailableFailure(
      effortId,
      offered.map((effort) => effort.name),
    ),
  );
}
