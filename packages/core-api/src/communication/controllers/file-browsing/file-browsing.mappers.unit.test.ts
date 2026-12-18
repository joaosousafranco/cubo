import { STORAGE_FALLBACK, withStorageFallback } from './file-browsing.mappers';

describe('file-browsing.mappers', () => {
  describe('#withStorageFallback', () => {
    describe('happy path', () => {
      it.each([
        [
          'after the head opens',
          '<!doctype html><html lang="en"><head><title>A</title></head></html>',
          '<!doctype html><html lang="en"><head>',
          '<title>A</title></head></html>',
        ],
        [
          'after <html> when it has no head',
          '<!DOCTYPE html><html><body>B</body></html>',
          '<!DOCTYPE html><html>',
          '<body>B</body></html>',
        ],
        [
          'after the doctype when it has neither',
          '<!doctype html><header>C</header>',
          '<!doctype html>',
          '<header>C</header>',
        ],
        ['at the start of a fragment', '<h1>D</h1>', '', '<h1>D</h1>'],
      ])(
        'puts the fallback %s, in front of the page’s own scripts',
        (_case, page, before, after) => {
          // Act
          const served = withStorageFallback(Buffer.from(page)).toString();

          // Assert
          expect(served).toBe(`${before}${STORAGE_FALLBACK}${after}`);
        },
      );

      it('keeps the page’s bytes as they are, whatever their encoding', () => {
        // Arrange
        const page = Buffer.from([...Buffer.from('<head>'), 0xe9, 0xff]);

        // Act
        const served = withStorageFallback(page);

        // Assert
        expect([...served.subarray(served.length - 2)]).toEqual([0xe9, 0xff]);
      });

      it('hands a page with no storage stores that keep their values, and leaves working storage alone', () => {
        // Arrange
        const script = STORAGE_FALLBACK.replace(/^<script>|<\/script>$/g, '');
        const throwing = {
          get: () => {
            throw new Error('SecurityError');
          },
          configurable: true,
        };
        const sandboxed = Object.defineProperties(
          {},
          { localStorage: throwing, sessionStorage: throwing },
        );
        const document = Object.defineProperty({}, 'cookie', throwing);
        const working = { localStorage: { kept: true }, sessionStorage: { kept: true } };
        const run = new Function('window', 'document', script);

        // Act
        run(sandboxed, document);
        run(working, { cookie: 'a=1' });
        const local = Reflect.get(sandboxed, 'localStorage');
        local.setItem('best', 42);
        local.setItem('name', 'Ana');
        local.removeItem('name');
        Reflect.set(document, 'cookie', 'theme=dark; path=/');

        // Assert
        expect({
          best: local.getItem('best'),
          gone: local.getItem('name'),
          length: local.length,
          key: [local.key(0), local.key(1)],
          session: Reflect.get(sandboxed, 'sessionStorage').getItem('best'),
          cookie: Reflect.get(document, 'cookie'),
          working: working.localStorage,
        }).toEqual({
          best: '42',
          gone: null,
          length: 1,
          key: ['best', null],
          session: null,
          cookie: 'theme=dark',
          working: { kept: true },
        });
        local.clear();
        expect(local.length).toBe(0);
      });
    });
  });
});
