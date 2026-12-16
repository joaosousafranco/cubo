import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeFolderInspector } from './NodeFolderInspector';
import { NodeMachine } from './NodeMachine';
import { RandomIds } from './RandomIds';
import { SystemClock } from './SystemClock';

const asRoot = process.getuid?.() === 0;

describe('system adapters', () => {
  it('tells the time as an ISO timestamp', () => {
    expect(new SystemClock().now()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('knows this computer’s cores, memory and load', () => {
    // Act
    const info = new NodeMachine().info();

    // Assert
    expect(info).toEqual({
      cores: expect.any(Number),
      memoryBytes: expect.any(Number),
      load: expect.any(Number),
    });
  });

  it('makes unique ids', () => {
    const ids = new RandomIds();

    expect(ids.newId()).not.toBe(ids.newId());
  });

  it('knows folders from files and missing paths', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'cubo-'));
    await writeFile(join(folder, 'file.txt'), 'x');
    const inspector = new NodeFolderInspector();

    const results = await Promise.all([
      inspector.access(folder),
      inspector.access(join(folder, 'file.txt')),
      inspector.access(join(folder, 'missing')),
    ]);

    expect(results).toEqual(['full', 'missing', 'missing']);
    await rm(folder, { recursive: true });
  });

  it('tells the system it gives fixes for', () => {
    // Act
    const systems = [new NodeFolderInspector('git', 'win32'), new NodeFolderInspector('git', 'darwin')].map(
      (inspector) => inspector.system,
    );

    // Assert
    expect(systems).toEqual(['windows', 'mac']);
  });

  it.skipIf(asRoot || process.platform === 'win32')(
    'knows a folder the account may only read, and one it may not open or reach',
    async () => {
      // Arrange
      const folder = await mkdtemp(join(tmpdir(), 'cubo-'));
      await mkdir(join(folder, 'read-only'));
      await mkdir(join(folder, 'closed', 'inside'), { recursive: true });
      await chmod(join(folder, 'read-only'), 0o555);
      await chmod(join(folder, 'closed'), 0o000);
      const inspector = new NodeFolderInspector();

      // Act
      const results = await Promise.all([
        inspector.access(join(folder, 'read-only')),
        inspector.access(join(folder, 'closed')),
        inspector.access(join(folder, 'closed', 'inside')),
      ]);

      // Assert
      await chmod(join(folder, 'closed'), 0o755);
      await chmod(join(folder, 'read-only'), 0o755);
      await rm(folder, { recursive: true });
      expect(results).toEqual(['readOnly', 'unreadable', 'unreadable']);
    },
  );
});
