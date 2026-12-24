// node docs/videos/build.mjs <video> <language>
// The take of record.mjs -> packages/console/public/videos/cubo-<video>-<language>.mp4 (+ .jpg still image), and its
// length in durations.json. Stretches the recorder marked as waits play faster. H.264 yuv420p +faststart, no audio.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder start-office.sh printed (see README.md).');
const [id, language] = process.argv.slice(2);
const take = `${D}/takes/docs-${id}-${language}`;
const OUT = new URL('../../packages/console/public/videos/', import.meta.url).pathname;
const plan = JSON.parse(readFileSync(new URL(`plans/${id}.${language}.json`, import.meta.url), 'utf8'));
const { ff, end } = JSON.parse(readFileSync(`${take}.json`, 'utf8'));

const TRIM = 0.6; // the first moments of a recording are the page loading
const cuts = [];
let at = TRIM;
for (const stretch of ff.filter((each) => each.to > TRIM).sort((a, b) => a.from - b.from)) {
  if (stretch.from > at) cuts.push({ from: at, to: stretch.from, speed: 1 });
  cuts.push({ from: Math.max(stretch.from, at), to: stretch.to, speed: stretch.speed });
  at = stretch.to;
}
cuts.push({ from: at, to: end + 1, speed: 1 });
const parts = cuts.map(
  (cut, i) => `[0:v]trim=start=${cut.from}:end=${cut.to},setpts=(PTS-STARTPTS)/${cut.speed}[v${i}]`,
);
const filter = `${parts.join(';')};${cuts.map((_, i) => `[v${i}]`).join('')}concat=n=${cuts.length}:v=1:a=0,fps=25,scale=1280:720,format=yuv420p[out]`;

mkdirSync(OUT, { recursive: true });
const mp4 = `${OUT}cubo-${id}-${language}.mp4`;
execFileSync(
  'ffmpeg',
  ['-v', 'error', '-y', '-i', `${take}.webm`, '-filter_complex', filter, '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-movflags', '+faststart', mp4],
  { stdio: 'inherit' },
);

const seconds = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString(),
);
const still = Math.min(plan.poster ?? seconds / 3, seconds - 0.5);
execFileSync(
  'ffmpeg',
  ['-v', 'error', '-y', '-ss', String(still), '-i', mp4, '-frames:v', '1', '-q:v', '4', `${OUT}cubo-${id}-${language}.jpg`],
  { stdio: 'inherit' },
);

const durations = existsSync(`${OUT}durations.json`) ? JSON.parse(readFileSync(`${OUT}durations.json`, 'utf8')) : {};
durations[id] = { ...durations[id], [language]: Math.round((seconds / 60) * 10) / 10 };
writeFileSync(`${OUT}durations.json`, `${JSON.stringify(durations, null, 2)}\n`);
console.log(`${mp4}: ${seconds.toFixed(1)} s`);
