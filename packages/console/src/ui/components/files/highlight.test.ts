import { highlight, MAX_HIGHLIGHT_CHARS } from './highlight';

describe('highlight', () => {
  it('marks up the text in its language, escaped', () => {
    // Act
    const html = highlight('const a = "<b>";', 'typescript');

    // Assert
    expect(html).toBe(
      '<span class="hljs-keyword">const</span> a = <span class="hljs-string">&quot;&lt;b&gt;&quot;</span>;',
    );
  });

  it.each([
    ['no language', 'x', undefined],
    ['a language it does not know', 'x', 'cobol'],
    ['a text too large', 'x'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'typescript'],
  ])('leaves the text plain for %s', (_, text, language) => {
    // Act
    const html = highlight(text, language);

    // Assert
    expect(html).toBeUndefined();
  });
});
