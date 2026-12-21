import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { Injectable } from '@nestjs/common';

import { ConsoleBuild } from '../../domain/ports/ConsoleBuild';

/** How many hex digits of the page's hash name a build. */
const ID_LENGTH = 16;

/**
 * The console's build beside core-api (`packages/console/dist`), named by a hash of its page: every build names its
 * scripts and styles anew in it, so the hash changes with each build and only then.
 */
@Injectable()
export class ConsoleBundle extends ConsoleBuild {
  private built?: { readonly id: string | undefined };

  id(): string | undefined {
    this.built ??= { id: this.read() };
    return this.built.id;
  }

  private read(): string | undefined {
    const page = join(this.consoleFolder(), 'index.html');
    if (!existsSync(page)) return undefined;
    return createHash('sha256').update(readFileSync(page)).digest('hex').slice(0, ID_LENGTH);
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
