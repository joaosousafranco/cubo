/** Throwaway folders for the office's own questions, so an agent answering one never sees a project. */
export abstract class ScratchSpace {
  abstract create(kind: string): Promise<string>;
  abstract remove(path: string): Promise<void>;
  /** Removes what an office that was killed left behind; never what a running one uses, and it never fails. */
  abstract clear(): Promise<void>;
}
