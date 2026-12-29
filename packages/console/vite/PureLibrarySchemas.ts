/** `@jsfsi-core/ts-crossplatform`'s one file, which carries its own copy of zod. */
const LIBRARY = /[\\/]@jsfsi-core[\\/]ts-crossplatform[\\/]dist[\\/]index\.mjs$/;
/** The schemas it builds as it loads: each call keeps zod in the bundle even when nothing imports it. */
const SCHEMAS = ['EmptyResponse', 'optionalCoercedNumber', 'PageQuery'];

/**
 * Lets the build drop the library's unused schemas, and with them a second copy of zod: each one is
 * wrapped in a call marked pure, so it stays only when something imports it.
 */
export class PureLibrarySchemas {
  readonly name = 'pure-library-schemas';
  readonly apply = 'build';

  transform(this: { error(message: string): never }, code: string, id: string) {
    if (!LIBRARY.test(id)) return undefined;
    let marked = code;
    for (const schema of SCHEMAS) {
      const statement = new RegExp(`^var ${schema} = ([\\s\\S]*?);$`, 'm');
      if (!statement.test(marked))
        this.error(`${schema} is not in ${id}: has @jsfsi-core/ts-crossplatform changed?`);
      marked = marked.replace(statement, `var ${schema} = /* @__PURE__ */ (() => $1)();`);
    }
    return { code: marked, map: null };
  }
}
