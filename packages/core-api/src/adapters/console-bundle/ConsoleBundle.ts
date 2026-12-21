import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../app/office-configuration.service';
import { ConsoleBuild } from '../../domain/ports/ConsoleBuild';

/** How many hex digits of the page's hash name a build. */
const ID_LENGTH = 16;

/** Where the page names its build: the console reads it to know which build it loaded. */
const BUILD_META = 'cubo-build';

type Served = { readonly folder: string; readonly page: string; readonly id: string };

/**
 * The console's build beside core-api (`packages/console/dist`), served out of dev only: in dev the dev server serves the
 * console, so there is no build to name. A build is named by a hash of its page: every build names its scripts and styles
 * anew in it, so the hash changes with each build and only then. The build is read once, the first time it is asked for.
 */
@Injectable()
export class ConsoleBundle extends ConsoleBuild {
  private served?: { readonly build: Served | undefined };

  constructor(private readonly config: ConfigService) {
    super();
  }

  id(): string | undefined {
    return this.build()?.id;
  }

  folder(): string | undefined {
    return this.build()?.folder;
  }

  page(): string | undefined {
    return this.build()?.page;
  }

  private build(): Served | undefined {
    this.served ??= { build: this.read() };
    return this.served.build;
  }

  private read(): Served | undefined {
    const { CUBO_DEV } = this.config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    const folder = this.consoleFolder();
    const file = join(folder, 'index.html');
    if (CUBO_DEV || !existsSync(file)) return undefined;
    const html = readFileSync(file, 'utf8');
    const id = createHash('sha256').update(html).digest('hex').slice(0, ID_LENGTH);
    const meta = `<meta name="${BUILD_META}" content="${id}" />`;
    const page = html.includes('</head>') ? html.replace('</head>', `${meta}</head>`) : meta + html;
    return { folder, page, id };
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
