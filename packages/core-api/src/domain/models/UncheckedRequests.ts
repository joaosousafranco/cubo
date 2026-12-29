import type { ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import {
  BROWSER_SERVER,
  BROWSER_TOOL,
  PAGE_ADDRESS,
  PAGE_STEPS,
  UNCHECKED_WEB_TOOLS,
  UNJUDGED_HARNESS_IDS,
  WEB_ADDRESS_KEYS,
} from './RuleReviewPolicy';

/** A tool a request names, the server it is on where that is said, and what it is given. */
type Call = { readonly server?: string; readonly tool: string; readonly given: unknown };

/** A tool of an MCP server, as harnesses write it: `mcp__server__tool` or `mcp.server.tool`. */
const MCP_NAME = /^mcp(?:__|\.)(.+?)(?:__|\.)(.+)$/;
/** A title that is nothing but such a name. */
const MCP_TITLE = /^mcp(?:__|\.)\S+$/;
/** One of the office's web tools, with or without its server's name in front. */
const OWN_WEB_TOOL = /(?:^|[_.:/-])(web_[a-z]+)$/;

/** A last line of a screen that asks for something secret. */
const PASSWORD_PROMPT =
  /(?:pass(?:word|wort|phrase|code)|kennwort|contrase(?:ñ|n\u0303|n)a|mot\sde\spasse|palavra-(?:passe|chave)|senha|c(?:ó|o)digo de (?:verifica|seguran)|\bPIN\b|verification code|one-time (?:password|code)|\bOTP\b|\btoken\b|\bsecret\b|api[ _-]?key)[^\n]{0,200}[:?]$/i;

/**
 * The requests that go to the person without any model being asked about them, on a floor with rules written as
 * sentences, for what they are rather than for what they hold.
 */
@Injectable()
export class UncheckedRequests {
  constructor(private readonly browser: Browser) {}

  /** Why a request of a task on this harness is not checked, if it is not. No harness: one the office does not know. */
  causeFor(
    harness: Harness | undefined,
    input: ReviewInput | undefined,
  ): ReviewFailureCause | undefined {
    const { manual, plan } = harness?.modeMap ?? {};
    if (!harness || (!manual && !plan) || UNJUDGED_HARNESS_IDS.includes(harness.id))
      return 'harness';
    if (this.typesAPassword(input)) return 'password';
    // Temporary: acting on a web page is not checked yet. Take this out with `UNCHECKED_WEB_TOOLS`.
    return this.actsOnAPage(input) ? 'web-action' : undefined;
  }

  /**
   * Whether the request is to act on a web page, or to use a browser the office does not know, by the name of its tool:
   * the office's own requests and a harness's alike.
   */
  actsOnAPage(input: ReviewInput | undefined): boolean {
    if (!input) return false;
    return this.callsIn(input).some((call) => this.holds(call));
  }

  /** Whether what is typed into a tab answers a prompt for a password: it is a secret, so no model reads it. */
  private typesAPassword(input: ReviewInput | undefined): boolean {
    const given = input?.input;
    const screen = this.textIn(given, 'screen');
    const typed = this.textIn(given, 'keys') ?? this.textIn(given, 'command');
    return screen !== undefined && typed !== undefined && PASSWORD_PROMPT.test(screen.trimEnd());
  }

  /** The tools a request names, as each harness names them, with what each is given. */
  private callsIn({ tool, title, input }: ReviewInput): readonly Call[] {
    const named = [tool, MCP_TITLE.test(title) ? title : undefined]
      .filter((name) => name !== undefined)
      .map((name) => this.callOf(name, input));
    // Codex says which server and tool in the input, or for an approval the server alone.
    const server = this.textIn(input, 'server');
    const called = this.textIn(input, 'tool');
    const approved = this.textIn(input, 'serverName');
    return [
      ...named,
      ...(server !== undefined && called !== undefined
        ? [{ server, tool: called, given: this.valueIn(input, 'arguments') }]
        : []),
      ...(approved === undefined ? [] : [{ server: approved, tool: '', given: undefined }]),
    ];
  }

  private callOf(name: string, given: unknown): Call {
    const [, server, tool] = MCP_NAME.exec(name) ?? [];
    return server === undefined || tool === undefined
      ? { tool: name, given }
      : { server, tool, given };
  }

  private holds({ server, tool, given }: Call): boolean {
    if ((server !== undefined && BROWSER_SERVER.test(server)) || BROWSER_TOOL.test(tool))
      return true;
    const own = OWN_WEB_TOOL.exec(tool)?.[1];
    if (!own) return false;
    if (UNCHECKED_WEB_TOOLS.includes(own)) return true;
    const keys = WEB_ADDRESS_KEYS[own];
    if (!keys) return false;
    const to = keys.map((key) => this.textIn(given, key)).find((value) => value !== undefined);
    if (to === undefined || PAGE_STEPS.includes(to.trim().toLowerCase())) return true;
    return !PAGE_ADDRESS.test(this.browser.addressOf(to));
  }

  private textIn(given: unknown, key: string): string | undefined {
    const value = this.valueIn(given, key);
    return typeof value === 'string' ? value : undefined;
  }

  private valueIn(given: unknown, key: string): unknown {
    if (typeof given !== 'object' || given === null) return undefined;
    return Object.entries(given).find(([name]) => name === key)?.[1];
  }
}
