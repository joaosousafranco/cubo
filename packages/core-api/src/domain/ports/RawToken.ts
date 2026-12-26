/** The token raw files carry in their address: new at every office start, and the office's own token is never one. */
export abstract class RawToken {
  abstract token(): string;
}
