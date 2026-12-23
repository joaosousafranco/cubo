// The marketing team's own Chrome window: the real Google Chrome installed on this Mac, at full speed, with a profile of
// its own that keeps the maintainer's sign-ins (Reddit) between runs. It is not the floor browser and not the
// maintainer's everyday Chrome profile. The profile lives outside the repository; nothing from it is ever printed.
//
//   node docs/marketing/scripts/social-browser.mjs open [url ...]   open a window (for signing in); it stays until closed
//
// Other scripts reuse the same profile through launchSocialBrowser().
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

export const PROFILE_DIR = join(homedir(), 'Library', 'Application Support', 'cubo-marketing', 'browser-profile');

export async function launchSocialBrowser({ headless = false } = {}) {
  mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });
  return chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome',
    headless,
    viewport: null,
    args: ['--start-maximized'],
  });
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
const [, , command, ...urls] = isMain ? process.argv : [];
if (command === 'open') {
  const context = await launchSocialBrowser();
  const pages = context.pages();
  const targets = urls.length > 0 ? urls : ['https://www.reddit.com/login/'];
  for (const [i, url] of targets.entries()) {
    const page = i === 0 && pages[0] ? pages[0] : await context.newPage();
    await page.goto(url);
  }
  console.log('Chrome window open. Sign in, then close the window when you are done.');
  await new Promise((resolve) => context.on('close', resolve));
} else if (command !== undefined) {
  console.error('Usage: social-browser.mjs open [url ...]');
  process.exitCode = 1;
}
