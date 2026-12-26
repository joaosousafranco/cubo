import { All, Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleBuild } from '../../../domain/ports/ConsoleBuild';
import { CONSOLE_POLICY } from './console.mappers';

const NOT_FOUND = { name: 'NotFoundFailure' };
const READS = ['GET', 'HEAD'];

/**
 * Every address no other route answers. When the office serves a built console (out of dev, built beside core-api), its
 * files are served from here, and its page, which names its build and carries the console's content security policy, answers the addresses the console routes itself: GETs
 * and HEADs outside `/api/` whose last segment is not a file name. Anything else is 404 `NotFoundFailure`. It is registered
 * after every other controller.
 */
@Controller()
export class ConsoleController {
  constructor(private readonly build: ConsoleBuild) {}

  @All('{*path}')
  serve(@Req() request: Request, @Res() response: Response): void {
    const { pathname } = new URL(request.originalUrl, 'http://office');
    const folder = this.build.folder();
    const page = this.build.page();
    if (!folder || !page || !READS.includes(request.method) || pathname.startsWith('/api/')) {
      response.status(404).json(NOT_FOUND);
      return;
    }
    if (!/\.[^/]*$/.test(pathname) || pathname === '/index.html') {
      // Asked again on every load, so a reload after an update always gets the page that names the new build.
      response
        .set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy': CONSOLE_POLICY })
        .type('html')
        .send(page);
      return;
    }
    response.sendFile(pathname, { root: folder }, (error) => {
      if (error && !response.headersSent) response.status(404).json(NOT_FOUND);
    });
  }
}
