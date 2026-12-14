import { delimiter, join } from 'node:path';

type Environment = Readonly<Record<string, string | undefined>>;

/** Where Chrome, or Chromium or Edge, usually is on each system; `CUBO_CHROME` comes first when set. */
export function chromeCandidates(platform: NodeJS.Platform, env: Environment): string[] {
  const chosen = env.CUBO_CHROME ?? env.XP_OFFICE_CHROME;
  const own = chosen ? [chosen] : [];
  if (platform === 'darwin') {
    return [
      ...own,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
  }
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(
      (root): root is string => !!root,
    );
    return [
      ...own,
      ...roots.map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
      ...roots.map((root) => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ];
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const folders = (env.PATH ?? '').split(delimiter).filter(Boolean);
  return [...own, ...names.flatMap((name) => folders.map((folder) => join(folder, name)))];
}

/** The first Chrome this computer has, or undefined. */
export function findChrome(
  platform: NodeJS.Platform,
  env: Environment,
  exists: (path: string) => boolean,
): string | undefined {
  return chromeCandidates(platform, env).find(exists);
}
