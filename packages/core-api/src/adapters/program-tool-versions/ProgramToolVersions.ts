// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolVersionTexts, VERSION_TIMEOUT_MS } from '@cubo/contract/kernel/ToolsForScripts';
import { Injectable } from '@nestjs/common';

import type { CatalogueTool } from '../../domain/models/ToolCatalogue';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramRunner } from '../../domain/ports/ProgramRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolFinder } from '../../domain/ports/ToolFinder';
import type { ToolVersions } from '../../domain/ports/ToolVersions';

/** The most of a tool's answer the office reads. */
const MAX_VERSION_OUTPUT = 4096;
/** Scripts of the command interpreter: Windows runs them only through it, and the office starts no shell. */
const NEEDS_INTERPRETER = /\.(?:cmd|bat)$/i;

/**
 * Asks a tool its version by running it once, at the path the finder found, with the arguments the catalogue fixes for it,
 * the time limit {@link VERSION_TIMEOUT_MS} and no shell. A tool that does not answer in time, answers with an error or
 * says something that is not a version has none: the list then shows it installed, version unknown.
 */
@Injectable()
export class ProgramToolVersions implements ToolVersions {
  constructor(
    private readonly finder: ToolFinder,
    private readonly runner: ProgramRunner,
    private readonly texts: ToolVersionTexts,
  ) {}

  async version(tool: CatalogueTool, command: string): Promise<string | undefined> {
    if (!tool.versionArgs) return undefined;
    const path = await this.finder.locate(command);
    if (!path || NEEDS_INTERPRETER.test(path)) return undefined;
    const [output, failure] = await this.runner.runTool(path, tool.versionArgs, {
      timeoutMs: VERSION_TIMEOUT_MS,
      maxBytes: MAX_VERSION_OUTPUT,
    });
    if (failure || output.code !== 0) return undefined;
    const said = output.stdout.trim() || output.stderr.trim();
    return this.texts.readable(said.match(tool.versionPattern)?.[1]);
  }
}
