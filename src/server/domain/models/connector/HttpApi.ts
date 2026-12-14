import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { ConnectorOperation, ConnectorSignIn } from '#shared/kernel/Connectors';

import { ConnectorCallFailure } from './failures/ConnectorCallFailure';

/** A request the office sends an API for an agent. */
export type ApiRequest = {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
};

const METHODS = ['get', 'head', 'options', 'post', 'put', 'patch', 'delete'] as const;
const READING = new Set<string>(['get', 'head', 'options']);

const OPERATION = z.object({
  operationId: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
});

const DOCUMENT = z.object({
  servers: z.array(z.object({ url: z.string() })).optional(),
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

/** An OpenAPI description, as far as the office reads it. */
export type ApiDescription = z.output<typeof DOCUMENT>;

/** What an agent gives an API operation: the path's parameters, the query and a body to send as JSON. */
const API_INPUT = z.object({
  path: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  body: z.unknown().optional(),
});

const GRAPHQL_INPUT = z.object({ query: z.string().min(1), variables: z.record(z.string(), z.unknown()).optional() });

/** What a GraphQL API can do: read with a query, change something with a mutation. */
export const GRAPHQL_OPERATIONS: readonly ConnectorOperation[] = [
  {
    name: 'query',
    description: 'Runs a GraphQL query. Give "query" and, when it needs them, "variables".',
    write: false,
  },
  {
    name: 'mutation',
    description: 'Runs a GraphQL mutation, which changes something. Give "query" and, when it needs them, "variables".',
    write: true,
  },
];

/** The headers that sign a call in, by how the connection signs in; a server the office starts reads its own. */
export function signInHeaders(signIn: ConnectorSignIn, secret: string | undefined): Record<string, string> {
  if (!secret) return {};
  if (signIn.kind === 'bearer') return { Authorization: `Bearer ${secret}` };
  if (signIn.kind === 'header') return { [signIn.header]: secret };
  return {};
}

/** An OpenAPI description read from its JSON, or why it is not one. */
export function readDescription(text: string): Result<ApiDescription, ConnectorCallFailure> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return Fail(new ConnectorCallFailure('The address does not give an OpenAPI description in JSON.'));
  }
  const parsed = DOCUMENT.safeParse(json);
  return parsed.success
    ? Ok(parsed.data)
    : Fail(new ConnectorCallFailure('The address does not give an OpenAPI description with paths.'));
}

type Found = { readonly name: string; readonly method: string; readonly path: string; readonly description: string };

function operationsOf(document: ApiDescription): Found[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    METHODS.flatMap((method) => {
      const parsed = OPERATION.safeParse(item[method]);
      if (!parsed.success) return [];
      const { operationId, summary, description } = parsed.data;
      return [
        {
          name: operationId ?? `${method.toUpperCase()} ${path}`,
          method,
          path,
          description: summary ?? description ?? '',
        },
      ];
    }),
  );
}

/** What a REST API can do, from its description: each operation, which changes something unless it only reads. */
export function apiOperations(document: ApiDescription): ConnectorOperation[] {
  return operationsOf(document).map(({ name, method, description }) => ({
    name,
    description,
    write: !READING.has(method),
  }));
}

/** The request for an API operation, from its description, its address and what the agent gave it. */
export function apiRequest(
  document: ApiDescription,
  descriptionUrl: string,
  call: { readonly operation: string; readonly input: unknown },
  headers: Readonly<Record<string, string>>,
): Result<ApiRequest, ConnectorCallFailure> {
  const found = operationsOf(document).find((each) => each.name === call.operation);
  if (!found) return Fail(new ConnectorCallFailure(`The API describes no operation "${call.operation}" any more.`));
  const input = API_INPUT.safeParse(call.input);
  if (!input.success) return Fail(new ConnectorCallFailure('Give "path", "query" and "body" as objects.'));
  const { path = {}, query = {}, body } = input.data;
  const missing = [...found.path.matchAll(/\{([^}]+)\}/g)]
    .map((match) => match[1]!)
    .find((name) => path[name] === undefined);
  if (missing) return Fail(new ConnectorCallFailure(`Give path.${missing} for "${call.operation}".`));
  const filled = found.path.replace(/\{([^}]+)\}/g, (_, name: string) => encodeURIComponent(String(path[name])));
  const base = new URL(document.servers?.[0]?.url ?? '/', descriptionUrl).href.replace(/\/$/, '');
  const url = new URL(`${base}${filled}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return Ok({
    method: found.method.toUpperCase(),
    url: url.href,
    headers: body === undefined ? { ...headers } : { ...headers, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** The request for a GraphQL query or mutation; a query may not change anything. */
export function graphqlRequest(
  url: string,
  call: { readonly operation: string; readonly input: unknown },
  headers: Readonly<Record<string, string>>,
): Result<ApiRequest, ConnectorCallFailure> {
  const input = GRAPHQL_INPUT.safeParse(call.input);
  if (!input.success) return Fail(new ConnectorCallFailure('Give the GraphQL text as "query".'));
  if (call.operation === 'query' && /^\s*mutation\b/i.test(input.data.query)) {
    return Fail(new ConnectorCallFailure('A mutation changes something: call the "mutation" operation for it.'));
  }
  return Ok({
    method: 'POST',
    url,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(input.data),
  });
}
