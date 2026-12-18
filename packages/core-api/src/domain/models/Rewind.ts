import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Injectable } from '@nestjs/common';

/** How much of each message a recap keeps, and of the whole conversation. */
const RECAP_MESSAGE_CHARS = 400;
const RECAP_CHARS = 12_000;

/** What rewinding a task takes back: its transcript up to a point and the files it touched. */
@Injectable()
export class Rewind {
  /** The conversation as it stood when the turn started by `entryId` ended: everything before the next message. */
  entriesUpTo(entries: readonly TranscriptEntry[], entryId: string): readonly TranscriptEntry[] {
    const start = entries.findIndex((entry) => entry.id === entryId);
    if (start < 0) return entries;
    const next = entries.findIndex((entry, index) => index > start && entry.kind === 'user');
    return next < 0 ? entries : entries.slice(0, next);
  }

  /** A file as written from the folder, whether the agent named it from there or in full. */
  fromFolder(root: string, path: string): string {
    const slashed = path.replaceAll('\\', '/');
    const base = root.replaceAll('\\', '/').replace(/\/+$/, '');
    return slashed.startsWith(`${base}/`) ? slashed.slice(base.length + 1) : slashed;
  }

  /** The files a conversation's tools changed or named after a moment, written from the folder. */
  filesTouched(
    entries: readonly TranscriptEntry[],
    since: string,
    root: string,
  ): ReadonlySet<string> {
    const files = new Set<string>();
    for (const entry of entries) {
      if (entry.kind !== 'tool' || entry.at <= since) continue;
      for (const path of [...entry.diffs.map((diff) => diff.path), ...entry.locations])
        files.add(this.fromFolder(root, path));
    }
    return files;
  }

  private clipped(text: string) {
    return text.length <= RECAP_MESSAGE_CHARS
      ? text
      : `${text.slice(0, RECAP_MESSAGE_CHARS - 1).trimEnd()}…`;
  }

  /**
   * What a new session starts from after a rewind: the conversation so far, the user's and the agent's messages, the newest
   * kept when it is long. The files are already as they were then.
   */
  recapOf(entries: readonly TranscriptEntry[]): string {
    const lines = entries.flatMap((entry) => {
      if (entry.kind === 'user') return [`The user: ${this.clipped(entry.text)}`];
      if (entry.kind === 'agent') return [`You: ${this.clipped(entry.text)}`];
      return [];
    });
    let kept = lines.join('\n');
    while (kept.length > RECAP_CHARS) kept = kept.slice(kept.indexOf('\n') + 1);
    return [
      '[The user rewound this task to an earlier turn: the files are as they were then, and what came after is gone.',
      'The conversation up to there]',
      kept,
      '',
      '',
    ].join('\n');
  }
}
