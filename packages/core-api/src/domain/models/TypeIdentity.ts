/** The longest title an agent type has. */
export const MAX_TYPE_TITLE = 40;

/** The longest description an agent type has, as the user may write it. */
export const MAX_TYPE_DESCRIPTION = 2000;

/** What the office reads from a model about a type the user described only by its instructions. */
export type TypeIdentity = { readonly title?: string; readonly description?: string };
