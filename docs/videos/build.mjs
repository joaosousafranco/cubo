// node docs/videos/build.mjs <video> <language>
// The take of record.mjs -> docs/videos/media/cubo-<video>-<language>.mp4 (+ .jpg still image), and its
// length in durations.json. Stretches the recorder marked as waits play faster. H.264 yuv420p +faststart, with the
// voice-over (lib/narrate.mjs, placed where each caption appeared) over a quiet CC0 music track (music/) that ducks under
// the voice and fades in and out; AAC mono.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder start-office.sh printed (see README.md).');
const [id, language] = process.argv.slice(2);
if (!/^[A-Za-z]+$/.test(id ?? '') || !/^(en|pt)$/.test(language ?? '')) {
  throw new Error(`Usage: node docs/videos/build.mjs <video> <en|pt> (got ${JSON.stringify(id)} ${JSON.stringify(language)})`);
}
const take = `${D}/takes/docs-${id}-${language}`;
const OUT = fileURLToPath(new URL('./media/', import.meta.url));
const plan = JSON.parse(readFileSync(new URL(`plans/${id}.${language}.json`, import.meta.url), 'utf8'));
const { ff, end, cues } = JSON.parse(readFileSync(`${take}.json`, 'utf8'));

const TRIM = 0.6; // the first moments of a recording are the page loading
const cuts = [];
let at = TRIM;
for (const stretch of ff.filter((each) => each.to > TRIM).sort((a, b) => a.from - b.from)) {
  if (stretch.from > at) cuts.push({ from: at, to: stretch.from, speed: 1 });
  cuts.push({ from: Math.max(stretch.from, at), to: stretch.to, speed: stretch.speed });
  at = stretch.to;
}
cuts.push({ from: at, to: end + 1, speed: 1 });

// Where a moment of the take lands in the video, after the cuts and the faster stretches.
const videoAt = (moment) => {
  let seconds = 0;
  for (const cut of cuts) {
    if (moment <= cut.from) break;
    seconds += (Math.min(moment, cut.to) - cut.from) / cut.speed;
  }
  return seconds;
};
const total = videoAt(Infinity);

const voice = `${D}/takes/voice-${id}-${language}`;
const lengths = JSON.parse(readFileSync(`${voice}/durations.json`, 'utf8'));
let spoken = 0;
// The take's clock (rec.mjs) starts with the page, as the video does, so a line starts where its caption appears; measured
// on the captions' first frames of a take with a fast-forward stretch, within +-0.1 s.
// Every line of the plan must have been started by the take, exactly once and in order, and have a measured length: a
// missing line must fail the build, not ship a video that silently lacks a sentence.
if (cues.length !== lengths.length || cues.some((cue, i) => cue.n !== i)) {
  throw new Error(`The take of ${id} (${language}) started narration lines [${cues.map((cue) => cue.n)}], not exactly 0..${lengths.length - 1} in order`);
}
const missing = lengths.findIndex((seconds) => !Number.isFinite(seconds));
if (missing !== -1) throw new Error(`Narration ${missing} of ${id} (${language}) has no length in durations.json`);
if (lengths.length !== plan.voice.length) {
  throw new Error(`durations.json of ${id} (${language}) has ${lengths.length} lengths, the plan has ${plan.voice.length} voice lines: run lib/narrate.mjs again`);
}
// A line is placed by where its caption appeared in the take, so a line must not run across a faster (ff) stretch: the
// words would be played against a picture that moves faster and the next caption would land on top of them. The
// scene scripts wait for each line to end (read()) before they start a fast-forward stretch.
const lines = cues.map((cue) => {
  const start = videoAt(cue.at);
  if (start < spoken) throw new Error(`Narration ${cue.n} of ${id} (${language}) starts at ${start.toFixed(1)} s, before the one before it ends at ${spoken.toFixed(1)} s`);
  spoken = start + lengths[cue.n];
  return { file: `${voice}/${cue.n}.wav`, ms: Math.round(start * 1000) };
});
if (spoken > total) throw new Error(`The narration of ${id} (${language}) ends at ${spoken.toFixed(1)} s, after the video at ${total.toFixed(1)} s`);

const MUSIC = fileURLToPath(new URL('./music/cubo-docs-music.m4a', import.meta.url));
const FADE = 2.5;
const voiceInputs = lines.flatMap((line) => ['-i', line.file]);
const voiceLabels = lines.map((_, i) => `[${i + 2}:a]adelay=${lines[i].ms}:all=1[l${i}]`);
const sound = [
  ...voiceLabels,
  `${lines.map((_, i) => `[l${i}]`).join('')}amix=inputs=${lines.length}:normalize=0:dropout_transition=0,aresample=44100,apad=whole_dur=${total.toFixed(3)},volume=0.9,asplit=2[speech][key]`,
  // Music: very quiet, pushed further down while the voice speaks, faded in and out.
  `[1:a]aresample=44100,atrim=duration=${total.toFixed(3)},volume=0.22,afade=t=in:d=${FADE},afade=t=out:st=${(total - FADE).toFixed(3)}:d=${FADE}[bed]`,
  `[bed][key]sidechaincompress=threshold=0.02:ratio=8:attack=30:release=600:makeup=1[ducked]`,
  `[speech][ducked]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95,atrim=duration=${total.toFixed(3)}[audio]`,
].join(';');

const parts = cuts.map(
  (cut, i) => `[0:v]trim=start=${cut.from}:end=${cut.to},setpts=(PTS-STARTPTS)/${cut.speed}[v${i}]`,
);
const filter = `${parts.join(';')};${cuts.map((_, i) => `[v${i}]`).join('')}concat=n=${cuts.length}:v=1:a=0,fps=25,scale=1280:720,format=yuv420p[out]`;

mkdirSync(OUT, { recursive: true });
const mp4 = `${OUT}cubo-${id}-${language}.mp4`;
execFileSync(
  'ffmpeg',
  [
    '-v', 'error', '-y', '-i', `${take}.webm`, '-stream_loop', '-1', '-i', MUSIC, ...voiceInputs,
    '-filter_complex', `${filter};${sound}`, '-map', '[out]', '-map', '[audio]',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-c:a', 'aac', '-ac', '1', '-b:a', '48k', '-t', total.toFixed(3), '-shortest',
    '-movflags', '+faststart', mp4,
  ],
  { stdio: 'inherit' },
);

// The sound ends with the picture (-shortest). The streams are probed on their own: if the picture came out shorter than
// the narration needs (the take ended early), the last words would be cut, and that must fail the build.
const streamSeconds = (kind) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', kind, '-show_entries', 'stream=duration', '-of', 'csv=p=0', mp4]).toString());
const [picture, sound_] = [streamSeconds('v:0'), streamSeconds('a:0')];
if (spoken > picture + 0.05) throw new Error(`The picture of ${id} (${language}) is ${picture.toFixed(2)} s, but the narration ends at ${spoken.toFixed(2)} s`);
if (sound_ > picture + 0.1) throw new Error(`The sound of ${id} (${language}) is ${sound_.toFixed(2)} s, longer than the picture at ${picture.toFixed(2)} s`);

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
