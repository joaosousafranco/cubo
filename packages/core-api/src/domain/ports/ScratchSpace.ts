/** Throwaway folders for the office's own questions, so an agent answering one never sees a project. */
export abstract class ScratchSpace {
  abstract create(kind: string): Promise<string>;
  abstract remove(path: string): Promise<void>;
}
