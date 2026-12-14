import { chmodSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// node-pty starts shells on macOS through its spawn-helper program, but its published package loses the program's
// execute permission, so every terminal fails with "posix_spawnp failed". Give the permission back after install.
if (process.platform === 'darwin') {
  const root = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
  for (const folder of ['prebuilds/darwin-arm64', 'prebuilds/darwin-x64', 'build/Release']) {
    const helper = join(root, folder, 'spawn-helper');
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}
