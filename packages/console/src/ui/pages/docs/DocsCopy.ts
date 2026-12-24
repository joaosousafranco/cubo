import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../../i18n/i18n';
import type { DocsTopic } from './DocsCatalogue';

/** A piece of a docs text: words, or the name of a button or heading of the screen (a chip). */
export type DocsPart = { readonly text: string } | { readonly chip: string };

/** What a topic says, as the screen's own language holds it, with each button name still a `{key}` in the text. */
export type DocsTopicCopy = {
  readonly question: string;
  readonly answer: string;
  readonly steps: readonly string[];
  readonly tips: readonly string[];
};

const TOKEN = /\{([A-Za-z0-9_.]+)\}/g;

const isTree = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

/** The text a dotted key holds in a dictionary; empty when the dictionary has none (the page never asks for one). */
function textAt(dictionary: unknown, key: string): string {
  const found = key
    .split('.')
    .reduce<unknown>((tree, part) => (isTree(tree) ? tree[part] : undefined), dictionary);
  return typeof found === 'string' ? found : '';
}

/** A copy's keys, `{key}` chips included, found in a dictionary. */
export class DocsCopy {
  constructor(private readonly dictionary: unknown) {}

  text(key: string): string {
    return textAt(this.dictionary, key);
  }

  /** A text cut into words and chips; a chip holds what the screen shows under its key. */
  parts(text: string): DocsPart[] {
    return text
      .split(TOKEN)
      .map(
        (piece, index): DocsPart =>
          index % 2 === 1 ? { chip: this.text(piece) } : { text: piece },
      )
      .filter((part) => !('text' in part) || part.text !== '');
  }

  /** A text as plain words, each chip replaced by the name the screen shows. */
  plain(text: string): string {
    return this.parts(text)
      .map((part) => ('chip' in part ? part.chip : part.text))
      .join('');
  }

  topic(section: string, topic: DocsTopic): DocsTopicCopy {
    const at = (field: string) => this.text(`docs.sections.${section}.topics.${topic.id}.${field}`);
    return {
      question: at('q'),
      answer: at('a'),
      steps: Array.from({ length: topic.steps }, (_, index) => at(`s${index + 1}`)),
      tips: Array.from({ length: topic.tips }, (_, index) => at(`t${index + 1}`)),
    };
  }

  sectionTitle(section: string): string {
    return this.text(`docs.sections.${section}.title`);
  }

  firstStep(number: number): string {
    return this.text(`docs.firstSteps.s${number}`);
  }

  videoTitle(id: string): string {
    return this.text(`docs.videos.items.${id}.title`);
  }

  videoDescription(id: string): string {
    return this.text(`docs.videos.items.${id}.description`);
  }

  /** Everything a topic says as plain words, for the search to read. */
  searchable(copy: DocsTopicCopy): string {
    return [copy.question, copy.answer, ...copy.steps, ...copy.tips]
      .map((text) => this.plain(text))
      .join(' ');
  }
}

/** The copy in the language the console shows now. */
export function useDocsCopy(): DocsCopy {
  const { i18n } = useTranslation();
  const bundle: unknown = i18n.getResourceBundle(currentLanguage(i18n.language), 'translation');
  return new DocsCopy(bundle);
}
