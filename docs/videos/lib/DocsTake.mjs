// One recording of a docs video: the marketing recorder (a browser that films, a caption bar, a visible cursor) with the
// console in a language, the captions of the plan and the screens' own button names.
import { cmd } from '../../marketing/videos/recording/lib.mjs';
import { Take } from '../../marketing/videos/recording/rec.mjs';
import { loadLabels } from './labels.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const PLANS = new URL('../plans/', import.meta.url);
const KEPT_LANGUAGE = { en: 'en', pt: 'pt-PT' };
/** A breath between one narrated line and the next, in seconds. */
const VOICE_GAP = 0.5;

export class DocsTake extends Take {
  /** `id` is the video, `language` is `en` or `pt`; `labels` are the screen's texts (`label('floor.newTask')`). */
  constructor(id, language, labels) {
    // The overview starts before any floor exists: its first screen is the empty office's.
    super(`docs-${id}-${language}`, { ready: labels[id === 'overview' ? 'empty.action' : 'floor.newTask'] });
    this.id = id;
    this.language = language;
    this.labels = labels;
    this.captions = JSON.parse(readFileSync(new URL(`${id}.${language}.json`, PLANS), 'utf8'));
    // The lengths of the spoken lines, written by lib/narrate.mjs before the take (make.sh does both).
    this.voiceSeconds = JSON.parse(readFileSync(`${process.env.DEMO_DIR}/takes/voice-${id}-${language}/durations.json`, 'utf8'));
    this.cues = [];
    this.voiceEnd = 0;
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

  /**
   * Shows caption number `n` of the plan (`say(0)` is the first), at the bottom or the top of the picture, and starts the
   * narration of that step. The line before it is finished first, so two lines never overlap.
   */
  async say(n, pos = 'bottom') {
    const text = this.captions.scenes[n];
    if (text === undefined) throw new Error(`The plan of ${this.id} (${this.language}) has no caption ${n}`);
    await this.untilVoiceDone();
    await this.caption(text, pos);
    const at = this.now();
    this.cues.push({ n, at });
    this.voiceEnd = at + this.voiceSeconds[n] + VOICE_GAP;
  }

  /** Waits until the line being spoken has ended (and its breath). */
  async untilVoiceDone() {
    const left = this.voiceEnd - this.now();
    if (left > 0) await this.hold(left * 1000);
  }

  /** Holds until the narration of the caption has ended, and `extra` ms more to look at the screen. */
  async read(extra = 0) {
    await this.untilVoiceDone();
    await this.hold(300 + extra);
  }

  /** Closes the take and adds when each line starts to the take's notes, for build.mjs to mix the voice in. */
  async finish() {
    await this.untilVoiceDone();
    const out = await super.finish();
    const notes = `${process.env.DEMO_DIR}/takes/${this.name}.json`;
    writeFileSync(notes, JSON.stringify({ ...JSON.parse(readFileSync(notes, 'utf8')), cues: this.cues }));
    return out;
  }
}
