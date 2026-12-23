// node edit.mjs <name> [trimStart] : webm + <name>.json -> mp4 with the marked stretches sped up
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder reset.sh printed (see ../README.md).');
const [name, trimStart = '0'] = process.argv.slice(2);
const { ff, end } = JSON.parse(readFileSync(`${D}/takes/${name}.json`, 'utf8'));
const start = Number(trimStart);
const cuts = [];
let at = start;
for (const s of ff.filter((x) => x.to > start).sort((a, b) => a.from - b.from)) {
  if (s.from > at) cuts.push({ from: at, to: s.from, speed: 1 });
  cuts.push({ from: Math.max(s.from, at), to: s.to, speed: s.speed });
  at = s.to;
}
cuts.push({ from: at, to: end + 5, speed: 1 });
const parts = cuts.map((c, i) => `[0:v]trim=start=${c.from}:end=${c.to},setpts=(PTS-STARTPTS)/${c.speed}[v${i}]`);
const filter = `${parts.join(';')};${cuts.map((_, i) => `[v${i}]`).join('')}concat=n=${cuts.length}:v=1:a=0,fps=25,format=yuv420p[out]`;
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${D}/takes/${name}.webm`, '-filter_complex', filter, '-map', '[out]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', `${D}/takes/${name}.mp4`], { stdio: 'inherit' });
console.log(`${D}/takes/${name}.mp4`);
