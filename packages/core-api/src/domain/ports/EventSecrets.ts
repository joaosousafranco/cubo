/** Makes and checks the secrets of event sources: only a digest of a secret is ever kept. */
export abstract class EventSecrets {
  /** A new secret, `evs_` and 32 random bytes; it is shown once and never kept. */
  abstract newSecret(): string;
  /** What is kept of a secret: its SHA-256, as hex. */
  abstract digest(secret: string): string;
  /** Whether two digests are the same, in constant time. */
  abstract same(left: string, right: string): boolean;
}
