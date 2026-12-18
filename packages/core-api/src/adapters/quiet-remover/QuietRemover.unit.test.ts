import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { QuietRemover } from './QuietRemover';

describe('QuietRemover', () => {
  describe('happy path', () => {
    it('deletes a folder and all in it', async () => {
      // Arrange
      const folder = mkdtempSync(join(tmpdir(), 'xpo-remove-'));
      mkdirSync(join(folder, 'inner'));
      writeFileSync(join(folder, 'inner', 'file.txt'), 'x');

      // Act
      await new QuietRemover().remove(folder);

      // Assert
      expect(existsSync(folder)).toBe(false);
    });
  });

  describe('error handling', () => {
    it('never fails', async () => {
      // Act
      const removing = new QuietRemover().remove('bad\u0000path');

      // Assert
      await expect(removing).resolves.toBeUndefined();
    });
  });
});
