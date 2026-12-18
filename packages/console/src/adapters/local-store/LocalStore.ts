/** The brand's localStorage prefix, and the one it replaced; a read falls back to the old prefix. */
const PREFIX = 'cubo';
const WAS = 'xp-office';

export type KeptStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** What this browser keeps for the office, each value under a short name wrapped in the brand's prefix. */
export class LocalStore {
  constructor(private readonly storage: KeptStorage) {}

  /** The localStorage key a kept value lives under, by its short name. */
  key(name: string): string {
    return `${PREFIX}.${name}`;
  }

  /**
   * Reads a kept value by its short name: the brand's key, else the key it replaced, so an office kept under the old
   * name keeps its state. Writes always go to the brand's key, so the old key fades out on the next write.
   */
  read(name: string): string | null {
    return this.storage.getItem(this.key(name)) ?? this.storage.getItem(`${WAS}.${name}`);
  }

  write(name: string, value: string): void {
    this.storage.setItem(this.key(name), value);
  }
}
