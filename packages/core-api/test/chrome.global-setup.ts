import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ChromeLocations } from '../src/adapters/chrome-locations/ChromeLocations';
import { ChromeProcess } from '../src/adapters/chrome-process/ChromeProcess';
import { ProfileHolders } from '../src/adapters/chrome-process/ProfileHolders';
import { NodeProcesses } from '../src/adapters/node-processes/NodeProcesses';

// The first Chrome a machine starts is slow (on a fresh CI runner it took 14 s, against 0.1 s for every
// later one), and the file that runs first would pay for it inside its 10 s hook. Start one Chrome and
// stop it, with the flags the suites use, before any file runs: every file then meets a warm Chrome.
export default async function warmChrome(): Promise<void> {
  const path = new ChromeLocations().find();
  if (!path) return;
  const profile = mkdtempSync(join(tmpdir(), 'xpo-chrome-warm-'));
  const [launch] = await new ChromeProcess(new ProfileHolders(new NodeProcesses())).launch(
    path,
    profile,
  );
  if (launch) {
    launch.stop();
    await launch.exited;
  }
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
}
