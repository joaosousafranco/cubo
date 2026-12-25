// node docs/videos/lib/narrate.mjs <video> <language>
// Speaks the `voice` lines of plans/<video>.<language>.json with Piper (a local neural voice: free, no account, nothing
// leaves the machine) into $DEMO_DIR/takes/voice-<video>-<language>/<n>.wav, and writes their lengths to durations.json
// there. record.mjs waits for each line to end before the next step; build.mjs mixes the lines into the video.
// Piper is a tool for recording time only: it is not a dependency of any package. See ../README.md (Voice-over).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The voices, and their licences (see README.md): English from Great Britain, Portuguese from Portugal (not Brazil).
const VOICES = { en: 'en_GB-cori-high', pt: 'pt_PT-tugão-medium' };

const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder make.sh made (see README.md).');
const [id, language] = process.argv.slice(2);
if (!/^[A-Za-z]+$/.test(id ?? '') || !/^(en|pt)$/.test(language ?? '')) {
  throw new Error(`Usage: node docs/videos/lib/narrate.mjs <video> <en|pt> (got ${JSON.stringify(id)} ${JSON.stringify(language)})`);
}
const piper = process.env.CUBO_PIPER ?? 'piper';
const voices = process.env.CUBO_VOICES ?? join(homedir(), '.cache', 'cubo-docs-voices', 'voices');
const model = join(voices, `${VOICES[language]}.onnx`);
if (!existsSync(model)) {
  throw new Error(`Voice ${model} not found: run zsh docs/videos/lib/get-voices.sh (see docs/videos/README.md, Voice-over)`);
}

const planFile = new URL(`../plans/${id}.${language}.json`, import.meta.url);
if (!existsSync(planFile)) throw new Error(`There is no plan plans/${id}.${language}.json`);
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
if (!Array.isArray(plan.voice) || plan.voice.length !== plan.scenes.length) {
  throw new Error(`plans/${id}.${language}.json needs one "voice" line for each of its ${plan.scenes.length} scenes`);
}

const out = `${D}/takes/voice-${id}-${language}`;
mkdirSync(out, { recursive: true });
const seconds = plan.voice.map((text, n) => {
  const file = `${out}/${n}.wav`;
  const spoken = spawnSync(piper, ['-m', model, '--sentence-silence', '0.2', '-f', file], { input: text, encoding: 'utf8' });
  if (spoken.error || spoken.status !== 0) {
    throw new Error(`Piper failed on line ${n} of ${id} (${language}): ${spoken.error?.message ?? `exit ${spoken.status}`}\n${spoken.stderr ?? ''}`);
  }
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
});
writeFileSync(`${out}/durations.json`, JSON.stringify(seconds));
console.log(`${id} ${language}: ${seconds.length} lines, ${seconds.reduce((a, b) => a + b, 0).toFixed(1)} s of voice`);
