import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Injectable } from '@nestjs/common';
import type { UsageCompaction, UsageEntry, UsageRun, UsageSubject, UsageTurn } from './UsageEntry';

const NO_TOKENS: TurnTokens = { input: 0, output: 0, cachedRead: 0, cachedWrite: 0, total: 0 };

/** Adds turns and compactions to the day's usage entries. */
@Injectable()
export class UsageEntries {
  private pad(value: number) {
    return String(value).padStart(2, '0');
  }

  /** The local day of a moment, as YYYY-MM-DD. */
  localDay(at: string): string {
    const date = new Date(at);
    return `${date.getFullYear()}-${this.pad(date.getMonth() + 1)}-${this.pad(date.getDate())}`;
  }

  /** One row per subject, day, harness and model: rows with no run keep the key they had before it was recorded. */
  entryKey(
    day: string,
    subject: Pick<UsageSubject, 'kind' | 'id'>,
    run?: Pick<UsageRun, 'harnessId' | 'modelId'>,
  ) {
    const base = `${day}|${subject.kind}|${subject.id}`;
    return run ? `${base}|${run.harnessId}|${run.modelId ?? ''}` : base;
  }

  /** The day's entry with one more compaction; a day with no turn yet starts at no tokens. */
  addCompaction(
    entry: UsageEntry | undefined,
    compaction: UsageCompaction & { readonly run?: UsageRun },
  ): UsageEntry {
    const { record } = compaction;
    const base =
      entry ??
      this.addTurn(undefined, { ...compaction, tokens: NO_TOKENS, warm: false, counts: false });
    return {
      ...base,
      compactions: (base.compactions ?? 0) + 1,
      freed:
        (base.freed ?? 0) +
        (record.after === undefined ? 0 : Math.max(0, record.before - record.after)),
    };
  }

  /** The day's entry with one more turn: the subject's latest title, person and type win. */
  addTurn(
    entry: UsageEntry | undefined,
    turn: UsageTurn & { readonly counts?: false },
  ): UsageEntry {
    const { tokens } = turn;
    return {
      ...entry,
      day: this.localDay(turn.at),
      floorId: turn.floorId,
      subject: turn.subject,
      ...(turn.run
        ? {
            harnessId: turn.run.harnessId,
            ...(turn.run.modelId ? { modelId: turn.run.modelId } : {}),
            ...(turn.run.modelName ? { modelName: turn.run.modelName } : {}),
          }
        : {}),
      turns: (entry?.turns ?? 0) + (turn.counts === false || turn.aside ? 0 : 1),
      input: (entry?.input ?? 0) + tokens.input,
      output: (entry?.output ?? 0) + tokens.output,
      cachedRead: (entry?.cachedRead ?? 0) + tokens.cachedRead,
      cachedWrite: (entry?.cachedWrite ?? 0) + tokens.cachedWrite,
      total: (entry?.total ?? 0) + tokens.total,
      resent: (entry?.resent ?? 0) + (turn.warm ? tokens.input + tokens.cachedWrite : 0),
    };
  }
}
