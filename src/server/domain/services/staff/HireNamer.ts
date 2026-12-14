import { nextHireName, turnAfter } from '../../models/staff/HireNames';
import type { NameTurnStore } from '../../ports/NameTurnStore';

/**
 * Names new hires in turn through the list of people, office-wide: each hire takes the next name after the last one given
 * that nobody on the floor has. The turn moves on only once a hire is saved.
 */
export class HireNamer {
  constructor(private readonly turns: NameTurnStore) {}

  /** The name the next hire gets; the turn that cannot be read starts the list from the top. */
  async pick(taken: readonly string[]): Promise<string> {
    const [turn] = await this.turns.load();
    return nextHireName(turn ?? 0, taken);
  }

  /**
   * A hire named `name` was saved: the turn moves past their name. A name not on the list leaves it; a turn that cannot be
   * saved is repeated by the next hire, whose name is still one nobody on the floor has.
   */
  async taken(name: string): Promise<void> {
    const turn = turnAfter(name);
    if (turn !== undefined) await this.turns.save(turn);
  }
}
