import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { PureLibrarySchemas } from './PureLibrarySchemas';

const LIBRARY = '/repo/node_modules/@jsfsi-core/ts-crossplatform/dist/index.mjs';
const SCHEMAS = [
  'var EmptyResponse = _void();',
  'var optionalCoercedNumber = union([number(), string()]).optional();',
  'var PageQuery = object({',
  '\tpage: optionalCoercedNumber',
  '});',
].join('\n');

const transform = (code: string, id: string) =>
  new PureLibrarySchemas().transform.call(
    {
      error: (message: string): never => {
        throw new Error(message);
      },
    },
    code,
    id,
  );

describe('PureLibrarySchemas', () => {
  it('marks the schemas the library builds on load as droppable when unused', () => {
    // Arrange
    const code = `var before = 1;\n${SCHEMAS}\nvar after = 2;`;

    // Act
    const result = transform(code, LIBRARY);

    // Assert
    expect(result?.code).toBe(
      [
        'var before = 1;',
        'var EmptyResponse = /* @__PURE__ */ (() => _void())();',
        'var optionalCoercedNumber = /* @__PURE__ */ (() => union([number(), string()]).optional())();',
        'var PageQuery = /* @__PURE__ */ (() => object({',
        '\tpage: optionalCoercedNumber',
        '}))();',
        'var after = 2;',
      ].join('\n'),
    );
  });

  it('leaves every other module alone', () => {
    // Act
    const result = transform(SCHEMAS, '/repo/node_modules/zod/v4/classic/schemas.js');

    // Assert
    expect(result).toBeUndefined();
  });

  it('fails the build when the library no longer has one of the schemas', () => {
    // Arrange
    const code = SCHEMAS.replace('var EmptyResponse', 'var Renamed');

    // Act
    const act = () => transform(code, LIBRARY);

    // Assert
    expect(act).toThrow('EmptyResponse');
  });

  it('matches the installed library', () => {
    // Arrange
    const require = createRequire(join(import.meta.dirname, 'PureLibrarySchemas.test.ts'));
    const path = require
      .resolve('@jsfsi-core/ts-crossplatform')
      .replace(/index\.cjs$/, 'index.mjs');

    // Act
    const result = transform(readFileSync(path, 'utf8'), path.replaceAll('\\', '/'));

    // Assert
    expect(result?.code.match(/@__PURE__ \*\/ \(\(\) => (_void|union|object)\(/g)).toHaveLength(3);
  });
});
