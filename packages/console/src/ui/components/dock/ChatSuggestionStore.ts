/*
 * The floors where the office stopped suggesting the floor chat: the reader opened it, someone was hired or a chat was
 * started there. Kept across visits, for every floor at once, so the suggestion never comes back on a floor once ended.
 */

/** The name the ended floors are kept under in this browser. */
export const CHAT_SUGGESTION = 'chatSuggestionEnded';

/** The floors kept as ended (`stored`): strings, each once; none when nothing, or nothing sensible, was kept. */
export function readEndedSuggestions(stored: string | null): readonly string[] {
  try {
    const kept: unknown = JSON.parse(stored ?? '[]');
    const listed: unknown[] = Array.isArray(kept) ? kept : [];
    return [...new Set(listed.filter((id): id is string => typeof id === 'string'))];
  } catch {
    return [];
  }
}

/** The floors ended, with these too; the very same list when they all were already, so nothing changes needlessly. */
export function withEnded(
  ended: readonly string[],
  floorIds: readonly string[],
): readonly string[] {
  const added = [...new Set(floorIds)].filter((id) => !ended.includes(id));
  return added.length === 0 ? ended : [...ended, ...added];
}

/** The floors ended that still exist; the very same list when none was deleted, so nothing is written needlessly. */
export function pruned(ended: readonly string[], liveIds: readonly string[]): readonly string[] {
  const kept = ended.filter((id) => liveIds.includes(id));
  return kept.length === ended.length ? ended : kept;
}
