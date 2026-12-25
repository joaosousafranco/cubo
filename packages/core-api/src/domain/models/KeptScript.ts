import type { ScriptScope, ScriptSource } from '@cubo/contract/kernel/KeptScripts';

/** Where a kept script's file is: in its floor's folder, or in the folder of every floor. */
export type ScriptPlace =
  { readonly scope: 'floor'; readonly floorId: string } | { readonly scope: 'global' };

/** A script kept for later tasks on a floor, or a proposal of one that waits for the user. */
export type KeptScript = {
  readonly id: string;
  /** The floor it came from. */
  readonly floorId: string;
  readonly scope: ScriptScope;
  readonly name: string;
  /** Its file's name: `<name>.<extension>`. */
  readonly file: string;
  readonly description: string;
  /** How to run it, with `{path}` where its full path goes. */
  readonly usage: string;
  /** What it saves, in the words of the person who proposed it: the office does not work it out. */
  readonly saves?: string;
  /** The tools it uses, by name, as its proposer declared them. */
  readonly uses?: readonly string[];
  readonly source: ScriptSource;
  readonly kept: boolean;
  /** The kept script a proposal is a new version of. */
  readonly replaces?: string;
  /** A proposal's text, as the agent's file was when it proposed it; a kept script's text is its file. */
  readonly text?: string;
  /** Where a proposal's file was staged in the task's folder, to tidy once it is kept or dropped. */
  readonly stagedPath?: string;
  /** The task that proposed it, while it is a proposal. */
  readonly taskId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};
