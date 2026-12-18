import { Injectable } from '@nestjs/common';

/** What a file system error says: its code and its message. */
@Injectable()
export class FileSystemErrors {
  /** A file system error's code; empty when it has none. */
  codeOf(error: unknown): string {
    return error instanceof Error && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  }

  /** What an error says. */
  messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
