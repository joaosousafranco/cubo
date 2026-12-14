import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { ConnectorKind, ConnectorOperation, ConnectorSignIn, WritePolicy } from '#shared/kernel/Connectors';

import type { ConnectorCallFailure } from './failures/ConnectorCallFailure';
import { InvalidConnectorFailure } from './failures/InvalidConnectorFailure';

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
const MAX_NAME = 60;
const MAX_ADDRESS = 2000;
const HEADER = /^[A-Za-z0-9-]{1,100}$/;
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

function invalid(input: ConnectorInput): string | undefined {
  const name = input.name.trim();
  const address = input.address.trim();
  if (!name || name.length > MAX_NAME) return `A connection's name has 1 to ${MAX_NAME} characters.`;
  if (!address || address.length > MAX_ADDRESS) return 'A connection needs a command or an address.';
  const stdio = input.kind === 'mcpStdio';
  if (!stdio && !/^https?:\/\/\S+$/i.test(address)) return 'Give the address as an http or https URL.';
  if (stdio !== (input.signIn.kind === 'env' || input.signIn.kind === 'none')) {
    return stdio
      ? 'A server the office starts signs in through a variable it reads.'
      : 'Only a server the office starts reads its sign-in from a variable.';
  }
  if (input.signIn.kind === 'header' && !HEADER.test(input.signIn.header))
    return 'Name the header with letters, digits and dashes.';
  if (input.signIn.kind === 'env' && !VARIABLE.test(input.signIn.variable)) {
    return 'Name the variable with letters, digits and underscores.';
  }
  return undefined;
}

function fields(input: ConnectorInput) {
  const { agentTypeIds, ...rest } = input;
  return {
    ...rest,
    name: input.name.trim(),
    address: input.address.trim(),
    ...(agentTypeIds && agentTypeIds.length > 0 ? { agentTypeIds: [...new Set(agentTypeIds)] } : {}),
  };
}

export function createConnector(
  input: ConnectorInput & { readonly id: string; readonly now: string },
): Result<Connector, InvalidConnectorFailure> {
  const problem = invalid(input);
  if (problem) return Fail(new InvalidConnectorFailure(problem));
  const { id, now, ...rest } = input;
  return Ok({ id, ...fields(rest), operations: [], createdAt: now });
}

/** The connection as the user changed it; a new address or kind has the office look again at what it can do. */
export function changeConnector(
  connector: Connector,
  changes: Partial<ConnectorInput>,
): Result<Connector, InvalidConnectorFailure> {
  const { id, operations, problem: _problem, lastUsedAt, createdAt, agentTypeIds, ...current } = connector;
  const next: ConnectorInput = { ...current, agentTypeIds, ...changes };
  const problem = invalid(next);
  if (problem) return Fail(new InvalidConnectorFailure(problem));
  const moved = next.kind !== connector.kind || next.address.trim() !== connector.address;
  return Ok({
    id,
    ...fields(next),
    operations: moved ? [] : operations,
    ...(lastUsedAt ? { lastUsedAt } : {}),
    createdAt,
  });
}

/** What the office found the connection can do, reading operations first, or why it could not find out. */
export function described(
  connector: Connector,
  found: Result<readonly ConnectorOperation[], ConnectorCallFailure>,
): Connector {
  const { problem: _old, ...rest } = connector;
  const [operations, failure] = found;
  if (failure) return { ...rest, problem: failure.message };
  return { ...rest, operations: [...operations].sort((a, b) => Number(a.write) - Number(b.write)) };
}

/** Whether people of an agent type may use the connection. */
export function mayUse(connector: Connector, agentTypeId: string): boolean {
  return !connector.agentTypeIds || connector.agentTypeIds.includes(agentTypeId);
}

/** A command line as words, with "double" or 'single' quotes around words that hold spaces. */
export function splitCommand(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3]!);
}
