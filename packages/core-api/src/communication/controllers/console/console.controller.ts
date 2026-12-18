import { existsSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { All, Controller, Req, Res } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../../app/office-configuration.service';

const NOT_FOUND = { name: 'NotFoundFailure' };
const READS = ['GET', 'HEAD'];

/**
 * Every address no other route answers. Out of dev, when the console's build sits beside core-api
 * (`packages/console/dist`), its files are served from here and the page answers the addresses the console routes itself:
 * GETs and HEADs outside `/api/` whose last segment is not a file name. Anything else is 404 `NotFoundFailure`. It is registered
 * after every other controller.
 */
@Controller()
export class ConsoleController {
  private readonly root: string | undefined;

  constructor(config: ConfigService) {
    const { CUBO_DEV } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    const root = this.consoleFolder();
    this.root = !CUBO_DEV && existsSync(join(root, 'index.html')) ? root : undefined;
  }

  @All('{*path}')
  serve(@Req() request: Request, @Res() response: Response): void {
    const { pathname } = new URL(request.originalUrl, 'http://office');
    if (!this.root || !READS.includes(request.method) || pathname.startsWith('/api/')) {
      response.status(404).json(NOT_FOUND);
      return;
    }
    const file = /\.[^/]*$/.test(pathname) ? pathname : 'index.html';
    response.sendFile(file, { root: this.root }, (error) => {
      if (error && !response.headersSent) response.status(404).json(NOT_FOUND);
    });
  }

  /** The console's build output: `<core-api>/../console/dist`, core-api being the nearest folder with a package.json. */
  protected consoleFolder(): string {
    const parts = __dirname.split(sep);
    const ancestors = parts.map((_, index) => parts.slice(0, parts.length - index).join(sep));
    const [coreApi] = [
      ...ancestors.filter((folder) => existsSync(join(folder, 'package.json'))),
      __dirname,
    ];
    return join(dirname(coreApi!), 'console', 'dist');
  }
}
