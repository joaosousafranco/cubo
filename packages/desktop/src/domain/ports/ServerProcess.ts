/** What the office's server says while it runs, line by line, and how it ends. */
export type ServerListener = {
  readonly output: (line: string) => void;
  readonly error: (line: string) => void;
  readonly exited: (code: number | null) => void;
};

/** The office's server, run as a process of its own. */
export interface ServerProcess {
  start(listener: ServerListener): void;
  /** Asks the server to stop cleanly. */
  stop(): void;
  /** Ends the server at once. */
  kill(): void;
}
