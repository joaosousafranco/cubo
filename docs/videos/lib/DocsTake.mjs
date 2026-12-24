// One recording of a docs video: the marketing recorder (a browser that films, a caption bar, a visible cursor) with the
// console in a language, the captions of the plan and the screens' own button names.
import { cmd } from '../../marketing/videos/recording/lib.mjs';
import { Take } from '../../marketing/videos/recording/rec.mjs';
import { loadLabels } from './labels.mjs';
import { readFileSync } from 'node:fs';

const PLANS = new URL('../plans/', import.meta.url);
const KEPT_LANGUAGE = { en: 'en', pt: 'pt-PT' };

export class DocsTake extends Take {
  /** `id` is the video, `language` is `en` or `pt`; `labels` are the screen's texts (`label('floor.newTask')`). */
  constructor(id, language, labels) {
    super(`docs-${id}-${language}`, { ready: labels['floor.newTask'] });
    this.id = id;
    this.language = language;
    this.labels = labels;
    this.captions = JSON.parse(readFileSync(new URL(`${id}.${language}.json`, PLANS), 'utf8'));
  }

  static async create(id, language) {
    // The console opens in the language the office keeps, as it does for anyone opening it in a new browser.
    await cmd('preferences.set', { key: 'language', value: KEPT_LANGUAGE[language] });
    return new DocsTake(id, language, await loadLabels(language));
  }

  /** The text a screen shows under a dictionary key, with `{{name}}` filled in. */
  label(key, values = {}) {
    const text = this.labels[key];
    if (text === undefined) throw new Error(`No text under ${key}`);
    return text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
  }

  /** Shows caption number `n` of the plan (`say(0)` is the first), at the bottom or the top of the picture. */
  async say(n, pos = 'bottom') {
    const text = this.captions.scenes[n];
    if (text === undefined) throw new Error(`The plan of ${this.id} (${this.language}) has no caption ${n}`);
    this.lastCaption = text;
    await this.caption(text, pos);
  }

  /** Holds long enough to read the caption on screen: about 90 ms a character, five and a half seconds at least. */
  async read(extra = 0) {
    await this.hold(Math.max(5500, 90 * (this.lastCaption?.length ?? 0)) + extra);
  }
}
