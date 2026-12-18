import type {
  ConnectorKind,
  ConnectorOperation,
  ConnectorSignIn,
  WritePolicy,
} from '@cubo/contract/kernel/Connectors';

/**
 * A connection the office's people may use: an MCP server, a REST API or a GraphQL API. The office keeps its sign-in and
 * makes each call itself, so no agent ever holds a token; what it may do and who may use it are the user's to say.
 */
export type Connector = {
  readonly id: string;
  readonly name: string;
  readonly kind: ConnectorKind;
  /** The command line that starts a stdio MCP server; the URL of anything else (an OpenAPI description for a REST API). */
  readonly address: string;
  readonly signIn: ConnectorSignIn;
  readonly writes: WritePolicy;
  /** Left out: every agent type. */
  readonly agentTypeIds?: readonly string[];
  /** What it can do, the last time the office looked; reading operations first. */
  readonly operations: readonly ConnectorOperation[];
  /** Why the office could not list what it can do, the last time it looked. */
  readonly problem?: string;
  readonly lastUsedAt?: string;
  readonly createdAt: string;
};

export type ConnectorInput = {
  readonly name: string;
  readonly kind: ConnectorKind;
  readonly address: string;
  readonly signIn: ConnectorSignIn;
  readonly writes: WritePolicy;
  readonly agentTypeIds?: readonly string[] | undefined;
};

export const MAX_CONNECTORS = 50;
