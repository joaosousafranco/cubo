// Renders a series clip (clips.js) frame by frame: sets the scene's time, screenshots it, pipes the frames to ffmpeg (H.264, yuv420p, +faststart).
//   node render.mjs series-01 wide out.mp4   -> 1920x1080 (reel: 1080x1920), the clip's length
//   node render.mjs series-01 wide out.mp4 --music 20   -> also adds the music: renders out-silent.mp4, then out.mp4 with the track cut from that second (../motion/add-music.sh)
//   node render.mjs series-01 wide out.png --still 17.5   -> one frame (seconds), for posters and checks
//   node render.mjs series-01 wide out.png --sheet 0:18:2 -> contact sheet, a frame every 2 s (from:to:step)
// Needs Node, ffmpeg on PATH (or FFMPEG=/path/to/ffmpeg) and the repository's node_modules (playwright). Adds no dependency.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';

const [clip, format, out, ...rest] = process.argv.slice(2);
if (!/^series-\d+$/.test(clip ?? '') || !['wide', 'reel'].includes(format) || !out) { console.error('usage: node render.mjs <series-NN> <wide|reel> <out.mp4|out.png> [--music start | --still s | --sheet from:to:step]'); process.exit(1); }
const reel = format === 'reel';
const W = reel ? 1080 : 1920, H = reel ? 1920 : 1080, FPS = 30;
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
const duration = await page.evaluate(() => window.REEL_DURATION);
const total = duration;
const frame = async (t) => { await page.evaluate((x) => window.setTime(x), t); return page.screenshot({ type: 'png' }); };

const flag = rest[0];
if (flag === '--still') { const { writeFileSync } = await import('node:fs'); writeFileSync(out, await frame(Number(rest[1]))); }
else if (flag === '--sheet') {
  const [a, b, s] = rest[1].split(':').map(Number); const dir = mkdtempSync(join(tmpdir(), 'cubo-sheet-')); const { writeFileSync } = await import('node:fs');
  let n = 0; for (let t = a; t <= b + 1e-6; t += s) writeFileSync(join(dir, `f${String(n++).padStart(3, '0')}.png`), await frame(t));
  const cols = reel ? 6 : 5, rows = Math.ceil(n / cols);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', join(dir, 'f%03d.png'), '-vf', `scale=${reel ? 360 : 640}:-1,tile=${cols}x${rows}:padding=6:color=0x0b0d18`, '-frames:v', '1', out]);
  rmSync(dir, { recursive: true, force: true });
} else {
  const music = flag === '--music' ? rest[1] : undefined;
  if (flag === '--music' && !music) { console.error('--music needs the start second in the track, e.g. --music 8.889'); process.exit(1); }
  const target = music ? resolve(out).replace(/\.mp4$/, '-silent.mp4') : resolve(out);
  const ff = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', target], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.round(total * FPS);
  for (let i = 0; i < frames; i++) { if (!ff.stdin.write(await frame(i / FPS))) await new Promise((r) => ff.stdin.once('drain', r)); if (i % 90 === 0) console.log(`frame ${i}/${frames}`); }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  if (music) execFileSync('bash', [join(here, '../motion/add-music.sh'), target, resolve(out), music], { stdio: 'inherit', env: { ...process.env, FFMPEG: ffmpeg } });
}
await browser.close();
