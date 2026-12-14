/**
 * What a connection reaches: an MCP server the office starts (stdio) or calls (HTTP), a REST API from its OpenAPI
 * description, or a GraphQL API.
 */
export const CONNECTOR_KINDS = ['mcpStdio', 'mcpHttp', 'openapi', 'graphql'] as const;

export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

/** How the office signs a call in: not at all, a bearer token, a header of the API's own, or a variable the server reads. */
export const SIGN_IN_KINDS = ['none', 'bearer', 'header', 'env'] as const;

export type SignInKind = (typeof SIGN_IN_KINDS)[number];

export type ConnectorSignIn =
  | { readonly kind: 'none' }
  | { readonly kind: 'bearer' }
  | { readonly kind: 'header'; readonly header: string }
  | { readonly kind: 'env'; readonly variable: string };

/** What happens when an agent calls an operation that changes something: refused, or it waits for the user's OK. */
export const WRITE_POLICIES = ['off', 'ask'] as const;

export type WritePolicy = (typeof WRITE_POLICIES)[number];

/** Something a connection can do: a tool of an MCP server, an operation of an API. */
export type ConnectorOperation = {
  readonly name: string;
  readonly description: string;
  /** It changes something; reading only, it is false. */
  readonly write: boolean;
};
