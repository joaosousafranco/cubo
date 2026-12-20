import { Injectable } from '@nestjs/common';
import type { TaskCard } from './TaskCard';

/** Two tasks of different trees that touch the same files or the same spec requirements. */
export type Overlap = {
  /** The two trees' root ids, sorted and joined: what an overlap is remembered by. */
  readonly key: string;
  readonly a: TaskCard;
  readonly b: TaskCard;
  readonly files: readonly string[];
  readonly requirements: readonly string[];
};

/** Finds the tasks of the floor that work on the same files or requirements without being the same piece of work. */
@Injectable()
export class TaskOverlaps {
  /**
   * One overlap per pair of trees (a task and its sub-tasks are one tree) that share files or requirements: a pair is
   * one overlap, whatever they share.
   */
  between(cards: readonly TaskCard[]): readonly Overlap[] {
    const trees = new Map<string, TaskCard[]>();
    for (const card of cards)
      trees.set(card.rootTaskId, [...(trees.get(card.rootTaskId) ?? []), card]);
    const roots = [...trees.keys()].sort();
    const found: Overlap[] = [];
    for (const [index, rootA] of roots.entries()) {
      for (const rootB of roots.slice(index + 1)) {
        const treeA = trees.get(rootA)!;
        const treeB = trees.get(rootB)!;
        const files = this.shared(treeA, treeB, (card) => card.files);
        const requirements = this.shared(treeA, treeB, (card) => card.requirements);
        if (files.length > 0 || requirements.length > 0)
          found.push({
            key: `${rootA}|${rootB}`,
            a: this.head(treeA),
            b: this.head(treeB),
            files,
            requirements,
          });
      }
    }
    return found;
  }

  /** What both trees name, once each, sorted. */
  private shared(
    treeA: readonly TaskCard[],
    treeB: readonly TaskCard[],
    of: (card: TaskCard) => readonly string[],
  ): string[] {
    const inB = new Set(treeB.flatMap(of));
    return [...new Set(treeA.flatMap(of))].filter((each) => inB.has(each)).sort();
  }

  /** The tree's root card, or its lowest task id when the root is not among the cards. */
  private head(tree: readonly TaskCard[]): TaskCard {
    return (
      tree.find((card) => card.taskId === card.rootTaskId) ??
      [...tree].sort((x, y) => x.taskId.localeCompare(y.taskId))[0]!
    );
  }
}
