import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const PACKAGES = join(__dirname, '..', '..');
const TSC = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');

/**
 * The desktop app runs the office's built server, as it ships: the shared contract and the core API compiled to
 * JavaScript. Built once before the tests that start it; Nest's dependency injection needs the decorator metadata only
 * the TypeScript compiler writes.
 */
export default function setup(): void {
  for (const project of ['contract', 'core-api']) {
    execFileSync(process.execPath, [TSC, '-p', join(PACKAGES, project, 'tsconfig.build.json')], {
      stdio: 'inherit',
    });
  }
}
