/** Throwaway folders for the office's own questions, so an agent answering one never sees a project. */
export type ScratchSpace = {
  create(kind: string): Promise<string>;
  remove(path: string): Promise<void>;
};
