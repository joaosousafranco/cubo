import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const PACKAGES = join(process.cwd(), '..');
const SOURCES = [join(PACKAGES, 'core-api', 'src'), join(PACKAGES, 'contract', 'src')];

function sourcesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sourcesIn(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('the office never changes access itself', () => {
  const sources = SOURCES.flatMap(sourcesIn).map((path) => ({
    name: relative(PACKAGES, path),
    text: readFileSync(path, 'utf8'),
  }));

  it('finds the office’s sources', () => {
    // Assert
    expect(sources.length).toBeGreaterThan(100);
  });

  it('imports and calls no function that changes an owner or a mode', () => {
    // Act
    const changing = sources.filter(({ text }) =>
      /\b(l|f)?(chown|chmod|lchmod)(Sync)?\s*\(|\b(chown|chmod)\b[^'"`\n]*\bfrom\b/.test(text),
    );

    // Assert
    expect(changing.map(({ name }) => name)).toEqual([]);
  });

  it('names chown, chmod or the like only in the command it tells the person to type, and in the limit that refuses one', () => {
    // Act
    const naming = sources.filter(({ text }) =>
      /\b(chown|chmod|takeown|icacls|setfacl)\b/.test(text),
    );

    // Assert
    expect(naming.map(({ name }) => name)).toEqual([
      'core-api/src/domain/models/Rule.ts',
      'contract/src/kernel/FolderAccess.ts',
    ]);
  });
});
