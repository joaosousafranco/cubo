import { keptItem, localKey } from '../../adapters/LocalStore';

/*
 * The floors where the office stopped suggesting the floor chat: the reader opened it, someone was hired or a chat was
 * started there. Kept across visits, for every floor at once, so the suggestion never comes back on a floor once ended.
 */

const NAME = 'chatSuggestionEnded';

export const CHAT_SUGGESTION_KEY = localKey(NAME);

/** The floors kept as ended: strings, each once; none when nothing, or nothing sensible, was kept. */
export function readEndedSuggestions(storage: Pick<Storage, 'getItem'>): readonly string[] {
  try {
    const kept: unknown = JSON.parse(keptItem(storage, NAME) ?? '[]');
    const listed: unknown[] = Array.isArray(kept) ? kept : [];
    return [...new Set(listed.filter((id): id is string => typeof id === 'string'))];
  } catch {
    return [];
  }
}

export function writeEndedSuggestions(storage: Pick<Storage, 'setItem'>, floorIds: readonly string[]): void {
  storage.setItem(CHAT_SUGGESTION_KEY, JSON.stringify(floorIds));
}

/** The floors ended, with these too; the very same list when they all were already, so nothing changes needlessly. */
export function withEnded(ended: readonly string[], floorIds: readonly string[]): readonly string[] {
  const added = [...new Set(floorIds)].filter((id) => !ended.includes(id));
  return added.length === 0 ? ended : [...ended, ...added];
}

/** The floors ended that still exist; the very same list when none was deleted, so nothing is written needlessly. */
export function pruned(ended: readonly string[], liveIds: readonly string[]): readonly string[] {
  const kept = ended.filter((id) => liveIds.includes(id));
  return kept.length === ended.length ? ended : kept;
}
