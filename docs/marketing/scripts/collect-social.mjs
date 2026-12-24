// Collects the numbers of Cubo's published LinkedIn and Instagram posts through the marketing Chrome window
// (the maintainer's own sign-ins; nothing is stored but the numbers).
//
//   node docs/marketing/scripts/collect-social.mjs            # refresh the cache the dashboard reads
//   node docs/marketing/scripts/collect-social.mjs --append   # also write today's row into METRICS.md
//
// Posts come from the "## Published" list in docs/marketing/LOG.md (entries marked deleted or removed are skipped).
// LinkedIn numbers come from each post's analytics page; Instagram views from the profile's Reels grid and likes and
// comments from the Reel's page. The cache is ~/Library/Application Support/cubo-marketing/social.json (0600).
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireSecret } from './keychain.mjs';
import { launchSocialBrowser } from './social-browser.mjs';

const ROOT = 'docs/marketing';
const CACHE_DIR = join(homedir(), 'Library', 'Application Support', 'cubo-marketing');
export const CACHE = join(CACHE_DIR, 'social.json');
// The handle stays in the Keychain so the repository never ties the Instagram account to the maintainer's name.
const INSTAGRAM_PROFILE = requireSecret('instagram-profile', 'See docs/marketing/PUBLISHING.md, Where secrets live.');
const append = process.argv.includes('--append');

// On the analytics page the reach numbers come before their label and the engagement numbers after it.
const NUMBER_THEN_LABEL = {
  impressions: 'impressions',
  'members reached': 'reached',
  'video views': 'videoViews',
  'followers gained from this post': 'followersGained',
  'profile viewers from this post': 'profileViewers',
};
const LABEL_THEN_NUMBER = {
  reactions: 'reactions',
  comments: 'comments',
  reposts: 'reposts',
  saves: 'saves',
  'social engagements': 'engagements',
};
const label = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

const number = (text) => {
  const m = /^([\d.,]+)\s*([KkMm]?)$/.exec(String(text).trim());
  if (!m) return null;
  const base = Number(m[1].replace(/,/g, ''));
  return Math.round(base * (/k/i.test(m[2]) ? 1000 : /m/i.test(m[2]) ? 1e6 : 1));
};

function publishedPosts() {
  const log = readFileSync(`${ROOT}/LOG.md`, 'utf8');
  const section = log.split(/^## Published\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  return section
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).split(' · '))
    .filter((parts) => parts.length >= 3 && !/deleted|removed/i.test(parts.join(' ')))
    .map(([date, channel, url, draft]) => ({ date: date.trim(), channel: channel.trim(), url: url.trim(), draft: (draft ?? '').trim() }))
    .map((p) => ({ ...p, target: target(p.url) }))
    .filter((p) => p.target);
}

// Only exact LinkedIn post and Instagram Reel addresses are read, and only rebuilt URLs are opened.
function target(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'www.linkedin.com') {
    const m = /^\/feed\/update\/(urn:li:activity:\d+)\/?$/.exec(url.pathname);
    return m ? { network: 'linkedin', urn: m[1] } : null;
  }
  if (url.hostname === 'www.instagram.com') {
    const m = /^\/(?:[A-Za-z0-9._]+\/)?reel\/([\w-]+)\/?$/.exec(url.pathname);
    return m ? { network: 'instagram', code: m[1] } : null;
  }
  return null;
}

function titleOf(post) {
  try {
    const text = readFileSync(`${ROOT}/${post.draft}`, 'utf8');
    return /^title:\s*"?(.+?)"?\s*$/m.exec(text)?.[1] ?? post.draft;
  } catch {
    return post.draft;
  }
}

async function linkedin(page, urn) {
  await page.goto(`https://www.linkedin.com/analytics/post-summary/${urn}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /Impressions/.test(document.body.innerText), null, { timeout: 20000 });
  const lines = (await page.evaluate(() => (document.querySelector('main') ?? document.body).innerText))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const stats = {};
  for (let i = 0; i < lines.length - 1; i++) {
    const before = NUMBER_THEN_LABEL[label(lines[i + 1])];
    if (before && number(lines[i]) !== null && !(before in stats)) stats[before] = number(lines[i]);
    const after = LABEL_THEN_NUMBER[label(lines[i])];
    if (after && number(lines[i + 1]) !== null && !(after in stats)) stats[after] = number(lines[i + 1]);
  }
  if (!('impressions' in stats)) throw new Error(`no impressions on the analytics page of ${urn}`);
  return stats;
}

async function instagramViews(page) {
  await page.goto(`https://www.instagram.com/${INSTAGRAM_PROFILE}/reels/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a[href*="/reel/"]', { timeout: 20000 });
  const cells = await page.evaluate(() =>
    [...document.querySelectorAll('a[href*="/reel/"]')].map((a) => [a.getAttribute('href'), a.innerText.trim()]),
  );
  const views = {};
  for (const [href, text] of cells) {
    const code = /\/reel\/([\w-]+)/.exec(href)?.[1];
    const value = number(text.split('\n')[0]);
    if (code && value !== null) views[code] = value;
  }
  return views;
}

async function instagram(page, code) {
  // The bare /reel/<code>/ address now redirects to the Reels feed, which has no like or comment counts.
  await page.goto(`https://www.instagram.com/${INSTAGRAM_PROFILE}/reel/${code}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /like|comment/i.test(document.body.innerText), null, { timeout: 20000 });
  return page.evaluate(() => {
    const text = document.body.innerText;
    const likes = /([\d.,]+)\s+likes?\b/i.exec(text);
    const noComments = /No comments yet/i.test(text);
    const replies = [...document.querySelectorAll('span, button, div[role="button"]')].filter((e) => e.textContent.trim() === 'Reply').length;
    return { likes: likes ? Number(likes[1].replace(/,/g, '')) : 0, comments: noComments ? 0 : replies };
  });
}

const posts = publishedPosts();
const ctx = await launchSocialBrowser({ headless: true });
const page = ctx.pages()[0] ?? (await ctx.newPage());
const out = [];
const errors = [];
try {
  let reelViews = null;
  for (const post of posts) {
    const base = { date: post.date, channel: post.channel, url: post.url, title: titleOf(post) };
    try {
      if (post.target.network === 'linkedin') out.push({ ...base, network: 'linkedin', stats: await linkedin(page, post.target.urn) });
      else {
        reelViews ??= await instagramViews(page);
        const { code } = post.target;
        out.push({ ...base, network: 'instagram', stats: { views: reelViews[code] ?? null, ...(await instagram(page, code)) } });
      }
    } catch (error) {
      errors.push(`${post.url}: ${error.message.split('\n')[0]}`);
    }
  }
} finally {
  await ctx.close();
}

const sum = (network, key) => out.filter((p) => p.network === network).reduce((n, p) => n + (p.stats[key] ?? 0), 0);
const totals = {
  linkedinPosts: out.filter((p) => p.network === 'linkedin').length,
  linkedinImpressions: sum('linkedin', 'impressions'),
  linkedinVideoViews: sum('linkedin', 'videoViews'),
  linkedinEngagements: sum('linkedin', 'reactions') + sum('linkedin', 'comments') + sum('linkedin', 'reposts') + sum('linkedin', 'saves'),
  linkedinReactions: sum('linkedin', 'reactions'),
  linkedinComments: sum('linkedin', 'comments'),
  linkedinFollowersGained: sum('linkedin', 'followersGained'),
  instagramPosts: out.filter((p) => p.network === 'instagram').length,
  instagramViews: sum('instagram', 'views'),
  instagramLikes: sum('instagram', 'likes'),
  instagramComments: sum('instagram', 'comments'),
};
const snapshot = { at: new Date().toISOString(), totals, posts: out, errors };

mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
writeFileSync(CACHE, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
chmodSync(CACHE, 0o600);

if (append) {
  const path = `${ROOT}/METRICS.md`;
  let doc = readFileSync(path, 'utf8');
  const day = snapshot.at.slice(0, 10);
  const header =
    '| Date | LinkedIn impressions | LinkedIn video views | LinkedIn engagements | LinkedIn followers gained | Instagram views | Instagram likes | Instagram comments |';
  const row = `| ${day} | ${totals.linkedinImpressions} | ${totals.linkedinVideoViews} | ${totals.linkedinEngagements} | ${totals.linkedinFollowersGained} | ${totals.instagramViews} | ${totals.instagramLikes} | ${totals.instagramComments} |`;
  if (!doc.includes('## Social snapshots')) {
    doc = doc.replace(
      /\n## Manual\n/,
      `\n## Social snapshots\n\nTotals over every published post, from \`node docs/marketing/scripts/collect-social.mjs --append\` (LinkedIn post analytics, Instagram Reels). Engagements are reactions + comments + reposts + saves.\n\n${header}\n| --- | --- | --- | --- | --- | --- | --- | --- |\n\n## Manual\n`,
    );
  }
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === '## Social snapshots');
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  const block = lines.slice(start, end).filter((l) => !l.startsWith(`| ${day} |`));
  const last = block.map((l) => l.startsWith('|')).lastIndexOf(true);
  block.splice(last + 1, 0, row);
  lines.splice(start, end - start, ...block);
  writeFileSync(path, lines.join('\n'));
}

process.stdout.write(`${JSON.stringify({ at: snapshot.at, totals, posts: out.map((p) => ({ url: p.url, stats: p.stats })), errors }, null, 2)}\n`);
if (errors.length) process.exitCode = 1;
