export type FolderEntry = { readonly name: string; readonly path: string };

export type FolderListing = {
  readonly path: string;
  readonly parent?: string;
  readonly roots: readonly string[];
  readonly folders: readonly FolderEntry[];
};
