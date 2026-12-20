import {
  CONNECTOR_KINDS,
  type ConnectorKind,
  type ConnectorOperation,
  type ConnectorSignIn,
  WRITE_POLICIES,
  type WritePolicy,
} from '@cubo/contract/kernel/Connectors';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Connector, ConnectorInput } from './Connector';
import type { ConnectorCallFailure } from './ConnectorCallFailure';
import { InvalidConnectorFailure } from './InvalidConnectorFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

export const MAX_CONNECTOR_NAME = 60;

export const MAX_CONNECTOR_ADDRESS = 2000;

const HEADER = /^[A-Za-z0-9-]{1,100}$/;

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

/** A name that says it holds a secret: a query parameter, a command-line flag or a variable. */
const SECRET_NAME = /token|key|secret|passw|auth/i;

const SECRET_IN_ADDRESS = 'Write the address without the secret; type it when you save.';

const SIGN_IN_FORMAT = 'sign-in is none, bearer, header <Header-Name> or env <VARIABLE>.';

/** Makes and changes connectors, checked, and says who may use one and how it is described. */
@Injectable()
export class ConnectorRules {
  constructor(private readonly skillFiles: SkillFiles) {}

  private invalid(input: ConnectorInput): string | undefined {
    const name = input.name.trim();
    const address = input.address.trim();
    if (!name || name.length > MAX_CONNECTOR_NAME)
      return `A connection's name has 1 to ${MAX_CONNECTOR_NAME} characters.`;
    if (!address || address.length > MAX_CONNECTOR_ADDRESS)
      return 'A connection needs a command or an address.';
    const stdio = input.kind === 'mcpStdio';
    if (!stdio && !/^https?:\/\/\S+$/i.test(address))
      return 'Give the address as an http or https URL.';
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

  private fields(input: ConnectorInput) {
    const { agentTypeIds, ...rest } = input;
    return {
      ...rest,
      name: input.name.trim(),
      address: input.address.trim(),
      ...(agentTypeIds && agentTypeIds.length > 0
        ? { agentTypeIds: [...new Set(agentTypeIds)] }
        : {}),
    };
  }

  createConnector(
    input: ConnectorInput & { readonly id: string; readonly now: string },
  ): Result<Connector, InvalidConnectorFailure> {
    const problem = this.invalid(input);
    if (problem) return Fail(new InvalidConnectorFailure(problem));
    const { id, now, ...rest } = input;
    return Ok({ id, ...this.fields(rest), operations: [], createdAt: now });
  }

  /** The connection as the user changed it; a new address or kind has the office look again at what it can do. */
  changeConnector(
    connector: Connector,
    changes: Partial<ConnectorInput>,
  ): Result<Connector, InvalidConnectorFailure> {
    const {
      id,
      operations,
      problem: _problem,
      lastUsedAt,
      createdAt,
      agentTypeIds,
      ...current
    } = connector;
    const next: ConnectorInput = { ...current, agentTypeIds, ...changes };
    const problem = this.invalid(next);
    if (problem) return Fail(new InvalidConnectorFailure(problem));
    const moved = next.kind !== connector.kind || next.address.trim() !== connector.address;
    return Ok({
      id,
      ...this.fields(next),
      operations: moved ? [] : operations,
      ...(lastUsedAt ? { lastUsedAt } : {}),
      createdAt,
    });
  }

  /** What the office found the connection can do, reading operations first, or why it could not find out. */
  described(
    connector: Connector,
    found: Result<readonly ConnectorOperation[], ConnectorCallFailure>,
  ): Connector {
    const { problem: _old, ...rest } = connector;
    const [operations, failure] = found;
    if (failure) return { ...rest, problem: failure.message };
    return {
      ...rest,
      operations: [...operations].sort((a, b) => Number(a.write) - Number(b.write)),
    };
  }

  /** Whether people of an agent type may use the connection. */
  mayUse(connector: Connector, agentTypeId: string): boolean {
    return !connector.agentTypeIds || connector.agentTypeIds.includes(agentTypeId);
  }

  /**
   * Reads a CONNECTION.md: frontmatter with `name`, `kind`, `address`, `sign-in`, `writes` and, if it names some,
   * `agent-types` (comma-separated ids of `agentTypeIds`). It never holds a secret: an address that carries one is
   * refused, and the sign-in itself is typed by the user when they save.
   */
  parseConnectionDraft(
    text: string,
    agentTypeIds: readonly string[],
  ): Result<ConnectorInput, InvalidConnectorFailure> {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) {
      return Fail(
        new InvalidConnectorFailure(
          'A CONNECTION.md starts with frontmatter between two --- lines.',
        ),
      );
    }
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const kind = fields.get('kind') ?? '';
    if (!this.isKind(kind))
      return Fail(new InvalidConnectorFailure(`kind is one of ${CONNECTOR_KINDS.join(', ')}.`));
    const writes = fields.get('writes') ?? '';
    if (!this.isWritePolicy(writes))
      return Fail(new InvalidConnectorFailure(`writes is one of ${WRITE_POLICIES.join(', ')}.`));
    const signIn = this.signInOf(fields.get('sign-in') ?? '');
    if (!signIn) return Fail(new InvalidConnectorFailure(SIGN_IN_FORMAT));
    const named = (fields.get('agent-types') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const input: ConnectorInput = {
      name: fields.get('name') ?? '',
      kind,
      address: fields.get('address') ?? '',
      signIn,
      writes,
      agentTypeIds: named.length > 0 ? named : undefined,
    };
    const problem = this.invalid(input);
    if (problem) return Fail(new InvalidConnectorFailure(problem));
    if (this.carriesSecret(kind, input.address))
      return Fail(new InvalidConnectorFailure(SECRET_IN_ADDRESS));
    const unknown = named.find((id) => !agentTypeIds.includes(id));
    if (unknown) return Fail(new InvalidConnectorFailure(`There is no agent type ${unknown}.`));
    return Ok(input);
  }

  /** A connection as the CONNECTION.md that reads back as it; it has no secret to write, since the office keeps that apart. */
  connectionText(connector: Connector): string {
    return [
      '---',
      `name: ${this.fieldValue(connector.name)}`,
      `kind: ${connector.kind}`,
      `address: ${this.fieldValue(connector.address)}`,
      `sign-in: ${this.signInText(connector.signIn)}`,
      `writes: ${connector.writes}`,
      ...(connector.agentTypeIds ? [`agent-types: ${connector.agentTypeIds.join(', ')}`] : []),
      '---',
      '',
    ].join('\n');
  }

  /**
   * Whether an address carries a secret: a URL with a user or password, or a query parameter named like a token, key,
   * secret, password or auth; for a server the office starts, also a flag or variable so named with a value.
   */
  carriesSecret(kind: ConnectorKind, address: string): boolean {
    if (kind !== 'mcpStdio') return this.urlCarriesSecret(address);
    const words = this.splitCommand(address);
    return words.some((word, index) => {
      const assigned = /^-{0,2}([A-Za-z_][\w-]*)=/.exec(word);
      if (assigned) return SECRET_NAME.test(assigned[1]!);
      const flag = /^--?([\w-]+)$/.exec(word);
      const next = words[index + 1];
      if (flag && next !== undefined && !next.startsWith('-')) return SECRET_NAME.test(flag[1]!);
      return /^https?:\/\//i.test(word) && this.urlCarriesSecret(word);
    });
  }

  private urlCarriesSecret(address: string): boolean {
    if (!URL.canParse(address)) return false;
    const url = new URL(address);
    return (
      url.username !== '' ||
      url.password !== '' ||
      [...url.searchParams.keys()].some((name) => SECRET_NAME.test(name))
    );
  }

  private signInOf(text: string): ConnectorSignIn | undefined {
    const [kind, name, ...rest] = text.split(/\s+/).filter(Boolean);
    if (rest.length > 0) return undefined;
    if ((kind === 'none' || kind === 'bearer') && name === undefined) return { kind };
    if (kind === 'header' && name) return { kind, header: name };
    if (kind === 'env' && name) return { kind, variable: name };
    return undefined;
  }

  private signInText(signIn: ConnectorSignIn): string {
    if (signIn.kind === 'header') return `header ${signIn.header}`;
    if (signIn.kind === 'env') return `env ${signIn.variable}`;
    return signIn.kind;
  }

  /** A frontmatter value that reads back as written: quoted when the reader would otherwise strip its first character. */
  private fieldValue(value: string): string {
    return /^["'>|]/.test(value) ? `"${value}"` : value;
  }

  private isKind(value: string): value is ConnectorKind {
    return CONNECTOR_KINDS.some((kind) => kind === value);
  }

  private isWritePolicy(value: string): value is WritePolicy {
    return WRITE_POLICIES.some((policy) => policy === value);
  }

  /** A command line as words, with "double" or 'single' quotes around words that hold spaces. */
  splitCommand(line: string): string[] {
    return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
      (match) => match[1] ?? match[2] ?? match[3]!,
    );
  }
}
