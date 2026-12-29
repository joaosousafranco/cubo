/** `@jsfsi-core/ts-crossplatform`'s one file, which carries its own copy of zod. */
const LIBRARY = /[\\/]@jsfsi-core[\\/]ts-crossplatform[\\/]dist[\\/]index\.mjs$/;
/** The schemas it builds as it loads: each call keeps zod in the bundle even when nothing imports it. */
const SCHEMAS = ['EmptyResponse', 'optionalCoercedNumber', 'PageQuery'];

/** What the build gives each hook as `this`. */
type HookContext = { error(message: string): never };

/**
 * Lets the build drop the library's unused schemas, and with them a second copy of zod: each one is
 * wrapped in a call marked pure, so it stays only when something imports it.
 */
export class PureLibrarySchemas {
  readonly name = 'pure-library-schemas';
  readonly apply = 'build';
  readonly transform = this.transformHook();
  readonly buildEnd = this.buildEndHook();
  private seen = false;

  // The build calls a hook with its own context as `this`, so each one reaches this class by closure.
  private transformHook() {
    const mark = (context: HookContext, code: string, id: string) => this.mark(context, code, id);
    return function (this: HookContext, code: string, id: string) {
      return mark(this, code, id);
    };
  }

  private buildEndHook() {
    const check = (context: HookContext) => this.checkSeen(context);
    return function (this: HookContext, error?: Error) {
      // A build that already failed keeps its own error.
      if (!error) check(this);
    };
  }

  private mark(context: HookContext, code: string, id: string) {
    if (!LIBRARY.test(id)) return undefined;
    this.seen = true;
    let marked = code;
    for (const schema of SCHEMAS) {
      const statement = new RegExp(`^var ${schema} = ([\\s\\S]*?);$`, 'm');
      if (!statement.test(marked))
        context.error(`${schema} is not in ${id}: has @jsfsi-core/ts-crossplatform changed?`);
      marked = marked.replace(statement, `var ${schema} = /* @__PURE__ */ (() => $1)();`);
    }
    return { code: marked, map: null };
  }

  /** A file that moved would pass unmarked, and the second copy of zod would be back. */
  private checkSeen(context: HookContext) {
    if (!this.seen)
      context.error(
        '@jsfsi-core/ts-crossplatform/dist/index.mjs was never loaded: has the library moved its file?',
      );
  }
}
