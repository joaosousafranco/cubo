/** Secrets nobody can guess: bytes from the system's cryptographic source. */
export abstract class RandomSecrets {
  /** `count` random bytes, written in base64url. */
  abstract bytes(count: number): string;
}
