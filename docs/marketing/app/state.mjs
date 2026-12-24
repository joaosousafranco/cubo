// State of the "Marketing dashboard" app: one JSON document with what is happening and what comes next.
//
// Reads STRATEGY.md, METRICS.md, LOG.md and the drafts from origin/main (after a quiet fetch), so the app shows what
// is merged; adds live GitHub numbers (the `gh` CLI's own sign-in) and the latest LinkedIn and Instagram numbers from
// the cache that scripts/collect-social.mjs writes on every marketing round. `--local` reads the working tree;
// `--no-live` skips GitHub and the cache. Runs from the app as:
//   git show origin/main:docs/marketing/app/state.mjs | node --input-type=module -
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(1);
const local = args.includes('--local');
const live = !args.includes('--no-live');
const REPO = 'joaosousafranco/cubo';
const ROOT = 'docs/marketing';
const CACHE = join(homedir(), 'Library', 'Application Support', 'cubo-marketing', 'social.json');

const run = (cmd, cmdArgs) =>
  execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 << 20 });

if (!local) {
  try {
    run('git', ['fetch', '--quiet', 'origin', 'main']);
  } catch {
    // Offline: use the last fetched origin/main.
  }
}

const read = (path) => {
  try {
    return local ? readFileSync(path, 'utf8') : run('git', ['show', `origin/main:${path}`]);
  } catch {
    return '';
  }
};

const list = (dir) => {
  try {
    if (local) return readdirSync(dir).map((name) => `${dir}/${name}`);
    return run('git', ['ls-tree', '--name-only', 'origin/main', `${dir}/`]).split('\n').filter(Boolean);
  } catch {
    return [];
  }
};

// --- Markdown helpers -------------------------------------------------------------------------------------------

function sections(markdown) {
  const out = {};
  let current = null;
  for (const line of markdown.split('\n')) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) out[(current = heading[1].trim())] = [];
    else if (current) out[current].push(line);
  }
  return out;
}

const section = (doc, prefix) => doc[Object.keys(doc).find((k) => k.startsWith(prefix))] ?? [];

function table(lines = []) {
  const rows = lines.filter((line) => line.trim().startsWith('|'));
  if (rows.length < 2) return [];
  const cells = (line) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  const header = cells(rows[0]);
  return rows.slice(2).map((row) => Object.fromEntries(cells(row).map((cell, i) => [header[i] ?? `c${i}`, cell])));
}

function items(lines = [], pattern) {
  const out = [];
  for (const line of lines) {
    if (pattern.test(line)) out.push(line.replace(pattern, '').trim());
    else if (out.length && /^\s{2,}\S/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) return { meta: {}, body: text };
  const meta = {};
  for (const line of match[1].split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: match[2].trim() };
}

const num = (value) => {
  const n = Number(String(value ?? '').replace(/[^\d.-]/g, ''));
  return value === undefined || value === '' || value === '—' || Number.isNaN(n) ? null : n;
};
const clean = (text) => String(text ?? '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const today = new Date().toISOString().slice(0, 10);

// --- Sources ----------------------------------------------------------------------------------------------------

const strategy = sections(read(`${ROOT}/STRATEGY.md`));
const metricsDoc = sections(read(`${ROOT}/METRICS.md`));
const logDoc = sections(read(`${ROOT}/LOG.md`));

let github = null;
let social = null;
if (live) {
  try {
    const repo = JSON.parse(run('gh', ['api', `repos/${REPO}`]));
    const views = JSON.parse(run('gh', ['api', `repos/${REPO}/traffic/views`]));
    github = { at: new Date().toISOString(), stars: repo.stargazers_count, forks: repo.forks_count, uniques14d: views.uniques };
  } catch {
    github = null;
  }
  try {
    social = JSON.parse(readFileSync(CACHE, 'utf8'));
  } catch {
    social = null;
  }
}

// --- Metrics: a few numbers, each with its history, target and source --------------------------------------------

const ghRows = table(section(metricsDoc, 'Snapshots'));
const socialRows = table(section(metricsDoc, 'Social snapshots'));
const manualRows = table(section(metricsDoc, 'Manual'));
const targets = Object.fromEntries(table(section(metricsDoc, 'Targets')).map((row) => [row.Key, row]));
const targetDate = section(metricsDoc, 'Targets').join(' ').match(/Targets are for (\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

const KPIS = [
  { key: 'linkedinImpressions', label: 'LinkedIn impressions', group: 'Reach', rows: socialRows, column: 'LinkedIn impressions', social: true, source: 'LinkedIn post analytics, all Cubo posts' },
  { key: 'instagramViews', label: 'Instagram Reel views', group: 'Reach', rows: socialRows, column: 'Instagram views', social: true, source: 'Instagram Reels, all Cubo Reels' },
  { key: 'linkedinEngagements', label: 'LinkedIn engagements', group: 'Interest', rows: socialRows, column: 'LinkedIn engagements', social: true, source: 'Reactions + comments + reposts + saves' },
  { key: 'uniques14d', label: 'GitHub visitors (14 days)', group: 'Interest', rows: ghRows, column: 'Uniques 14d', source: 'GitHub traffic, rolling 14 days' },
  { key: 'stars', label: 'GitHub stars', group: 'Adoption', rows: ghRows, column: 'Stars', source: 'GitHub' },
  { key: 'downloads', label: 'Downloads', group: 'Adoption', rows: ghRows, column: 'Downloads', source: 'GitHub release assets, total' },
  { key: 'linkedinFollowersGained', label: 'LinkedIn followers gained', group: 'Reputation', rows: socialRows, column: 'LinkedIn followers gained', social: true, source: 'LinkedIn post analytics' },
  { key: 'inbound', label: 'Inbound opportunities', group: 'Reputation', manual: true, source: 'Told by the maintainer' },
  { key: 'outsideContributors', label: 'Outside contributors', group: 'Community', rows: ghRows, column: 'Outside contributors', source: 'GitHub, excluding the maintainer' },
];

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const kpis = KPIS.map((k) => {
  const history = k.manual
    ? manualRows.filter((r) => r.Key === k.key).map((r) => ({ date: r.Date, value: num(r.Value) }))
    : k.rows.map((r) => ({ date: r.Date, value: num(r[k.column]) }));
  const points = history.filter((p) => p.value !== null);
  let current = points.at(-1)?.value ?? null;
  let updated = points.at(-1)?.date ?? null;
  const liveValue = k.social ? social?.totals?.[k.key] : github?.[k.key];
  if (liveValue !== undefined && liveValue !== null) {
    current = liveValue;
    updated = (k.social ? social.at : github.at) ?? updated;
    const day = updated.slice(0, 10);
    if (points.at(-1)?.date === day) points[points.length - 1] = { date: day, value: liveValue };
    else points.push({ date: day, value: liveValue });
  }
  // Change over the last 7 days, or since the first record when the history is shorter.
  const last = points.at(-1);
  const base = last ? ([...points].reverse().find((p) => daysBetween(p.date, last.date) >= 7) ?? points[0]) : null;
  const target = targets[k.key];
  return {
    key: k.key,
    label: k.label,
    group: k.group,
    value: current,
    change: last && base && base !== last ? last.value - base.value : null,
    changeSince: base && base !== last ? base.date : null,
    target: num(target?.Target),
    why: target?.['Why it matters'] ?? '',
    source: k.source,
    updated,
    history: points,
  };
});

// --- Coming up: scheduled posts, then planned series posts and calendar items --------------------------------------

const drafts = list(`${ROOT}/drafts`)
  .filter((path) => path.endsWith('.md'))
  .map((path) => {
    const { meta, body } = frontmatter(read(path));
    const [date = '', time = ''] = (meta.proposed ?? '').split(' ');
    return {
      id: path.split('/').pop().replace(/\.md$/, ''),
      title: meta.title ?? '',
      channel: meta.channel ?? '',
      date,
      time,
      status: meta.status ?? 'draft',
      media: meta.media ?? '',
      text: body.split(/\n\s*<!-- next -->\s*\n/)[0].trim(),
    };
  });

const scheduled = drafts
  .filter((d) => /approved|pending-approval/.test(d.status) && d.date >= today)
  .map((d) => ({
    date: d.date,
    time: d.time,
    channel: d.channel,
    title: clean(d.title),
    text: d.text,
    media: d.media.split('/').pop(),
    state:
      d.status === 'approved' && /linkedin|instagram|reddit/i.test(d.channel)
        ? 'Ready: I publish it automatically'
        : /awesome/i.test(d.channel)
          ? 'Needs you: the list only accepts a human submission'
          : 'Draft',
  }));

const series = table(section(strategy, 'Series')).filter((r) => /^\d+$/.test(r['#'] ?? ''));
const planned = series
  .filter((r) => r.Date >= today && !scheduled.some((s) => s.date === r.Date))
  .map((r) => ({
    date: r.Date,
    time: '09:00',
    channel: 'LinkedIn + Instagram',
    title: `One thing Cubo does #${r['#']}: ${clean(r.Topic)}`,
    text: '',
    media: clean(r.Clip),
    state: /new clip needed/i.test(r.Clip ?? '') ? 'Planned: clip still to make' : 'Planned: clip ready, text comes 2 posts ahead',
  }));

const calendar = table(section(strategy, 'Calendar'))
  .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.Date) && r.Date >= today && !/done|published|dropped/i.test(r.Status ?? ''))
  .filter((r) => !scheduled.some((s) => s.date === r.Date) && !planned.some((p) => p.date === r.Date))
  .map((r) => ({ date: r.Date, time: '', channel: clean(r.Channel), title: clean(r.What), text: '', media: '', state: clean(r.Status) }));

const upcoming = [...scheduled, ...planned, ...calendar].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

// --- Published: every post with its latest numbers ------------------------------------------------------------------

const statsByUrl = Object.fromEntries((social?.posts ?? []).map((p) => [p.url, p.stats]));
const published = items(logDoc.Published, /^- /)
  .map((entry) => entry.split(' · '))
  .filter((parts) => parts.length >= 3)
  .map(([date, channel, url, draft, ...notes]) => {
    const note = notes.join(' · ');
    const gone = /deleted|removed/i.test(`${url} ${note}`);
    const title = drafts.find((d) => (draft ?? '').includes(d.id))?.title ?? '';
    return {
      date: date.trim(),
      channel: channel.trim(),
      url: url.replace(/\s*\(.*\)\s*$/, '').trim(),
      title: clean(title),
      note: gone ? (/(removed[^·;]*)/i.exec(note)?.[1] ?? 'removed') : clean(note).slice(0, 120),
      gone,
      deleted: /deleted/i.test(url),
      stats: statsByUrl[url.trim()] ?? null,
    };
  })
  .filter((p) => !p.deleted)
  .sort((a, b) => b.date.localeCompare(a.date));

// --- What the director is doing, and the plan -----------------------------------------------------------------------

const scorecard = table(section(strategy, 'Scorecard')).map((row) => ({
  goal: row.Goal,
  status: row.Status,
  why: clean(row.Why),
  next: clean(row.Next),
}));
const focus = clean(
  section(strategy, 'Scorecard')
    .find((line) => line.startsWith('**This week'))
    ?.replace(/^\*\*This week:?\*\*:?\s*/, '') ?? '',
);

const activity = items(logDoc.Activity, /^- /)
  .map((entry) => {
    const [date, kind, ...rest] = entry.split(' · ');
    return { date: date.trim(), kind: (kind ?? '').trim(), text: clean(rest.join(' · ')) };
  })
  .slice(0, 12);

const positioning = section(strategy, 'Positioning');
const oneLiner = clean(positioning.filter((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, '')).join(' '));
const channels = table(section(strategy, 'Channels'))
  .filter((r) => !/dropped/i.test(r.Status ?? ''))
  .map((r) => ({ name: clean(r.Channel), status: clean(r.Status) }));

process.stdout.write(
  JSON.stringify({
    generatedAt: new Date().toISOString(),
    source: local ? 'working tree' : 'origin/main',
    freshness: { github: github?.at ?? ghRows.at(-1)?.Date ?? null, social: social?.at ?? socialRows.at(-1)?.Date ?? null },
    focus,
    scorecard,
    kpis,
    targetDate,
    upcoming: upcoming.slice(0, 30),
    published,
    activity,
    plan: { oneLiner, priorities: items(section(strategy, 'Current priorities'), /^\d+\.\s/).map(clean), channels },
  }),
);
