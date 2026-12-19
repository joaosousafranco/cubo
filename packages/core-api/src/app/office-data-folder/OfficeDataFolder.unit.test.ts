import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import type { ConfigService } from '@nestjs/config';
import { OfficeDataFolder } from './OfficeDataFolder';

const ROOT = join('home', 'ana', '.cubo');
const folder = new OfficeDataFolder(mock<ConfigService>({ get: () => ({ CUBO_DATA_DIR: ROOT }) }));

describe('OfficeDataFolder', () => {
  describe('happy path', () => {
    it('keeps each floor’s things in its own folder, and those of every floor in the global one', () => {
      // Act
      const paths = [
        folder.path('settings.json'),
        folder.floorPath('floor-1', 'scripts', 'db-report.mjs'),
        folder.globalPath('scripts'),
      ];

      // Assert
      expect(paths).toEqual([
        join(ROOT, 'settings.json'),
        join(ROOT, 'floors', 'floor-1', 'scripts', 'db-report.mjs'),
        join(ROOT, 'global', 'scripts'),
      ]);
    });
  });
});
