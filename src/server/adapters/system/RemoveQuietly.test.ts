import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { removeQuietly } from './RemoveQuietly';

describe('removeQuietly', () => {
  it('deletes a folder and all in it', async () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'xpo-remove-'));
    mkdirSync(join(folder, 'inner'));
    writeFileSync(join(folder, 'inner', 'file.txt'), 'x');

    // Act
    await removeQuietly(folder);

    // Assert
    expect(existsSync(folder)).toBe(false);
  });

  it('never fails', async () => {
    // Act
    const removing = removeQuietly('bad\u0000path');

    // Assert
    await expect(removing).resolves.toBeUndefined();
  });
});
