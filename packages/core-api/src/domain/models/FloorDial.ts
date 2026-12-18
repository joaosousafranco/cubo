// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  Autonomy,
  type AutonomyLevels,
  type AutonomyPreset,
  PRESET_LEVELS,
} from '@cubo/contract/kernel/Autonomy';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { Floor } from './Floor';
import { InvalidFloorFailure } from './InvalidFloorFailure';

/** A floor's dial as it is set: a preset brings its levels, custom brings its own. */
export type DialChanges = {
  readonly preset: AutonomyPreset | 'custom';
  readonly levels?: AutonomyLevels;
  readonly planFirst: boolean;
};

/** Sets a floor's autonomy dial, for the floor and for each agent type on it. */
@Injectable()
export class FloorDial {
  constructor(private readonly autonomy: Autonomy) {}

  setDial(floor: Floor, changes: DialChanges): Result<Floor, InvalidFloorFailure> {
    if (changes.preset !== 'custom') {
      return Ok({
        ...floor,
        autonomy: {
          preset: changes.preset,
          levels: PRESET_LEVELS[changes.preset],
          planFirst: changes.planFirst,
        },
      });
    }
    if (!changes.levels)
      return Fail(new InvalidFloorFailure('A custom dial sets a level for every kind of action.'));
    return Ok({
      ...floor,
      autonomy: {
        preset: this.autonomy.presetOf(changes.levels),
        levels: changes.levels,
        planFirst: changes.planFirst,
      },
    });
  }

  /**
   * Sets the preset every agent of a type works on, on this floor, ahead of the floor's dial; nothing puts the type back on
   * the floor's dial.
   */
  setTypeDial(floor: Floor, agentTypeId: string, preset: AutonomyPreset | null): Floor {
    const { [agentTypeId]: _former, ...others } = floor.typeDials ?? {};
    const typeDials = preset ? { ...others, [agentTypeId]: preset } : others;
    const { typeDials: _dials, ...rest } = floor;
    return Object.keys(typeDials).length > 0 ? { ...rest, typeDials } : rest;
  }
}
