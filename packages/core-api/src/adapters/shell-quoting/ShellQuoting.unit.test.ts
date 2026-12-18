import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

describe('the access fix, read by a real shell', () => {
  const hostile = [
    '/srv/a b; touch pwned',
    '/srv/$(touch pwned)',
    '/srv/`touch pwned`',
    "/srv/'; touch pwned; '",
    '/srv/!!/back\\slash/*/?',
    '/srv/ação ✓',
    "/srv/'''",
  ];

  it.skipIf(process.platform === 'win32')(
    'reads each quoted path back as that one word and runs nothing in it',
    () => {
      // Arrange
      const cwd = mkdtempSync(join(tmpdir(), 'xp-quote-'));

      // Act
      const words = hostile.map((path) =>
        execFileSync('sh', ['-c', `printf %s ${models.folderAccess.shellQuoted(path)}`], {
          cwd,
        }).toString(),
      );

      // Assert
      expect(words).toEqual(hostile);
      expect(readdirSync(cwd)).toEqual([]);
      rmSync(cwd, { recursive: true, force: true });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'gives the command as one word per path, in both of its parts, with sudo, chown and chmod unquoted',
    () => {
      // Arrange
      const command = models.folderAccess
        .accessFixFor('linux', hostile)
        ?.replace(/^sudo chown -R "\$USER" /, 'printf "%s\\n" ')
        .replace(' && sudo chmod -R u+rwX ', ' && printf "%s\\n" ');
      const cwd = mkdtempSync(join(tmpdir(), 'xp-quote-'));

      // Act
      const lines = execFileSync('sh', ['-c', command ?? 'false'], { cwd })
        .toString()
        .trimEnd()
        .split('\n');

      // Assert
      expect(lines).toEqual([...hostile, ...hostile]);
      expect(readdirSync(cwd)).toEqual([]);
      rmSync(cwd, { recursive: true, force: true });
    },
  );
});
