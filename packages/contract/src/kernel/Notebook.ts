/** What a floor's notebook keeps: how things are done here, what trips people up, what was decided, and where to look. */
export const NOTEBOOK_KINDS = ['convention', 'gotcha', 'decision', 'link'] as const;

export type NotebookKind = (typeof NOTEBOOK_KINDS)[number];

/** The most entries one task proposes. */
export const MAX_PROPOSALS = 3;

/** The most files an entry names. */
export const MAX_ENTRY_PATHS = 5;

export const ENTRY_TEXT_MAX = 600;

/** An entry no task started with for this long is flagged as unused. */
export const UNUSED_DAYS = 60;

/** Where an entry came from: you wrote it, a person proposed it when their task ended, or the floor's interview found it. */
export type EntrySource =
  | { readonly kind: 'you' }
  | {
      readonly kind: 'task';
      readonly taskId: string;
      readonly title: string;
      readonly name?: string;
    }
  | { readonly kind: 'interview' };
