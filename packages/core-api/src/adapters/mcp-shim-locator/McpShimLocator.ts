import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Injectable } from '@nestjs/common';

import type { ToolShim } from '../acp-tool-servers/ACPToolServers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NodeRuntime } from '../node-runtime/NodeRuntime';

/**
 * Where the stdio bridge to the office's tools is: the built script beside the office's own (`dist/src/mcp-shim.js`), or
 * its source through tsx in development; none when neither is there.
 */
@Injectable()
export class McpShimLocator {
  /** The folder of the office's entry point, two folders above this one. */
  protected readonly folder: string = join(__dirname, '..', '..');

  constructor(private readonly runtime: NodeRuntime) {}

  shim(): ToolShim | undefined {
    const { command, env } = this.runtime;
    const built = join(this.folder, 'mcp-shim.js');
    if (existsSync(built)) return { command, args: [built], env };
    const source = join(this.folder, 'mcp-shim.ts');
    if (!existsSync(source)) return undefined;
    return { command, args: ['--import', pathToFileURL(require.resolve('tsx')).href, source], env };
  }
}
