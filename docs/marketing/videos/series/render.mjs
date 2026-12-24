// Renders a series clip (clips.js) frame by frame: sets the scene's time, screenshots it, pipes the frames to ffmpeg (H.264, yuv420p, +faststart),
// then adds the music from the clip's start second in the track (../motion/add-music.sh: loudness-normalised, faded in and out, the full length).
//   node render.mjs series-01 wide out.mp4                -> 1920x1080 (reel: 1080x1920), the clip's length, with the music (writes out-silent.mp4 first)
//   node render.mjs series-01 wide out.mp4 --music 20     -> the same, the track cut from another second
//   node render.mjs series-01 wide out.png --still 17.5   -> one frame (seconds), for posters and checks
//   node render.mjs series-01 wide out.png --sheet 0:18:2 -> contact sheet, a frame every 2 s (from:to:step)
//   node render.mjs series-01 reel out.png --beats        -> contact sheet, one frame per beat (with its focus on) and the end card
//   node render.mjs series-01 wide --check                -> prints the beats and warns when one is too short to read (no output file)
// Needs Node, ffmpeg on PATH (or FFMPEG=/path/to/ffmpeg) and the repository's node_modules (playwright). Adds no dependency.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';

const args = process.argv.slice(2);
const [clip, format] = args;
const out = args[2] && !args[2].startsWith('--') ? args[2] : undefined;
const rest = args.slice(out ? 3 : 2);
const flag = rest[0];
if (!/^series-\d+$/.test(clip ?? '') || !['wide', 'reel'].includes(format) || (!out && flag !== '--check')) { console.error('usage: node render.mjs <series-NN> <wide|reel> <out.mp4|out.png> [--music start | --still s | --sheet from:to:step | --beats] | --check'); process.exit(1); }
const reel = format === 'reel';
const W = reel ? 1080 : 1920, H = reel ? 1920 : 1080, FPS = 30, TRACK = 130;   // the music excerpt is 2:10
const ffmpeg = process.env.FFMPEG || (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const here = dirname(fileURLToPath(import.meta.url));
const url = pathToFileURL(join(here, 'scene.html')).href + `?clip=${clip}&f=${reel ? 'reel' : 'wide'}`;

const cache = join(homedir(), 'Library/Caches/ms-playwright');
const shell = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().pop() : undefined;
let executablePath;
if (shell) { const sub = readdirSync(join(cache, shell)).find((d) => d.startsWith('chrome-headless-shell')); if (sub) executablePath = join(cache, shell, sub, 'chrome-headless-shell'); }
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
await page.goto(url);
await page.evaluate(() => window.READY);
const { duration, beats, music: clipMusic } = await page.evaluate(() => ({ duration: window.REEL_DURATION, beats: window.BEATS, music: CLIPS[new URLSearchParams(location.search).get('clip')].music }));
const frame = async (t, type = 'png') => { await page.evaluate((x) => window.setTime(x), t); return page.screenshot(type === 'png' ? { type } : { type, quality: 94 }); };

// One moment per beat for contact sheets: its last focus, well pushed in (or near its end), then the end card.
const beatTimes = () => [...beats.map((b) => { const f = b.focus.at(-1); return f ? Math.min(f[1] - .9, f[0] + 2.2) : b.t[1] - 1; }), duration - 1];
// The pace rule: a beat holds its caption for words / 2.5 + 1.5 s after it has come in (0.7 s).
let short = 0;
for (const [i, b] of beats.entries()) {
  const words = `${b.text} ${b.sub}`.split(/\s+/).filter(Boolean).length, need = words / 2.5 + 1.5 + .7, d = b.t[1] - b.t[0];
  if (d + 1e-6 < need) { short++; console.warn(`beat ${i + 1} holds ${d.toFixed(1)} s, needs ${need.toFixed(1)} s (${words} words)`); }
}
if (flag === '--check') {
  for (const [i, b] of beats.entries()) console.log(`${i + 1}. ${b.t[0].toFixed(1)}-${b.t[1].toFixed(1)} s  ${b.kick} · ${b.text} · ${b.sub}  [${b.cards.map((c) => c.split('/').pop()).join(', ')}]`);
  console.log(`sheet times ${beatTimes().map((t) => t.toFixed(2)).join(' ')}`);
  console.log(`duration ${duration} s, end card from ${(beats.at(-1).t[1] + .45).toFixed(1)} s${short ? `, ${short} beat(s) too short` : ''}`);
} else if (flag === '--still') writeFileSync(out, await frame(Number(rest[1])));
else if (flag === '--sheet' || flag === '--beats') {
  const times = flag === '--beats'
    ? beatTimes()
    : (() => { const [a, b, s] = rest[1].split(':').map(Number); const r = []; for (let t = a; t <= b + 1e-6; t += s) r.push(t); return r; })();
  const dir = mkdtempSync(join(tmpdir(), 'cubo-sheet-'));
  for (const [n, t] of times.entries()) writeFileSync(join(dir, `f${String(n).padStart(3, '0')}.png`), await frame(t));
  const cols = reel ? Math.min(times.length, 5) : Math.min(times.length, 4), rows = Math.ceil(times.length / cols);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', join(dir, 'f%03d.png'), '-vf', `scale=${reel ? 390 : 640}:-1,tile=${cols}x${rows}:padding=6:color=0x0b0d18`, '-frames:v', '1', out]);
  rmSync(dir, { recursive: true, force: true });
} else {
  const music = flag === '--music' ? Number(rest[1]) : clipMusic;
  if (music === undefined || Number.isNaN(music)) { console.error('no music start: give --music <second in the track> or set the clip\'s music'); process.exit(1); }
  if (music + duration > TRACK) { console.error(`the music excerpt is ${TRACK} s: a start of ${music} s leaves too little for ${duration} s`); process.exit(1); }
  const target = resolve(out).replace(/\.mp4$/, '-silent.mp4');
  const ff = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', target], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.round(duration * FPS);
  for (let i = 0; i < frames; i++) { if (!ff.stdin.write(await frame(i / FPS, 'jpeg'))) await new Promise((r) => ff.stdin.once('drain', r)); if (i % 300 === 0) console.log(`${clip} ${format} frame ${i}/${frames}`); }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  execFileSync('bash', [join(here, '../motion/add-music.sh'), target, resolve(out), String(music)], { stdio: 'inherit', env: { ...process.env, FFMPEG: ffmpeg } });
}
await browser.close();
