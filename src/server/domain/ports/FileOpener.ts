/** Opens a file in the program this computer uses for it. */
export type FileOpener = {
  open(root: string, path: string): void;
};
