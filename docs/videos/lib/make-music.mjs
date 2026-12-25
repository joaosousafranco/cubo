// node docs/videos/lib/make-music.mjs
// Writes docs/videos/music/cubo-docs-music.m4a: the quiet instrumental under the docs videos' voice-over.
// The track is original, made by this script (soft pads on a slow Am - F - C - G progression and a few sparse bell notes,
// all computed from plain sine waves, no samples, no third-party recording) and dedicated to the public domain under CC0 1.0.
// It is deterministic: the same script writes the same notes (the AAC file's bytes may differ with the ffmpeg version). Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE = 32000;
const CHORD_SECONDS = 10;
const CHORDS = 20; // 200 s: longer than the longest video
const PROGRESSION = [
  { pad: [45, 57, 60, 64], bells: [69, 72, 76, 79] }, // A minor
  { pad: [41, 57, 60, 65], bells: [69, 72, 77, 81] }, // F major
  { pad: [48, 55, 60, 64], bells: [67, 72, 76, 79] }, // C major
  { pad: [43, 55, 59, 62], bells: [67, 71, 74, 79] }, // G major
];
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const total = RATE * CHORD_SECONDS * CHORDS;
const mix = new Float32Array(total);

let seed = 20261225; // fixed, so the notes are always the same
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

for (let c = 0; c < CHORDS; c++) {
  const { pad, bells } = PROGRESSION[c % PROGRESSION.length];
  const start = c * CHORD_SECONDS * RATE;
  const length = (CHORD_SECONDS + 4) * RATE; // each pad rises and falls over the next one
  for (const note of pad) {
    for (const detune of [-0.002, 0, 0.002]) {
      const f = hz(note) * (1 + detune);
      for (let i = 0; i < length && start + i - 2 * RATE < total; i++) {
        const at = start + i - 2 * RATE;
        if (at < 0) continue;
        const t = i / RATE;
        const envelope = Math.sin((Math.PI * i) / length) ** 2;
        mix[at] += (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * envelope * 0.05;
      }
    }
  }
  for (let beat = 0; beat < CHORD_SECONDS / 1.25; beat++) {
    if (random() < 0.45) continue;
    const f = hz(bells[Math.floor(random() * bells.length)]);
    const from = start + Math.floor(beat * 1.25 * RATE);
    for (let i = 0; i < 3 * RATE && from + i < total; i++) {
      const t = i / RATE;
      const attack = Math.min(1, i / (0.01 * RATE));
      mix[from + i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 1.8) * attack * 0.12;
    }
  }
}

// A soft echo for space, then the peak at half scale.
const echo = Math.floor(0.55 * RATE);
for (let i = echo; i < total; i++) mix[i] += mix[i - echo] * 0.3;
const peak = mix.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
for (let i = 0; i < total; i++) mix[i] = (mix[i] / peak) * 0.5;

const OUT = fileURLToPath(new URL('../music/', import.meta.url));
mkdirSync(OUT, { recursive: true });
execFileSync(
  'ffmpeg',
  ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-af', 'lowpass=f=5000', '-c:a', 'aac', '-b:a', '48k', `${OUT}cubo-docs-music.m4a`],
  { input: Buffer.from(mix.buffer), stdio: ['pipe', 'inherit', 'inherit'], maxBuffer: 1 << 30 },
);
console.log(`${OUT}cubo-docs-music.m4a`);
