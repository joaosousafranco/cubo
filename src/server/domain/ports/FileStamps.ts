/** Reads how files stand, so the office can tell when some changed without asking a model. */
export type FileStamps = {
  /**
   * One line per file under the paths (files or folders, written from `root`): "path<TAB>stamp", sorted, the stamp
   * changing whenever the file does. A path that is not there gives no lines.
   */
  stamps(root: string, paths: readonly string[]): Promise<string>;
};
