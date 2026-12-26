import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestModels } from '../../../test/TestModels';

import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { GitCommand } from '../git-command/GitCommand';
import { NodeFolderInspector } from '../node-folder-inspector/NodeFolderInspector';
import { NodeMachine } from '../node-machine/NodeMachine';
import { RandomIds } from '../random-ids/RandomIds';
import { SystemClock } from '../system-clock/SystemClock';

const models = new TestModels();

const asRoot = process.getuid?.() === 0;

class InspectorOn extends NodeFolderInspector {
  constructor(protected override readonly platform: NodeJS.Platform) {
    super(new GitCommand(), new FileSystemErrors(), models.accessRefusalCheck, models.folderAccess);
  }
}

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

  it('lists the addresses of every interface that has any', () => {
    // Arrange
    const info = (address: string) => ({
      address,
      netmask: '255.0.0.0',
      family: 'IPv4' as const,
      mac: '00:00:00:00:00:00',
      internal: true,
      cidr: `${address}/8`,
    });
    class TwoInterfaces extends NodeMachine {
      protected override interfaces() {
        return { lo: [info('127.0.0.1'), info('127.0.0.2')], down: undefined };
      }
    }

    // Act
    const addresses = new TwoInterfaces().addresses();

    // Assert
    expect(addresses.slice(0, 2)).toEqual(['127.0.0.1', '127.0.0.2']);
  });

  it('knows the addresses of this computer’s interfaces, loopback included', () => {
    // Act
    const addresses = new NodeMachine().addresses();

    // Assert
    expect(addresses).toContain('127.0.0.1');
    expect(addresses).toContain(`${hostname().toLowerCase()}.local`);
  });

  it('makes unique ids', () => {
    const ids = new RandomIds();

    expect(ids.newId()).not.toBe(ids.newId());
  });

  it('knows folders from files and missing paths', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'cubo-'));
    await writeFile(join(folder, 'file.txt'), 'x');
    const inspector = new NodeFolderInspector(
      new GitCommand(),
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    );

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
    const systems = [new InspectorOn('win32'), new InspectorOn('darwin')].map(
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
      const inspector = new NodeFolderInspector(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
      );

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
