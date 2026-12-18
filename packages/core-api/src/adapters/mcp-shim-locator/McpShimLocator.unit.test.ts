import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { NodeRuntime } from '../node-runtime/NodeRuntime';
import { McpShimLocator } from './McpShimLocator';

const runtime = mock<NodeRuntime>({ command: '/usr/bin/node', env: { ELECTRON_RUN_AS_NODE: '1' } });

const locatorIn = (folder: string) =>
  new (class extends McpShimLocator {
    protected override readonly folder = folder;
  })(runtime);

describe('McpShimLocator', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'cubo-shim-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  describe('happy path', () => {
    it('runs the built shim beside the office’s entry point', async () => {
      // Arrange
      await writeFile(join(folder, 'mcp-shim.js'), '');
      await writeFile(join(folder, 'mcp-shim.ts'), '');

      // Act
      const shim = locatorIn(folder).shim();

      // Assert
      expect(shim).toEqual({
        command: '/usr/bin/node',
        args: [join(folder, 'mcp-shim.js')],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      });
    });

    it('runs the shim’s source through tsx in development', async () => {
      // Arrange
      await writeFile(join(folder, 'mcp-shim.ts'), '');

      // Act
      const shim = locatorIn(folder).shim();

      // Assert
      expect(shim).toEqual({
        command: '/usr/bin/node',
        args: ['--import', pathToFileURL(require.resolve('tsx')).href, join(folder, 'mcp-shim.ts')],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      });
    });

    it('finds the office’s own shim source when given nothing', () => {
      // Arrange
      const locator = new McpShimLocator(runtime);

      // Act
      const shim = locator.shim();

      // Assert
      expect(shim?.args.at(-1)).toBe(join(__dirname, '..', '..', 'mcp-shim.ts'));
    });
  });

  describe('error handling', () => {
    it('gives no shim when there is none', () => {
      // Act
      const shim = locatorIn(folder).shim();

      // Assert
      expect(shim).toBeUndefined();
    });
  });
});
