import { TestModels } from '../../../test/TestModels';
import { BLANK_PAGE } from './Browser';

const models = new TestModels();

describe('Browser', () => {
  describe('addressOf', () => {
    it.each([
      ['', BLANK_PAGE],
      ['  https://example.com/a ', 'https://example.com/a'],
      ['about:blank', 'about:blank'],
      ['file:///tmp/a.html', 'file:///tmp/a.html'],
      ['localhost:3000', 'http://localhost:3000'],
      ['localhost:3000/login', 'http://localhost:3000/login'],
      ['127.0.0.1', 'http://127.0.0.1'],
      ['192.168.1.4:8080', 'http://192.168.1.4:8080'],
      ['example.com', 'https://example.com'],
      ['docs.example.co.uk/guide', 'https://docs.example.co.uk/guide'],
      ['how to center a div', 'https://duckduckgo.com/?q=how%20to%20center%20a%20div'],
      ['vitest', 'https://duckduckgo.com/?q=vitest'],
    ])('takes %j to %s', (typed, url) => {
      // Act
      const address = models.browser.addressOf(typed);

      // Assert
      expect(address).toBe(url);
    });
  });
});
