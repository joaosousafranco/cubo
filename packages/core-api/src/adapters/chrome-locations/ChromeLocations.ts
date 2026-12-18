import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { Injectable } from '@nestjs/common';

/** Where Chrome, or Chromium or Edge, usually is on each system; `CUBO_CHROME` comes first when set. */
@Injectable()
export class ChromeLocations {
  protected readonly platform: NodeJS.Platform = process.platform;
  protected readonly environment: Readonly<Record<string, string | undefined>> = process.env;

  /** The first Chrome this computer has, or undefined. */
  find(): string | undefined {
    return this.candidates().find((path) => this.exists(path));
  }

  candidates(): string[] {
    const env = this.environment;
    const chosen = env.CUBO_CHROME ?? env.XP_OFFICE_CHROME;
    const own = chosen ? [chosen] : [];
    if (this.platform === 'darwin') {
      return [
        ...own,
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      ];
    }
    if (this.platform === 'win32') {
      const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(
        (root): root is string => !!root,
      );
      return [
        ...own,
        ...roots.map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
        ...roots.map((root) => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
      ];
    }
    const names = [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge',
    ];
    const folders = (env.PATH ?? '').split(delimiter).filter(Boolean);
    return [...own, ...names.flatMap((name) => folders.map((folder) => join(folder, name)))];
  }

  protected exists(path: string): boolean {
    return existsSync(path);
  }
}
