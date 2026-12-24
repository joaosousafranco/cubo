import type { Notice } from '@cubo/contract/contract/Notices';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { type AccessRefusal, FolderAccessFailure } from '../src/domain/models/FolderAccessFailure';
import type { IdKind } from '../src/domain/models/IdKind';
import { SpeechUnavailableFailure } from '../src/domain/models/SpeechUnavailableFailure';
import type { StorageFailure } from '../src/domain/models/StorageFailure';
import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { FloorGit, Worktree } from '../src/domain/models/Worktree';
import type { NameTurnStore } from '../src/domain/ports/NameTurnStore';
import type { OfficeEvent, OfficeEvents } from '../src/domain/ports/OfficeEvents';
import type { SpeechModel } from '../src/domain/ports/Speech';
import type {
  Clock,
  FolderAccessLevel,
  FolderInspector,
  FolderRemover,
  IdGenerator,
  TextDigest,
} from '../src/domain/ports/System';
import type { Worktrees } from '../src/domain/ports/Worktrees';

export const TEST_NOW = '2026-12-11T10:00:00.000Z';

export class FixedClock implements Clock {
  constructor(private current = TEST_NOW) {}

  now(): string {
    return this.current;
  }

  set(now: string): void {
    this.current = now;
  }
}

/** A digest anyone can read in a test: the text under a prefix. */
export class ReadableDigest implements TextDigest {
  digest(text: string): string {
    return `digest:${text}`;
  }
}

/** Ids in sequence, one counter per kind: `task-1`, `task-2`, `hire-1`. */
export class SequentialIds implements IdGenerator {
  private readonly counters = new Map<IdKind, number>();

  newId(kind: IdKind): string {
    const next = (this.counters.get(kind) ?? 0) + 1;
    this.counters.set(kind, next);
    return `${kind}-${next}`;
  }
}

/** The name turn in memory: `next` is the turn saved last. */
export class MemoryNameTurns implements NameTurnStore {
  constructor(public next?: number) {}

  async load(): Promise<Result<number | undefined, StorageFailure>> {
    return Ok(this.next);
  }

  async save(turn: number): Promise<Result<void, StorageFailure>> {
    this.next = turn;
    return Ok(undefined);
  }
}

export class RecordingEvents implements OfficeEvents {
  readonly events: OfficeEvent[] = [];
  /** Notices sent out to the windows. */
  readonly notices: Notice[] = [];

  notice(notice: Notice): void {
    this.notices.push(notice);
  }

  publish(event: OfficeEvent): void {
    this.events.push(event);
  }

  ofType<T extends OfficeEvent['type']>(type: T): Extract<OfficeEvent, { type: T }>[] {
    return this.events.filter(
      (event): event is Extract<OfficeEvent, { type: T }> => event.type === type,
    );
  }
}

export class FakeFolders implements FolderInspector {
  readonly system = 'linux';
  /** Folders the person's account may open but not write in, and those it may not open. */
  readonly readOnly = new Set<string>();
  readonly unreadable = new Set<string>();

  constructor(
    private readonly folders: readonly string[] = [],
    private readonly repositories: Readonly<Record<string, FloorGit>> = {},
  ) {}

  async access(path: string): Promise<FolderAccessLevel> {
    if (this.unreadable.has(path)) return 'unreadable';
    if (!this.folders.includes(path)) return 'missing';
    return this.readOnly.has(path) ? 'readOnly' : 'full';
  }

  async repository(path: string): Promise<FloorGit | undefined> {
    return this.repositories[path];
  }
}

/** Folders deleted only in memory: `links` are reached through a link, and `failOn` makes a removal fail. */
export class FakeFolderRemover implements FolderRemover {
  readonly removed: string[] = [];
  readonly links = new Set<string>();
  failing: StorageFailure | undefined;

  async isLink(path: string): Promise<boolean> {
    return this.links.has(path);
  }

  async remove(path: string): Promise<Result<void, StorageFailure>> {
    if (this.failing) return Fail(this.failing);
    this.removed.push(path);
    return Ok(undefined);
  }
}

/** Worktrees that are only remembered: made in `<repo>.worktrees/<slug>`, refused once `failOn` names the step. */
export class FakeWorktrees implements Worktrees {
  readonly made: Worktree[] = [];
  readonly removed: Worktree[] = [];
  readonly tidied: string[] = [];
  /** Set while the account may not write where the worktrees go, beside the repository. */
  refused = false;
  private failing: { readonly step: 'create' | 'remove'; readonly message: string } | undefined;

  failOn(step: 'create' | 'remove', message: string): void {
    this.failing = { step, message };
  }

  async create(
    repository: string,
    name: { readonly slug: string; readonly branch: string },
    _baseBranch: string | undefined,
  ): Promise<Result<Worktree, WorkspaceFailure | FolderAccessFailure>> {
    if (this.failing?.step === 'create') return Fail(new WorkspaceFailure(this.failing.message));
    if (this.refused) {
      const parent = repository.slice(0, repository.lastIndexOf('/'));
      const refusal: AccessRefusal = { path: '', at: parent, operation: 'create', code: 'EACCES' };
      return Fail(
        new FolderAccessFailure(parent, [refusal], 'linux', { need: 'write', fix: 'sudo mkdir …' }),
      );
    }
    const worktree = {
      repository,
      path: `${repository}.worktrees/${name.slug}`,
      branch: name.branch,
    };
    this.made.push(worktree);
    return Ok(worktree);
  }

  async remove(worktree: Worktree): Promise<Result<void, WorkspaceFailure>> {
    if (this.failing?.step === 'remove') return Fail(new WorkspaceFailure(this.failing.message));
    this.removed.push(worktree);
    return Ok(undefined);
  }

  async tidy(repository: string): Promise<void> {
    this.tidied.push(repository);
  }
}

/** A speech model that hears what the test says it hears; it loads once and can be made to fail. */
export class FakeSpeechModel implements SpeechModel {
  loads = 0;
  heard = ' Hello office ';
  failing: string | undefined;
  /** Loads, but fails to hear. */
  deaf: string | undefined;
  readonly calls: { readonly samples: number; readonly language?: string }[] = [];

  async load(): Promise<Result<void, SpeechUnavailableFailure>> {
    this.loads += 1;
    return this.failing ? Fail(new SpeechUnavailableFailure(this.failing)) : Ok(undefined);
  }

  async transcribe(
    samples: Float32Array,
    language?: string,
  ): Promise<Result<string, SpeechUnavailableFailure>> {
    this.calls.push({ samples: samples.length, ...(language ? { language } : {}) });
    return this.deaf ? Fail(new SpeechUnavailableFailure(this.deaf)) : Ok(this.heard);
  }
}
