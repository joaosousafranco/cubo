import {
  ENTRY_TEXT_MAX,
  MAX_ENTRY_PATHS,
  type NotebookKind,
  UNUSED_DAYS,
} from '@cubo/contract/kernel/Notebook';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidNotebookEntryFailure } from './InvalidNotebookEntryFailure';
import type { EntryInput, NotebookEntry } from './NotebookEntry';

const DAY_MS = 24 * 60 * 60 * 1000;

const KIND_WORDS: Readonly<Record<NotebookKind, string>> = {
  convention: 'Convention',
  gotcha: 'Gotcha',
  decision: 'Decision',
  link: 'Link',
};

/** Reads a floor's notebook entries and writes the block a task's first prompt starts with. */
@Injectable()
export class NotebookEntries {
  /** The entry as the notebook keeps it, its words and paths trimmed; why not, when it cannot. */
  readEntry(input: EntryInput): Result<Required<EntryInput>, InvalidNotebookEntryFailure> {
    const text = input.text.trim().replace(/\s*\n\s*/g, ' ');
    if (!text) return Fail(new InvalidNotebookEntryFailure('Say what the floor learned.'));
    if (text.length > ENTRY_TEXT_MAX) {
      return Fail(
        new InvalidNotebookEntryFailure(`Keep an entry under ${ENTRY_TEXT_MAX} characters.`),
      );
    }
    const paths = [
      ...new Set(
        (input.paths ?? []).map((path) => path.trim().replace(/\\/g, '/')).filter(Boolean),
      ),
    ];
    if (paths.length > MAX_ENTRY_PATHS) {
      return Fail(new InvalidNotebookEntryFailure(`Name at most ${MAX_ENTRY_PATHS} files.`));
    }
    if (
      paths.some(
        (path) => path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..'),
      )
    ) {
      return Fail(
        new InvalidNotebookEntryFailure(
          "Name each file inside the floor's folder, as it is written from there.",
        ),
      );
    }
    return Ok({ kind: input.kind, text, paths });
  }

  /**
   * The block a new task starts with: the floor's kept entries, oldest first, so it reads the same from one task to the next
   * and the prompt cache stays warm. Empty without entries.
   */
  notebookBlock(entries: readonly NotebookEntry[]): string {
    const kept = entries
      .filter((entry) => entry.kept)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    if (kept.length === 0) return '';
    const lines = kept.map(
      (entry) =>
        `- ${KIND_WORDS[entry.kind]}: ${entry.text}${entry.paths.length > 0 ? ` (${entry.paths.join(', ')})` : ''}`,
    );
    return `[Floor notebook: what this floor has learned]\n${lines.join('\n')}\n\n`;
  }

  /** A kept entry no task started with for {@link UNUSED_DAYS} days, counting from when it was kept or last used. */
  isUnused(entry: NotebookEntry, now: string): boolean {
    const since = Date.parse(entry.lastUsedAt ?? entry.createdAt);
    return entry.kept && Date.parse(now) - since >= UNUSED_DAYS * DAY_MS;
  }

  /** The instruction of the task that writes the floor's kept entries into its agent instructions file. */
  exportInstruction(entries: readonly NotebookEntry[]): string {
    return (
      "Add what this floor has learned to the project's agent instructions file: the one the project already uses for " +
      'agents (such as AGENTS.md at the root), or AGENTS.md at the root when there is none. Keep what the file says, ' +
      'add a section with these entries in the words of the file, leave out what it already says, and change nothing ' +
      `else.\n\n${this.notebookBlock(entries).trim()}`
    );
  }
}
