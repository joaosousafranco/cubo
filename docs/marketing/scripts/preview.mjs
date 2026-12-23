// Builds a preview page of drafts as they will look on their channel, for the maintainer to validate before
// approving: a feed-style mock with the full text and the video's poster, next to the real composer screenshot from
// `publish.mjs --dry-run` when one is given.
//
// Usage: node docs/marketing/scripts/preview.mjs <out-dir> <draft.md>[=<composer-screenshot>] ...
// The page goes to <out-dir>/index.html (keep it outside the repository: screenshots show the signed-in feed).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKETING = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(MARKETING, '../..');
const [out, ...args] = process.argv.slice(2);
if (!out || args.length === 0) {
  console.error('Usage: preview.mjs <out-dir> <draft.md>[=<composer-screenshot>] ...');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const linkify = (s) => esc(s).replace(/(#\w+)/g, '<span class="tag">$1</span>').replace(/(https?:\/\/\S+)/g, '<span class="url">$1</span>');

const cards = args.map((arg, i) => {
  const [draft, shot] = arg.split('=');
  const text = readFileSync(draft, 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`No front matter in ${draft}`);
  const meta = Object.fromEntries(m[1].split('\n').map((l) => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2]]));
  const body = m[2].trim();
  let blob = '';
  if (meta.media) {
    try { blob = execFileSync('git', ['-C', REPO, 'rev-parse', `origin/main:${meta.media}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { blob = 'missing'; }
  }
  const hash = createHash('sha256').update(JSON.stringify([meta.channel ?? '', meta.proposed ?? '', meta.headline ?? '', meta.link ?? '', meta.media ?? '', blob, meta.flair ?? '', body])).digest('hex').slice(0, 12);
  const channel = meta.channel ?? '';
  const kind = /linkedin/i.test(channel) ? 'linkedin' : /instagram/i.test(channel) ? 'instagram' : /reddit/i.test(channel) ? 'reddit' : 'other';
  let poster = '';
  if (meta.media) {
    const p = join(REPO, meta.media.replace(/\.(mp4|mov)$/, '-poster.png'));
    poster = `poster-${i}.png`;
    try { copyFileSync(p, join(out, poster)); } catch { poster = ''; }
  }
  let shotFile = '';
  if (shot) { shotFile = `composer-${i}${shot.slice(shot.lastIndexOf('.'))}`; copyFileSync(shot, join(out, shotFile)); }
  const [postText, firstComment] = body.split(/\n\s*<!-- next -->\s*\n/).map((part) => part.trim());
  const fold = { linkedin: 210, instagram: 125, reddit: 0 }[kind] ?? 0;
  const media = poster ? `<div class="media ${kind}"><img src="${poster}" alt=""><span class="play">▶</span></div>` : '';
  const head = {
    linkedin: '<div class="who"><b>Joao Franco</b><small>Now · 🌐</small></div>',
    instagram: '<div class="who"><b>your account</b><small>Reel</small></div>',
    reddit: `<div class="who"><b>${esc(/r\/\w+/.exec(channel)?.[0] ?? 'reddit')}</b><small>Posted by you · now</small></div>`,
  }[kind] ?? '';
  const title = meta.headline ? `<h3>${esc(meta.headline)}</h3>` : '';
  const flair = meta.flair ? `<span class="flair">${esc(meta.flair)}</span>` : '';
  const above = fold ? `<div class="fold">The first ~${fold} characters show before “…more”:<br><i>${esc(postText.slice(0, fold))}…</i></div>` : '';
  const order = kind === 'reddit' ? `${title}${flair}${media}<div class="text">${linkify(postText)}</div>` : `<div class="text">${linkify(postText)}</div>${media}`;
  const comment = firstComment ? `<div class="comment"><b>First comment (added right after posting)</b><div class="text">${linkify(firstComment)}</div></div>` : '';
  return `<section>
    <header><h2>${esc(meta.title ?? basename(draft))}</h2><p>${esc(channel)} · ${esc(meta.proposed ?? '')} · ${esc(meta.status ?? '')} · fingerprint <b>${hash}</b></p></header>
    <div class="row">
      <div class="col"><h4>How it will look</h4><div class="post ${kind}">${head}${order}${comment}</div>${above}</div>
      ${shotFile ? `<div class="col"><h4>Real composer (dry run, nothing posted)</h4><img class="shot" src="${shotFile}" alt=""></div>` : ''}
    </div></section>`;
});

writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Post previews</title>
<style>
body{font:15px/1.45 -apple-system,system-ui,sans-serif;background:#f3f2ef;margin:0;padding:24px;color:#1d1d1f}
section{background:#fff;border-radius:12px;padding:20px 24px;margin:0 auto 28px;max-width:1500px;box-shadow:0 1px 3px #0002}
header h2{margin:0}header p{margin:4px 0 12px;color:#666}
.row{display:flex;gap:28px;align-items:flex-start}.col{flex:1;min-width:0}h4{margin:0 0 8px;color:#555;font-weight:600}
.post{border:1px solid #ddd;border-radius:10px;padding:14px;max-width:560px}
.who b{display:block}.who small{color:#777}.who{margin-bottom:10px}
.text{white-space:pre-wrap;word-wrap:break-word}.tag,.url{color:#0a66c2}
.media{position:relative;margin-top:10px}.media img{width:100%;border-radius:6px;display:block}
.media.instagram{max-width:300px}.play{position:absolute;inset:0;display:grid;place-items:center;font-size:48px;color:#fff;text-shadow:0 2px 8px #000}
.reddit h3{margin:4px 0 6px;font-size:18px}.flair{background:#ff6314;color:#fff;border-radius:12px;padding:2px 10px;font-size:12px}
.reddit .text{font-family:inherit;margin-top:10px}.fold{margin-top:10px;font-size:13px;color:#555;background:#fafafa;border-left:3px solid #ccc;padding:6px 10px;max-width:540px}
.comment{margin-top:12px;border-top:1px solid #eee;padding-top:10px;font-size:14px}.comment b{display:block;color:#555;margin-bottom:4px}
.shot{width:100%;border:1px solid #ddd;border-radius:8px}
</style>${cards.join('\n')}`);
console.log(join(out, 'index.html'));
