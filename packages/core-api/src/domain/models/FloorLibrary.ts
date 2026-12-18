import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import type { Floor } from './Floor';
import type { Skill } from './Skill';

/** What a floor's library needs to know of the floor. */
export type LibraryFloor = Pick<Floor, 'id' | 'hiddenTypes' | 'hiddenSkills'>;

/** Which agent types and skills of the library are on a floor. */
@Injectable()
export class FloorLibrary {
  /**
   * Whether a floor's library has the agent type: its own, a registry's on the floor, or an office-wide one it did not
   * remove.
   */
  typeOnFloor(type: Pick<AgentType, 'id' | 'floorId' | 'floors'>, floor: LibraryFloor): boolean {
    if (type.floors) return type.floors.includes(floor.id);
    return type.floorId === undefined
      ? !floor.hiddenTypes?.includes(type.id)
      : type.floorId === floor.id;
  }

  /** Whether a floor's library has the skill: one of its floors', or an office-wide one it did not remove. */
  skillOnFloor(skill: Pick<Skill, 'id' | 'floors'>, floor: LibraryFloor): boolean {
    return skill.floors === undefined
      ? !floor.hiddenSkills?.includes(skill.id)
      : skill.floors.includes(floor.id);
  }

  /** The ids with one more, each once. */
  withId(ids: readonly string[] | undefined, id: string): readonly string[] {
    return [...new Set([...(ids ?? []), id])];
  }
}
