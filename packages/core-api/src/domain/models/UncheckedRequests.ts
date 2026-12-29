import type { ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import { BLANK, COMMAND_GAPS } from './ReviewRedaction';
import {
  ARGUMENT_KEYS,
  BROWSER_SERVER,
  BROWSER_TOOL,
  COMMAND_KEYS,
  MAX_REVIEW_INPUT,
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

/** A password, passphrase, PIN or code named on a prompt's line: a prompt for one, however the line ends. */
const PASSWORD_WORDS =
  /pass(?:word|wort|code)|pass ?phrase|passwd|kennwort|contrase(?:ñ|n\u0303|n)a|mot\sde\spasse|palavra[- ](?:passe|chave)|(?<!de)senha|c(?:ó|o)digo de (?:verifica|seguran)|\bPIN\b|(?:verification|mfa|2fa|two-factor|authentication|security) code|one[- ]time (?:pass(?:word|code)|code)|\bT?OTP\b/i;
/** Words ordinary output holds too: the line must also end as a prompt does. A name may join them with underscores. */
const SECRET_PROMPT = /(?:(?<![a-z])(?:token|secret)(?![a-z])|api[ _-]?key)[^\n]{0,200}[:?>]$/i;
/** A line with nothing but what a prompt is drawn with: the line that asks is above it. */
const PROMPT_DECORATION = /^[\s\u2500-\u257F>_❯›]*$/;
/** The space and box sides that close a line. The look behind keeps a long run of them from being read over and over. */
const CLOSING_BOX = /(?<![\s\u2500-\u257F])[\s\u2500-\u257F]+$/;

/** What holds more words of a command than the command itself: its arguments, and keys typed into a tab. */
const MORE_WORD_KEYS: readonly string[] = [...ARGUMENT_KEYS, 'keys'];
/**
 * Commands written to take a password: from their input, from an argument, or to keep one. One goes to the person, and no
 * model is sent it. The words between a program and its flag are read as for hiding a password, its quoted parts whole.
 */
const PASSWORD_COMMANDS: readonly RegExp[] = [
  /--password-stdin|--token-stdin|--with-token|\bchpasswd\b|SetEnvironmentVariable/i,
  /\bsetx(?:\.exe)?(?=\s)/i,
  new RegExp(`-pass(?:in|out)${BLANK}{1,8}["']?pass:`),
  ...COMMAND_GAPS.flatMap((gap) => [
    String.raw`\bsudo\b${gap}${BLANK}(?:-[A-Za-z]{0,8}S[A-Za-z]{0,8}|--stdin)(?![\w-])`,
    String.raw`\b(?:docker|podman|helm)\b${gap}\blogin(?![\w-])${gap}${BLANK}(?:-p|--password(?![\w-]))`,
    String.raw`\baws\b${gap}\bconfigure${BLANK}{1,8}set\b${gap}aws_(?:secret_access_key|session_token)(?![\w-])`,
    String.raw`\bsecurity\b${gap}\badd-generic-password(?![\w-])${gap}${BLANK}-w`,
    String.raw`\bhtpasswd\b${gap}${BLANK}-[A-Za-z]{0,8}b[A-Za-z]{0,8}(?![\w-])`,
  ]).map((shape) => new RegExp(shape)),
];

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
    if (this.typesAPassword(input) || this.writesAPassword(input)) return 'password';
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
    return screen !== undefined && typed !== undefined && this.asksForASecret(screen);
  }

  /**
   * Whether the last line a tab shows, under which only a prompt may be drawn, asks for something secret. A field drawn
   * under it ends the line as a prompt does.
   */
  private asksForASecret(screen: string): boolean {
    const lines = screen.split('\n');
    const at = lines.findLastIndex((line) => !PROMPT_DECORATION.test(line));
    const asked = lines[at];
    if (asked === undefined) return false;
    const line = asked.replace(CLOSING_BOX, '');
    const fieldBelow = lines.slice(at + 1).some((below) => below.trim() !== '');
    return (
      PASSWORD_WORDS.test(line) ||
      SECRET_PROMPT.test(line) ||
      (fieldBelow && SECRET_PROMPT.test(`${line}:`))
    );
  }

  /** Whether a command of the request, by the words in it, takes a password or keeps one. */
  private writesAPassword(input: ReviewInput | undefined): boolean {
    if (!input) return false;
    const text = this.commandText(input);
    // Longer than the reviewer is sent: it goes to the person as too long, so it is not read for this.
    if (text.length > MAX_REVIEW_INPUT) return false;
    return PASSWORD_COMMANDS.some((shape) => shape.test(text));
  }

  /**
   * The words a request would run, or is titled with: a command and its arguments on one line, each other source on its
   * own. What a file would hold is no command.
   */
  private commandText({ title, input }: ReviewInput): string {
    const given = [input, this.valueIn(input, 'arguments')];
    const lines = given.map((each) => this.wordsOf(each).join(' '));
    return [title, typeof input === 'string' ? input : '', ...lines].join('\n');
  }

  /** The command first, then what else holds its words, in the order sent. */
  private wordsOf(given: unknown): readonly string[] {
    if (typeof given !== 'object' || given === null) return [];
    const entries = Object.entries(given);
    return [
      ...entries.filter(([key]) => COMMAND_KEYS.includes(key)),
      ...entries.filter(([key]) => MORE_WORD_KEYS.includes(key)),
    ]
      .flatMap(([, value]) => value)
      .filter((word) => typeof word === 'string');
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
