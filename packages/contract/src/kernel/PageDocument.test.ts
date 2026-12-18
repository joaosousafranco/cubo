import { PAGE_POLICY, PageDocument } from './PageDocument';

describe('PageDocument', () => {
  const pageDocument = new PageDocument();

  const META = `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`;

  describe('of', () => {
    it('puts the policy first in the head', () => {
      // Act
      const page = pageDocument.of('<html><head lang="en"><script>x()</script></head></html>');

      // Assert
      expect(page).toBe(`<html><head lang="en">${META}<script>x()</script></head></html>`);
    });

    it('adds a head inside the html element when there is none', () => {
      // Act
      const page = pageDocument.of('<html lang="en"><body>hi</body></html>');

      // Assert
      expect(page).toBe(`<html lang="en"><head>${META}</head><body>hi</body></html>`);
    });

    it('adds a head after the doctype of a fragment', () => {
      // Act
      const page = pageDocument.of('<!doctype html><p>hi</p>');

      // Assert
      expect(page).toBe(`<!doctype html><head>${META}</head><p>hi</p>`);
    });

    it('adds a head before a bare fragment', () => {
      // Act
      const page = pageDocument.of('<p>hi</p>');

      // Assert
      expect(page).toBe(`<head>${META}</head><p>hi</p>`);
    });
  });
});
