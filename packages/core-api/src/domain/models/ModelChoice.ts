import type { SelectOption } from '@cubo/contract/kernel/AgentActivity';
import type { TierMap } from '@cubo/contract/kernel/Models';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { EffortUnavailableFailure } from './EffortUnavailableFailure';
import { ModelUnavailableFailure } from './ModelUnavailableFailure';

/** The model and effort a turn runs on, and whether the harness offers them. */
@Injectable()
export class ModelChoice {
  constructor(private readonly modelTiers: ModelTiers) {}

  /**
   * The model a session uses for a choice: a tier through the harness's map, or the model named. Nothing when there is no
   * choice or the tier has no model mapped: the harness's own default then.
   */
  modelFor(choice: string | undefined, tierMap: TierMap | undefined): string | undefined {
    if (!choice) return undefined;
    const tier = this.modelTiers.tierOf(choice);
    return tier ? tierMap?.[tier] : choice;
  }

  /** A model the session does not offer is refused, naming what it offers. A session that lists no models takes any. */
  checkModel(
    modelId: string,
    offered: readonly SelectOption[],
  ): Result<void, ModelUnavailableFailure> {
    if (offered.length === 0 || offered.some((model) => model.id === modelId)) return Ok(undefined);
    return Fail(
      new ModelUnavailableFailure(
        modelId,
        offered.map((model) => model.name),
      ),
    );
  }

  /** An effort the model does not offer is refused, naming what it offers. */
  checkEffort(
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
}
