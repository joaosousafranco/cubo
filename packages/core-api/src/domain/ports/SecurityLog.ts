/** One request to a command that needs the paired console, and what became of it. */
export type ApprovalRecord = {
  readonly command: string;
  readonly verdict: 'allowed' | 'refused';
  /** `console-session` when a paired console made it; `token-only` when only the office's token came with it. */
  readonly by: 'console-session' | 'token-only';
};

/**
 * Where the office keeps the record of who asked for what needs the paired console, and of a protection it could not use.
 * It never holds a key or a token.
 */
export abstract class SecurityLog {
  abstract approval(record: ApprovalRecord): void;
  /** The computer's managed settings refuse a session without tools, so the office's own questions are asked with them. */
  abstract toollessRefused(): void;
}
