import { en } from './en';
import { pt } from './pt';

/** The source of every module outside the tests and the dictionaries, by path. */
const sources: Record<string, string> = import.meta.glob(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!./*.ts'],
  { query: '?raw', import: 'default', eager: true },
);

/**
 * The keys the code builds from a value (`t(\`state.${state}\`)`), each as a pattern where `*` stands for one part of a
 * key. A new template key goes here; a key it covers counts as used.
 */
const BUILT_KEYS = [
  'acting.*',
  'agentTypes.manifest.view.*',
  'agentTypes.tool.*',
  'agentTypes.tool.*Hint',
  'apps.by.*',
  'apps.wallStatus.*',
  'attachments.*',
  'automations.round.*',
  'autonomy.*',
  'autonomy.*Hint',
  'autonomy.kinds.*',
  'bubble.*',
  'card.ended.*',
  'card.for.*',
  'catchUp.outcome.*',
  'catchUp.ranges.*',
  'catchUp.title.*',
  'connections.hints.*',
  'connections.kinds.*',
  'connections.placeholders.*',
  'connections.signIns.*',
  'designs.exportAs.*',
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
  'files.*',
  'files.badge.*',
  'files.change.*',
  'files.newName.*',
  'flow.state.*',
  'flow.station.*',
  'harnesses.access.*',
  'harnesses.compaction.mode.*',
  'interview.*',
  'interview.signIn.*',
  'interview.skipped.fix.*',
  'interview.step.*',
  'lead.entry.*',
  'library.*',
  'living.cue.*',
  'living.cueHint.*',
  'living.pose.*',
  'look.*',
  'models.tier.*',
  'need.*',
  'notebook.groups.*',
  'notebook.kinds.*',
  'palette.groups.*',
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
  'runMode.*',
  'runMode.*Hint',
  'settings.compaction.*.at',
  'settings.compaction.*.switch',
  'settings.teamworkHint.*',
  'settings.teamworkMode.*',
  'slides.*',
  'slots.reason.*',
  'slots.why.*',
  'state.*',
  'taskFiles.change.*',
  'tasks.filters.*',
  'toast.playbook.*',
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

/** A built key's pattern as a regular expression: `*` is one part of a key. */
const builtPattern = (pattern: string) =>
  new RegExp(`^${pattern.split('*').map(literally).join('[A-Za-z0-9_-]+')}$`);

/** The template a built key comes from, as the code writes it: each `*` a `${…}`. */
const builtTemplate = (pattern: string) =>
  new RegExp(`\`${pattern.split('*').map(literally).join('\\$\\{[^}]+\\}')}\``);

const code = Object.values(sources).join('\n');

describe('i18n keys', () => {
  it('gives English and Portuguese the same keys', () => {
    // Arrange
    const english = new Set(keysOf(en));
    const portuguese = new Set(keysOf(pt));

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
    const keys = [...new Set([...keysOf(en), ...keysOf(pt)].map(asked))];
    const built = BUILT_KEYS.map(builtPattern);

    // Act
    const unused = keys.filter(
      (key) =>
        !new RegExp(`['"\`]${literally(key)}['"\`]`).test(code) &&
        !built.some((pattern) => pattern.test(key)),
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
