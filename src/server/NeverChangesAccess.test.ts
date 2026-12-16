import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SOURCE = join(process.cwd(), 'src');

function sourcesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sourcesIn(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('the office never changes access itself', () => {
  const sources = sourcesIn(SOURCE).map((path) => ({ name: relative(SOURCE, path), text: readFileSync(path, 'utf8') }));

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

  it('names chown, chmod or the like only in the command it tells the person to type', () => {
    // Act
    const naming = sources.filter(({ text }) => /\b(chown|chmod|takeown|icacls|setfacl)\b/.test(text));

    // Assert
    expect(naming.map(({ name }) => name)).toEqual(['shared/kernel/FolderAccess.ts']);
  });
});
