import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageIds } from '../../models/PackageIds';
import type { PackageRequest } from '../../models/PackageRequest';
import type { ManagerSays } from '../../models/ResolvedInstall';
import { ResolveFailure } from '../../models/ResolveFailure';
import type { PackageManager } from '../../models/ToolCatalogue';
import type { ProgramLimits, ProgramOutput } from '../../ports/ProgramRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramRunner } from '../../ports/ProgramRunner';

/** How long a read-only question to a package manager may take, and how much of its answer is kept. */
export const PROBE_LIMITS: ProgramLimits = { timeoutMs: 20_000, maxBytes: 1_000_000 };

/** The longest version taken from a manager's record. */
const VERSION_MAX = 40;

/** Near names offered when a package is not found. */
export const NEAR_NAMES_MAX = 5;

/** The longest piece of text taken from a manager's answer. */
export const SAYS_MAX = 300;

/**
 * What a person cannot see or cannot tell from a plain space: control and format characters (bidirectional controls,
 * zero-width characters, the byte order mark), every space but the plain one, variation selectors, the combining grapheme
 * joiner and the Hangul fillers.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Variation_Selector}\u115F\u1160\u3164\uFFA0]|\u034F|(?! )\p{Z}/gu;

/** The questions the installers put to a package manager, and what they do with its answers. All are read-only, by exact id, and run through the port. */
@Injectable()
export class PackageProbes {
  constructor(
    private readonly runner: ProgramRunner,
    private readonly packageIds: PackageIds,
  ) {}

  /**
   * The id to ask the manager about. A tool the catalogue knows has its own id, and an agent naming another is refused;
   * any other tool uses the id the agent named for this manager, or else the tool's name.
   */
  idFor(manager: PackageManager, request: PackageRequest): Result<string, ResolveFailure> {
    const named = request.ids[manager];
    const id = request.known ? request.known.packages[manager] : (named ?? request.tool);
    if (id === undefined) {
      return Fail(
        new ResolveFailure(
          'not-in-manager',
          `${request.tool} has no ${manager} package on Cubo's list.`,
        ),
      );
    }
    if (request.known && named !== undefined && named !== id) {
      return Fail(
        new ResolveFailure(
          'id-differs',
          `${request.tool} is on Cubo's list with its own ${manager} package id; the id named for it is not that one.`,
        ),
      );
    }
    const [checked, failure] = this.packageIds.check(manager, id);
    return failure ? Fail(new ResolveFailure('invalid', failure.message)) : Ok(checked);
  }

  /** A version a manager recorded, only when it has the shape of one: it is shown to people and told to agents. */
  version(text: string | undefined): string | undefined {
    if (!text || text.length > VERSION_MAX || !/\d/.test(text)) return undefined;
    return this.packageIds.checkVersion(text)[0];
  }

  /** Runs a system program from its fixed place; a program that did not answer, or answered more than was kept, is a failure. */
  async ask(
    program: string,
    args: readonly string[],
  ): Promise<Result<ProgramOutput, ResolveFailure>> {
    const [output, failure] = await this.runner.runSystem(program, args, PROBE_LIMITS);
    if (failure) {
      return Fail(
        failure.reason === 'not-allowed'
          ? new ResolveFailure('manager-missing', `${program} is not installed on this system.`)
          : new ResolveFailure('probe-failed', `Could not ask ${program}.`),
      );
    }
    return output.truncated
      ? Fail(new ResolveFailure('probe-failed', `${program} gave an answer too long to read.`))
      : Ok(output);
  }

  /** The failure for a package the manager does not have: a catalogue tool is not in it; any other tool gets near names to propose again with. */
  async notFound(
    manager: PackageManager,
    request: PackageRequest,
    id: string,
    search: { readonly program: string; readonly args: readonly string[] },
  ): Promise<ResolveFailure> {
    if (request.known) {
      return new ResolveFailure(
        'not-in-manager',
        `${request.tool}'s ${manager} package is not available here.`,
      );
    }
    const near = await this.near(manager, search);
    return new ResolveFailure('not-found', `No ${manager} package is named ${id}.`, near);
  }

  /**
   * Plain text from a manager, cut and cleared of anything hidden; empty entries are dropped. The homepage is kept only
   * as an http or https address. Every value is the manager's word, not the office's: the UI must render each one as
   * plain text, never as markup, a link it builds from the text, or a command.
   */
  says(entries: Readonly<Record<string, string | null | undefined>>): ManagerSays {
    const said: Record<string, string> = {};
    for (const [key, value] of Object.entries(entries)) {
      // Cut by code points, so a surrogate pair is never split.
      const text = Array.from((value ?? '').replace(HIDDEN, '').trim())
        .slice(0, SAYS_MAX)
        .join('');
      if (text && (key !== 'homepage' || this.isWebAddress(text))) said[key] = text;
    }
    return said;
  }

  private isWebAddress(text: string): boolean {
    try {
      return ['http:', 'https:'].includes(new URL(text).protocol);
    } catch {
      return false;
    }
  }

  /** Up to five names from the manager's own search, each checked as an id; a search that fails gives none. */
  private async near(
    manager: PackageManager,
    search: { readonly program: string; readonly args: readonly string[] },
  ): Promise<readonly string[]> {
    const [output] = await this.ask(search.program, search.args);
    if (output?.code !== 0) return [];
    const lines = output.stdout.split(/\r?\n/);
    // winget prints a table: its column titles come before a line of dashes.
    const rows =
      manager === 'winget'
        ? lines.slice(lines.findIndex((line) => /^-{3,}\s*$/.test(line)) + 1)
        : lines;
    const names = rows
      .map((line) => this.nameOf(manager, line))
      .filter(
        (name): name is string =>
          name !== undefined && this.packageIds.check(manager, name)[1] === undefined,
      );
    return [...new Set(names)].slice(0, NEAR_NAMES_MAX);
  }

  /** The id on one line of a search: the first word, or for winget the table's second column. */
  private nameOf(manager: PackageManager, line: string): string | undefined {
    if (manager === 'winget') return line.trim().split(/\s{2,}/)[1];
    return line.trim().split(/\s+/)[0] || undefined;
  }
}
