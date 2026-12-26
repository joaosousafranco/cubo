/**
 * The token raw files carry in their address: it belongs to one workspace of one floor, is new at every office start,
 * and the office's own token is never one.
 */
export abstract class RawToken {
  abstract tokenFor(floorId: string, workspaceId: string): string;

  /** Whether the token is the one of this floor's workspace; compared in constant time. */
  abstract accepts(token: string, floorId: string, workspaceId: string): boolean;
}
