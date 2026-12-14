import { foldersOf, formatSize, kindOf, languageOf, splitPath } from './FileKinds';

describe('FileKinds', () => {
  it.each([
    ['docs/logo.PNG', 'image'],
    ['demo.mp4', 'video'],
    ['theme.mp3', 'audio'],
    ['report.pdf', 'pdf'],
    ['deck.pptx', 'slides'],
    ['site/index.html', 'html'],
    ['src/app.ts', 'text'],
    ['Makefile', 'text'],
  ])('shows %s as %s', (path, kind) => {
    // Act
    const shown = kindOf(path);

    // Assert
    expect(shown).toBe(kind);
  });

  it.each([
    ['src/app.tsx', 'typescript'],
    ['Dockerfile', 'dockerfile'],
    ['Dockerfile.dev', 'dockerfile'],
    ['build/Makefile', 'makefile'],
    ['notes.txt', undefined],
    ['LICENSE', undefined],
  ])('highlights %s in %s', (path, language) => {
    // Act
    const found = languageOf(path);

    // Assert
    expect(found).toBe(language);
  });

  it('splits a path into its name and folder', () => {
    // Act
    const split = [splitPath('src/web/app.ts'), splitPath('README.md')];

    // Assert
    expect(split).toEqual([
      { name: 'app.ts', folder: 'src/web' },
      { name: 'README.md', folder: '' },
    ]);
  });

  it('knows every folder that holds a path', () => {
    // Act
    const folders = foldersOf(['src/web/app.ts', 'src/server/main.ts', 'README.md']);

    // Assert
    expect([...folders]).toEqual(['src', 'src/web', 'src/server']);
  });

  it.each([
    [512, '512 B'],
    [2048, '2.0 KB'],
    [3 * 1024 * 1024, '3.0 MB'],
  ])('writes %s bytes as %s', (bytes, text) => {
    // Act
    const size = formatSize(bytes);

    // Assert
    expect(size).toBe(text);
  });
});
