import type { EntrySource, NotebookKind } from '@cubo/contract/kernel/Notebook';

/** Something a floor learned, kept once you said yes; a proposal until then. */
export type NotebookEntry = {
  readonly id: string;
  readonly floorId: string;
  readonly kind: NotebookKind;
  readonly text: string;
  /** Files in the floor's folder it is about; the entry is broken once one is gone. */
  readonly paths: readonly string[];
  readonly source: EntrySource;
  /** False while it is a proposal waiting for you. */
  readonly kept: boolean;
  /** How many tasks started with it. */
  readonly uses: number;
  readonly lastUsedAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** What an entry says, as someone writes it. */
export type EntryInput = {
  readonly kind: NotebookKind;
  readonly text: string;
  readonly paths?: readonly string[];
};
