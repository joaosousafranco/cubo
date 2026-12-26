import { DOCS_MEDIA_URL } from './DocsMedia';

describe('DOCS_MEDIA_URL', () => {
  it('is a folder of the project’s repository on GitHub, with no trailing slash', () => {
    // Assert
    expect(DOCS_MEDIA_URL).toBe(
      'https://raw.githubusercontent.com/joaosousafranco/cubo/main/docs/videos/media',
    );
  });
});
