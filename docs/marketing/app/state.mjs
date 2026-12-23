// State of the "Marketing strategy" app: reads the strategy, metrics, log and drafts and prints one JSON document.
//
// By default it reads them from origin/main (after a quiet fetch), so the app always shows what is merged, whatever
// the floor's checkout holds. `--local` reads the working tree instead (to try a change before it is merged).
// `--no-live` skips the live GitHub numbers. Runs with no arguments from the app as:
//   git show origin/main:docs/marketing/app/state.mjs | node --input-type=module -
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

const args = process.argv.slice(1);
const local = args.includes('--local');
const live = !args.includes('--no-live');
const REPO = 'joaosousafranco/cubo';
const ROOT = 'docs/marketing';

function run(cmd, cmdArgs) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 << 20 });
}

if (!local) {
  try {
    run('git', ['fetch', '--quiet', 'origin', 'main']);
  } catch {
    // Offline: read the last fetched origin/main.
  }
}

function read(path) {
  try {
    return local ? readFileSync(path, 'utf8') : run('git', ['show', `origin/main:${path}`]);
  } catch {
    return '';
  }
}

// The git blob id of an attached file, so an approval covers the video's bytes, not only its name.
function blob(path) {
  if (!path) return '';
  try {
    return (local ? run('git', ['hash-object', '--', path]) : run('git', ['rev-parse', `origin/main:${path}`])).trim();
  } catch {
    return 'missing';
  }
}

function list(dir) {
  try {
    if (local) return readdirSync(dir).map((name) => `${dir}/${name}`);
    return run('git', ['ls-tree', '--name-only', 'origin/main', `${dir}/`]).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

// --- Markdown helpers -------------------------------------------------------------------------------------------

function sections(markdown) {
  const out = {};
  let current = null;
  for (const line of markdown.split('\n')) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      current = heading[1].trim();
      out[current] = [];
    } else if (current) out[current].push(line);
  }
  return out;
}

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
    const start = pattern.exec(line);
    if (start) out.push(line.replace(pattern, '').trim());
    else if (out.length && /^\s{2,}\S/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

const prose = (lines = []) =>
  lines
    .join('\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter((p) => p && !p.startsWith('|') && !p.startsWith('>') && !p.startsWith('- '));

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
  return value === undefined || value === '—' || value === '' || Number.isNaN(n) ? null : n;
};

// --- Strategy ---------------------------------------------------------------------------------------------------

const strategy = sections(read(`${ROOT}/STRATEGY.md`));
const positioning = strategy.Positioning ?? [];
const quote = positioning
  .filter((line) => line.startsWith('>'))
  .map((line) => line.replace(/^>\s?/, ''))
  .join(' ')
  .replace(/\*\*/g, '')
  .trim();
const bullets = items(positioning, /^- /);
const pick = (label) => (bullets.find((b) => b.startsWith(`**${label}`)) ?? '').replace(/^\*\*[^*]+\*\*\s*/, '');

const changelog = items(strategy.Changelog, /^- /).map((entry) => {
  const [date, ...rest] = entry.split(' · ');
  return { date: date.trim(), kind: 'strategy', text: rest.join(' · ').trim() };
});

// --- Metrics ----------------------------------------------------------------------------------------------------

const metricsDoc = sections(read(`${ROOT}/METRICS.md`));
const snapshots = table(metricsDoc.Snapshots);
const manual = table(metricsDoc.Manual);
const COLUMN = {
  stars: 'Stars',
  forks: 'Forks',
  uniques14d: 'Uniques 14d',
  downloads: 'Downloads',
  outsideContributors: 'Outside contributors',
  outsideIssues: 'Outside issues',
  outsidePrs: 'Outside PRs',
  authorFollowers: 'Author followers',
};

let liveNumbers = null;
if (live) {
  try {
    const repo = JSON.parse(run('gh', ['api', `repos/${REPO}`]));
    const views = JSON.parse(run('gh', ['api', `repos/${REPO}/traffic/views`]));
    liveNumbers = {
      at: new Date().toISOString(),
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      uniques14d: views.uniques,
    };
  } catch {
    liveNumbers = null;
  }
}

const metrics = table(metricsDoc.Targets).map((target) => {
  const key = target.Key;
  const history = COLUMN[key]
    ? snapshots.map((row) => ({ date: row.Date, value: num(row[COLUMN[key]]) })).filter((p) => p.value !== null)
    : manual.filter((row) => row.Key === key).map((row) => ({ date: row.Date, value: num(row.Value) }));
  const recorded = history.at(-1)?.value ?? null;
  const liveValue = liveNumbers && key in liveNumbers ? liveNumbers[key] : null;
  return {
    key,
    name: target.Metric,
    goal: target.Goal,
    source: target.Source,
    baseline: num(target.Baseline),
    target: num(target.Target),
    why: target['Why it matters'],
    current: liveValue ?? recorded,
    previous: history.length > 1 ? history.at(-2) : null,
    live: liveValue !== null,
    history,
  };
});

const targetDate = (metricsDoc.Targets ?? []).join(' ').match(/Targets are for (\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

// --- Drafts and approvals ---------------------------------------------------------------------------------------

const drafts = list(`${ROOT}/drafts`)
  .filter((path) => path.endsWith('.md'))
  .map((path) => {
    const { meta, body } = frontmatter(read(path));
    const id = path.split('/').pop().replace(/\.md$/, '');
    return {
      id,
      title: meta.title ?? id,
      channel: meta.channel ?? '',
      proposed: meta.proposed ?? '',
      status: meta.status ?? 'draft',
      headline: meta.headline ?? '',
      link: meta.link ?? '',
      media: meta.media ?? '',
      flair: meta.flair ?? '',
      notes: meta.notes ?? '',
      // Same computation as decide.mjs: what will go out, including where and when.
      hash: createHash('sha256')
        .update(JSON.stringify([meta.channel ?? '', meta.proposed ?? '', meta.headline ?? '', meta.link ?? '', meta.media ?? '', blob(meta.media), meta.flair ?? '', body]))
        .digest('hex')
        .slice(0, 12),
      parts: body.split(/\n\s*<!-- next -->\s*\n/).map((part) => part.trim()),
    };
  });

const approvals = drafts
  .filter((draft) => draft.status === 'pending-approval')
  .sort((a, b) => a.proposed.localeCompare(b.proposed));

// --- Activity ---------------------------------------------------------------------------------------------------

const logDoc = sections(read(`${ROOT}/LOG.md`));
const activity = [
  ...items(logDoc.Activity, /^- /).map((entry) => {
    const [date, kind, ...rest] = entry.split(' · ');
    return { date: date.trim(), kind: (kind ?? '').trim(), text: rest.join(' · ').trim() };
  }),
  ...items(logDoc.Published, /^- /)
    .filter((entry) => / · /.test(entry))
    .map((entry) => {
      const [date, ...rest] = entry.split(' · ');
      return { date: date.trim(), kind: 'published', text: rest.join(' · ').trim() };
    }),
]
  .concat(changelog.filter((c) => !items(logDoc.Activity, /^- /).some((a) => a.includes(c.text.slice(0, 30)))))
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 25);

const state = {
  generatedAt: new Date().toISOString(),
  source: local ? 'working tree' : 'origin/main',
  scorecard: table(strategy.Scorecard).map((row) => ({ goal: row.Goal, status: row.Status, why: row.Why, next: row.Next })),
  strategy: {
    oneLiner: quote,
    problem: pick('The problem.'),
    audience: pick('Who it is for.'),
    pillars: prose(positioning).find((p) => p.startsWith('Message pillars')) ?? '',
    audiences: table(strategy['Audience segments']).map((row) => ({
      segment: row.Segment,
      who: row.Who,
      message: row['What they need to hear'],
      where: row['Where they are'],
    })),
    channels: table(strategy.Channels).map((row) => ({
      rank: num(row.Rank),
      name: row.Channel,
      status: row.Status,
      why: row.Why,
      effort: row.Effort,
    })),
    priorities: items(strategy['Current priorities'], /^\d+\.\s/),
    calendar: table(strategy.Calendar).map((row) => ({
      date: row.Date,
      what: row.What,
      channel: row.Channel,
      owner: row.Owner,
      status: row.Status,
    })),
  },
  metrics,
  targetDate,
  referrers: items(metricsDoc['Referrers (latest 14 days)'], /^- /),
  approvals,
  draftCounts: drafts.reduce((acc, d) => ({ ...acc, [d.status]: (acc[d.status] ?? 0) + 1 }), {}),
  activity,
};

process.stdout.write(JSON.stringify(state));
