import type {
  FloorView,
  OfficeSnapshot,
  PlaybookView,
  RuleView,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { z } from 'zod';

import type { Repeats } from './Repeats';

/** What the palette finds: a thing in the office, one of the palette's own commands, or a file on a floor. */
export type PaletteEntry<Command = unknown> =
  | {
      readonly kind: 'command';
      readonly key: string;
      readonly text: string;
      readonly command: Command;
    }
  | { readonly kind: 'task'; readonly key: string; readonly text: string; readonly task: TaskView }
  | {
      readonly kind: 'automation';
      readonly key: string;
      readonly text: string;
      readonly task: TaskView;
    }
  | {
      readonly kind: 'person';
      readonly key: string;
      readonly text: string;
      readonly person: StaffMemberView;
    }
  | {
      readonly kind: 'floor';
      readonly key: string;
      readonly text: string;
      readonly floor: FloorView;
    }
  | {
      readonly kind: 'playbook';
      readonly key: string;
      readonly text: string;
      readonly playbook: PlaybookView;
    }
  | { readonly kind: 'rule'; readonly key: string; readonly text: string; readonly rule: RuleView }
  | {
      readonly kind: 'file';
      readonly key: string;
      readonly text: string;
      readonly floorId: string;
      readonly path: string;
    };

export type PaletteKind = PaletteEntry['kind'];

/** What the palette remembers between visits: what you pinned, and what you opened last, the latest first. */
export type PaletteMemory = {
  readonly pinned: readonly string[];
  readonly recent: readonly string[];
};

export const NO_MEMORY: PaletteMemory = { pinned: [], recent: [] };

/** The most recent results the palette keeps. */
export const MAX_RECENT = 8;

/** The most results a search shows, files apart. */
export const MAX_RESULTS = 30;

const memorySchema = z.object({ pinned: z.array(z.string()), recent: z.array(z.string()) });

const WORD_START = /[\s\-_/.·:([]/;

const KIND_ORDER: readonly PaletteKind[] = [
  'command',
  'task',
  'automation',
  'person',
  'floor',
  'playbook',
  'rule',
  'file',
];

const OPEN = new Set(['queued', 'starting', 'working', 'waiting', 'idle', 'stopped', 'failed']);

/** What the command palette finds, remembers and ranks. */
export class Palette {
  constructor(private readonly repeats: Repeats) {}

  /** The memory as stored; anything unreadable is forgotten. */
  readMemory(stored: string | null): PaletteMemory {
    if (!stored) return NO_MEMORY;
    try {
      const parsed = memorySchema.safeParse(JSON.parse(stored));
      return parsed.success ? parsed.data : NO_MEMORY;
    } catch {
      return NO_MEMORY;
    }
  }

  /** A result just opened goes first among the recent ones. */
  remember(memory: PaletteMemory, key: string): PaletteMemory {
    return {
      ...memory,
      recent: [key, ...memory.recent.filter((each) => each !== key)].slice(0, MAX_RECENT),
    };
  }

  /** Pins a result, or unpins it. */
  togglePin(memory: PaletteMemory, key: string): PaletteMemory {
    const pinned = memory.pinned.includes(key)
      ? memory.pinned.filter((each) => each !== key)
      : [...memory.pinned, key];
    return { ...memory, pinned };
  }

  /** Text as a search compares it: lower case, without accents. */
  fold(text: string): string {
    return text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  }

  /** The words of a search, folded. */
  wordsOf(query: string): string[] {
    return this.fold(query).split(/\s+/).filter(Boolean);
  }

  /** Three words or more read as a sentence: something to ask for rather than to find. */
  isSentence(query: string): boolean {
    return this.wordsOf(query).length >= 3;
  }

  /**
   * A sentence offers itself as a new task before the results, unless a result begins with it: typing a command's or a
   * task's name finds that first.
   */
  newTaskFirst(query: string, results: readonly { readonly text: string }[]): boolean {
    const typed = this.wordsOf(query).join(' ');
    return (
      this.isSentence(query) &&
      !results.some((result) => this.wordsOf(result.text).join(' ').startsWith(typed))
    );
  }

  /**
   * How well a text matches every word of a search: a word at the start counts most, then one at the start of a word, then
   * one inside a word. No score when a word is missing.
   */
  scoreOf(text: string, words: readonly string[]): number | undefined {
    const folded = this.fold(text);
    let score = 0;
    for (const word of words) {
      const at = folded.indexOf(word);
      if (at < 0) return undefined;
      score += at === 0 ? 3 : WORD_START.test(folded.charAt(at - 1)) ? 2 : 1;
    }
    return score;
  }

  /** What is in the office to find: tasks (open ones first), the automations that loop, people, floors, playbooks and rules. */
  officeEntries(snapshot: OfficeSnapshot): PaletteEntry<never>[] {
    const automations = snapshot.floors.flatMap((floor) =>
      this.repeats.automationsOn(snapshot, floor.id),
    );
    const looping = new Set(automations.map((task) => task.id));
    const tasks = [...snapshot.tasks]
      .filter((task) => !looping.has(task.id))
      .sort(
        (a, b) =>
          Number(OPEN.has(b.status)) - Number(OPEN.has(a.status)) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );
    return [
      ...tasks.map(
        (task): PaletteEntry<never> => ({
          kind: 'task',
          key: `task:${task.id}`,
          text: task.title,
          task,
        }),
      ),
      ...automations.map(
        (task): PaletteEntry<never> => ({
          kind: 'automation',
          key: `automation:${task.id}`,
          text: task.title,
          task,
        }),
      ),
      ...snapshot.staff.map(
        (person): PaletteEntry<never> => ({
          kind: 'person',
          key: `person:${person.id}`,
          text: person.name,
          person,
        }),
      ),
      ...snapshot.floors.map(
        (floor): PaletteEntry<never> => ({
          kind: 'floor',
          key: `floor:${floor.id}`,
          text: floor.name,
          floor,
        }),
      ),
      ...snapshot.playbooks.map(
        (playbook): PaletteEntry<never> => ({
          kind: 'playbook',
          key: `playbook:${playbook.id}`,
          text: playbook.title,
          playbook,
        }),
      ),
      ...snapshot.rules
        // A sentence rule the office does not check is not one to find.
        .filter((rule) => rule.kind !== 'sentence' || snapshot.sentenceRules)
        .map(
          (rule): PaletteEntry<never> => ({
            kind: 'rule',
            key: `rule:${rule.id}`,
            text: rule.title,
            rule,
          }),
        ),
    ];
  }

  /** The entries remembered, in the order remembered, that are still there. */
  rememberedEntries<C>(
    entries: readonly PaletteEntry<C>[],
    keys: readonly string[],
  ): PaletteEntry<C>[] {
    const byKey = new Map(entries.map((entry) => [entry.key, entry] as const));
    return keys.flatMap((key) => {
      const entry = byKey.get(key);
      return entry ? [entry] : [];
    });
  }

  /**
   * The entries that match every word of a search, best first. Pinned results go first, then recent ones, then open tasks
   * before closed ones; equal scores keep the kinds in a fixed order.
   */
  search<C>(
    entries: readonly PaletteEntry<C>[],
    query: string,
    memory: PaletteMemory,
  ): PaletteEntry<C>[] {
    const words = this.wordsOf(query);
    if (words.length === 0) return [];
    const scored = entries.flatMap((entry, index) => {
      const score = this.scoreOf(entry.text, words);
      if (score === undefined) return [];
      const pinned = memory.pinned.includes(entry.key) ? 6 : 0;
      const recent = memory.recent.includes(entry.key) ? 3 : 0;
      return [{ entry, index, score: score + pinned + recent }];
    });
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        KIND_ORDER.indexOf(a.entry.kind) - KIND_ORDER.indexOf(b.entry.kind) ||
        a.index - b.index,
    );
    return scored.slice(0, MAX_RESULTS).map(({ entry }) => entry);
  }

  /** A file on a floor as the palette lists it. */
  fileEntry(floorId: string, path: string): PaletteEntry<never> {
    return { kind: 'file', key: `file:${floorId}:${path}`, text: path, floorId, path };
  }

  /** The files pinned or opened lately, on floors that are still there. */
  rememberedFiles(snapshot: OfficeSnapshot, memory: PaletteMemory): PaletteEntry<never>[] {
    const keys = new Set([...memory.pinned, ...memory.recent]);
    return [...keys].flatMap((key) => {
      if (!key.startsWith('file:')) return [];
      const rest = key.slice('file:'.length);
      const at = rest.indexOf(':');
      const floorId = rest.slice(0, at);
      return at > 0 && snapshot.floors.some((floor) => floor.id === floorId)
        ? [this.fileEntry(floorId, rest.slice(at + 1))]
        : [];
    });
  }
}
