/** Opens a file in the program this computer uses for it. */
export abstract class FileOpener {
  abstract open(root: string, path: string): void;
}
