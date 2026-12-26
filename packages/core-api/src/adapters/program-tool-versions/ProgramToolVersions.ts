// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolVersionTexts, VERSION_TIMEOUT_MS } from '@cubo/contract/kernel/ToolsForScripts';
import { Injectable } from '@nestjs/common';

import type { CatalogueTool } from '../../domain/models/ToolCatalogue';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramRunner } from '../../domain/ports/ProgramRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolFinder } from '../../domain/ports/ToolFinder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolPathTrust } from '../../domain/ports/ToolPathTrust';
import type { ToolVersions } from '../../domain/ports/ToolVersions';

/** The most of a tool's answer the office reads. */
const MAX_VERSION_OUTPUT = 4096;
/** Scripts of the command interpreter: Windows runs them only through it, and the office starts no shell. */
const NEEDS_INTERPRETER = /\.(?:cmd|bat)$/i;

/** On a Mac without the command-line tools these are stubs, and running one opens the system's install dialog. */
const MAC_DEVELOPER_TOOL_STUBS = ['/usr/bin/git', '/usr/bin/python3'];

/**
 * Asks a tool its version by running it once, at the path the finder found, with the arguments the catalogue fixes for it,
 * the time limit {@link VERSION_TIMEOUT_MS} and no shell, and only when {@link ToolPathTrust} trusts the path (an install
 * folder of the system, not the office's own). A tool that is not trusted, does not answer in time, answers with an error or
 * says something that is not a version has none: the list then shows it installed, version unknown.
 */
@Injectable()
export class ProgramToolVersions implements ToolVersions {
  constructor(
    private readonly finder: ToolFinder,
    private readonly runner: ProgramRunner,
    private readonly texts: ToolVersionTexts,
    private readonly trust: ToolPathTrust,
  ) {}

  async version(tool: CatalogueTool, command: string): Promise<string | undefined> {
    if (!tool.versionArgs) return undefined;
    const path = await this.finder.locate(command);
    if (!path || NEEDS_INTERPRETER.test(path)) return undefined;
    if (!(await this.trust.trusts(path))) return undefined;
    if (!(await this.safeToRun(path))) return undefined;
    const [output, failure] = await this.runner.runTool(path, tool.versionArgs, {
      timeoutMs: VERSION_TIMEOUT_MS,
      maxBytes: MAX_VERSION_OUTPUT,
    });
    if (failure || (output.code !== 0 && !output.truncated)) return undefined;
    const said = output.stdout.trim() || output.stderr.trim();
    return this.texts.readable(said.match(tool.versionPattern)?.[1]);
  }

  /** A stub of the Mac's developer tools is run only when `xcode-select -p` says the tools are there. */
  private async safeToRun(path: string): Promise<boolean> {
    if (this.finder.platform !== 'darwin' || !MAC_DEVELOPER_TOOL_STUBS.includes(path)) return true;
    const [output] = await this.runner.runSystem('xcode-select', ['-p'], {
      timeoutMs: VERSION_TIMEOUT_MS,
      maxBytes: MAX_VERSION_OUTPUT,
    });
    return output?.code === 0;
  }
}
