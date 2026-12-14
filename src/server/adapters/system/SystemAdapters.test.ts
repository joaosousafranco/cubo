import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeFolderInspector } from './NodeFolderInspector';
import { NodeMachine } from './NodeMachine';
import { RandomIds } from './RandomIds';
import { SystemClock } from './SystemClock';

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
      inspector.isDirectory(folder),
      inspector.isDirectory(join(folder, 'file.txt')),
      inspector.isDirectory(join(folder, 'missing')),
    ]);

    expect(results).toEqual([true, false, false]);
    await rm(folder, { recursive: true });
  });
});
