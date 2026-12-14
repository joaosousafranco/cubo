/** The brand's localStorage prefix, and the one it replaced; a read falls back to the old prefix. */
const PREFIX = 'cubo';
const WAS = 'xp-office';

/** The localStorage key a kept value lives under, by its short name. */
export const localKey = (name: string): string => `${PREFIX}.${name}`;

/**
 * Reads a kept value by its short name: the brand's key, else the key it replaced, so an office kept under the old name
 * keeps its state. Writes always go to the brand's key (via {@link localKey}), so the old key fades out on the next write.
 */
export function keptItem(storage: Pick<Storage, 'getItem'>, name: string): string | null {
  return storage.getItem(localKey(name)) ?? storage.getItem(`${WAS}.${name}`);
}
