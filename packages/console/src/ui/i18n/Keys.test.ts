import { docsEn } from './docs/DocsEn';
import { docsPt } from './docs/DocsPt';
import { en } from './en';
import { pt } from './pt';

/** The source of every module outside the tests and the dictionaries, by path. */
const sources: Record<string, string> = import.meta.glob(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!./*.ts'],
  { query: '?raw', import: 'default', eager: true },
);

/**
 * The keys the code builds from a value (`t(\`state.${state}\`)`), each as a pattern where `{a,b}` names the values the
 * template builds and `*` stands for any one part of a key. A new template key goes here, naming its values where they
 * are few; a key it covers counts as used.
 */
const BUILT_KEYS = [
  'acting.{ask,tell,go}',
  'agentTypes.manifest.view.*',
  'agentTypes.tool.*',
  'agentTypes.tool.*Hint',
  'apps.by.*',
  'apps.note.*',
  'apps.inputRefused.{tooLong,control}',
  'apps.wallStatus.*',
  'attachments.{tooMany,empty,tooLarge,tooLargeTogether}',
  'automations.round.*',
  'autonomy.{careful,balanced,autopilot}',
  'autonomy.*Hint',
  'autonomy.kinds.*',
  'bubble.{thinking,compacting,new,monitoring}',
  'card.ended.*',
  'card.for.*',
  'catchUp.outcome.*',
  'catchUp.ranges.*',
  'catchUp.title.*',
  'connections.events.outcome.*',
  'connections.hints.*',
  'connections.kinds.*',
  'connections.placeholders.*',
  'connections.signIns.*',
  'designs.exportAs.*',
  'docs.firstSteps.s*',
  'docs.sections.*.title',
  'docs.sections.*.topics.*.*',
  'docs.videos.items.*.description',
  'docs.videos.items.*.title',
  'designs.kind.*',
  'designs.viewports.*',
  'dock.*.more',
  'dock.*.none',
  'dock.*.open',
  'dock.*.tabs',
  'dock.*.title',
  'dock.tag.*',
  'drawer.access.*.*',
  'drawer.browser.source.*',
  'drawer.browser.sourceHint.*',
  'drawer.permissionOutcome.*',
  'drawer.tool.*',
  'failures.*',
  'files.{diff,file,preview,source}',
  'files.badge.*',
  'files.change.*',
  'files.newName.*',
  'floor.counters.*',
  'flow.station.*',
  'harnesses.access.*',
  'harnesses.compaction.mode.*',
  'interview.{reading,proposing}',
  'interview.signIn.*',
  'interview.skipped.fix.*',
  'interview.step.*',
  'lead.entry.*',
  'library.{registry,git}',
  'living.cue.*',
  'living.cueHint.*',
  'living.pose.*',
  'look.{skin,hair,hairStyle,shirt,accessory}',
  'models.tier.*',
  'need.{question,step,message}',
  'notebook.groups.*',
  'notebook.kinds.*',
  'palette.groups.*',
  'pairing.*',
  'palette.kind.*',
  'palette.ruleKind.*',
  'playbooks.floors.*',
  'profile.state.*',
  'review.conflictKind.*',
  'review.diff.*',
  'review.outcomes.*',
  'review.refusedHint.*',
  'review.report.checks.*',
  'review.report.nextRun.*',
  'review.report.state.*',
  'room.compactionReason.*',
  'runMode.{manual,plan,streamlined,yolo}',
  'runMode.*Hint',
  'settings.compaction.*.at',
  'settings.compaction.*.switch',
  'settings.teamworkHint.*',
  'settings.teamworkMode.*',
  'slides.{chart,diagram,object}',
  'slots.reason.*',
  'slots.why.*',
  'state.{queued,working,delivered,stopped,noTask}',
  'taskFiles.change.*',
  'tasks.filters.*',
  'toast.playbook.*',
  'proposal.{blankLines,spaces}',
  'toolProposals.{homepage,description,publisher,origin,tap}',
  'toolProposals.decided.{skipped,declined,approved,cleared}',
  'toolProposals.end.*',
  'toolProposals.state.*',
  'trackRecord.trend.*',
  'usage.buckets.*',
  'usage.historyBy.*',
  'usage.periods.*',
  'usage.previous.*',
  'usage.source.*',
  'workshops.changeTitle.*',
  'workshops.first.*',
  'workshops.hint.*',
  'workshops.new.*',
] as const;

type Tree = { readonly [key: string]: string | Tree };

/** Every key of a dictionary, dotted, plural forms included. */
function keysOf(tree: Tree, path: readonly string[] = []): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[...path, key].join('.')] : keysOf(value, [...path, key]),
  );
}

/** A key without its plural form: the one the code asks for. */
const asked = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '');

const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A built key's pattern in its parts: the text written out, and each `*` or `{a,b}` the template fills. */
const partsOf = (pattern: string) => pattern.split(/(\*|\{[^}]+\})/).filter(Boolean);

/** A built key's pattern as a regular expression: `*` is one part of a key, `{a,b}` one of the values it names. */
const builtPattern = (pattern: string) =>
  new RegExp(
    `^${partsOf(pattern)
      .map((part) => {
        if (part === '*') return '[A-Za-z0-9_-]+';
        if (part.startsWith('{'))
          return `(?:${part.slice(1, -1).split(',').map(literally).join('|')})`;
        return literally(part);
      })
      .join('')}$`,
  );

/** The template a built key comes from, as the code writes it: each `*` or `{a,b}` a `${…}`. */
const builtTemplate = (pattern: string) =>
  new RegExp(
    `\`${partsOf(pattern)
      .map((part) => (part === '*' || part.startsWith('{') ? '\\$\\{[^}]+\\}' : literally(part)))
      .join('')}\``,
  );

/** What may come before a `/` that starts a regular expression, not a division. */
const BEFORE_REGEX = new Set([...'(,=:[!&|?{};+-*%<>~^', '']);

/**
 * The source without its comments, JSDoc included, so a key named only in a comment does not count as used. Strings,
 * templates (with their `${…}`) and regular expressions stay as they are, `//` and quotes inside them included.
 */
function withoutComments(source: string): string {
  const templates: number[] = [];
  let kept = '';
  let at = 0;
  let depth = 0;
  let last = '';
  const quoted = (from: number, quote: string) => {
    let end = from + 1;
    while (end < source.length && source[end] !== quote && source[end] !== '\n')
      end += source[end] === '\\' ? 2 : 1;
    return end + 1;
  };
  const template = (from: number) => {
    let end = from + 1;
    while (end < source.length) {
      if (source[end] === '\\') end += 2;
      else if (source[end] === '`') return { end: end + 1, open: false };
      else if (source.startsWith('${', end)) return { end: end + 2, open: true };
      else end += 1;
    }
    return { end, open: false };
  };
  const expression = (from: number) => {
    let end = from + 1;
    let inClass = false;
    while (end < source.length && source[end] !== '\n') {
      const char = source[end];
      if (char === '/' && !inClass) return end + 1;
      if (char === '[') inClass = true;
      if (char === ']') inClass = false;
      end += char === '\\' ? 2 : 1;
    }
    return end;
  };
  while (at < source.length) {
    const char = source[at]!;
    let end = at + 1;
    if (source.startsWith('//', at)) {
      const line = source.indexOf('\n', at);
      at = line === -1 ? source.length : line;
      continue;
    }
    if (source.startsWith('/*', at)) {
      const close = source.indexOf('*/', at + 2);
      at = close === -1 ? source.length : close + 2;
      kept += ' ';
      continue;
    }
    if (char === "'" || char === '"') end = quoted(at, char);
    else if (char === '`' || (char === '}' && templates.at(-1) === depth)) {
      if (char === '}') templates.pop();
      const scanned = template(at);
      if (scanned.open) templates.push(depth);
      end = scanned.end;
    } else if (char === '/' && BEFORE_REGEX.has(last)) end = expression(at);
    else if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    kept += source.slice(at, end);
    if (!/\s/.test(char)) last = source[end - 1] ?? '';
    at = end;
  }
  return kept;
}

const code = Object.values(sources).map(withoutComments).join('\n');

/**
 * All that stands between a quote and the next one, in one pass over the source: a key, which holds no quote, is in it
 * exactly when the source holds it in quotes. Every quote both ends a stretch and starts the next, so an apostrophe in a
 * text never pairs with a key's own quote and hides it. One expression per key over the whole source took seconds.
 */
const betweenQuotes = (source: string) => new Set(source.split(/['"`]/).slice(1, -1));

describe('i18n keys', () => {
  it('reads keys from the code, never from its comments', () => {
    // Arrange
    const source = [
      "/** Says t('in.jsdoc'). */",
      "const url = 'https://example.com'; // t('in.line')",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the test reads, not a template
      "const path = `/${root}/*.md`; /* t('in.block') */",
      "const slashes = /\\/\\//g.test(text) ? t('kept.after.regex') : 1 / 2; // t('after.division')",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the test reads, not a template
      "const nested = `a${`b${c}`}d`; // t('after.template')",
    ].join('\n');

    // Act
    const stripped = withoutComments(source);

    // Assert
    expect(stripped).toBe(
      [
        ' ',
        "const url = 'https://example.com'; ",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the test reads, not a template
        'const path = `/${root}/*.md`;  ',
        "const slashes = /\\/\\//g.test(text) ? t('kept.after.regex') : 1 / 2; ",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the test reads, not a template
        'const nested = `a${`b${c}`}d`; ',
      ].join('\n'),
    );
  });

  it('names the values a built key takes, or any part of a key with `*`', () => {
    // Act
    const matched = {
      named: ['files.diff', 'files.title'].filter((key) =>
        builtPattern('files.{diff,file}').test(key),
      ),
      any: ['dock.files.title', 'dock.title'].filter((key) =>
        builtPattern('dock.*.title').test(key),
      ),
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the test reads, not a template
      template: builtTemplate('files.{diff,file}').test('t(`files.${mode}`)'),
    };

    // Assert
    expect(matched).toEqual({ named: ['files.diff'], any: ['dock.files.title'], template: true });
  });

  it('finds a key in any quotes, even after an apostrophe in a text', () => {
    // Arrange
    const source = `<p>Don't</p>; t('a.single'); t("a.double"); t(\`a.template\`); a.bare`;

    // Act
    const found = ['a.single', 'a.double', 'a.template', 'a.bare', 'a.sing'].filter((key) =>
      betweenQuotes(source).has(key),
    );

    // Assert
    expect(found).toEqual(['a.single', 'a.double', 'a.template']);
  });

  it('gives English and Portuguese the same keys', () => {
    // Arrange
    const english = new Set(keysOf({ ...en, docs: docsEn }));
    const portuguese = new Set(keysOf({ ...pt, docs: docsPt }));

    // Act
    const differ = {
      onlyEnglish: [...english].filter((key) => !portuguese.has(key)),
      onlyPortuguese: [...portuguese].filter((key) => !english.has(key)),
    };

    // Assert
    expect(differ).toEqual({ onlyEnglish: [], onlyPortuguese: [] });
  });

  it('uses every key somewhere in the code: written out, or built from a listed pattern', () => {
    // Arrange
    const keys = [
      ...new Set(
        [...keysOf({ ...en, docs: docsEn }), ...keysOf({ ...pt, docs: docsPt })].map(asked),
      ),
    ];
    const built = BUILT_KEYS.map(builtPattern);
    const quoted = betweenQuotes(code);

    // Act
    const unused = keys.filter(
      (key) => !quoted.has(key) && !built.some((pattern) => pattern.test(key)),
    );

    // Assert
    expect(unused).toEqual([]);
  });

  it('lists only built keys the code still builds', () => {
    // Act
    const stale = BUILT_KEYS.filter((pattern) => !builtTemplate(pattern).test(code));

    // Assert
    expect(stale).toEqual([]);
  });
});
