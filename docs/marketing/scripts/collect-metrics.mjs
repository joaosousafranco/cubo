#!/usr/bin/env node
// Collects the project's growth metrics from GitHub with the `gh` CLI (its own sign-in; no token is read or printed).
//
//   node docs/marketing/scripts/collect-metrics.mjs [owner/repo]            prints a JSON snapshot
//   node docs/marketing/scripts/collect-metrics.mjs [owner/repo] --append   also writes today's row into METRICS.md
//   --exclude login1,login2   more accounts to count as the maintainer's own (not outside contributors); the Keychain
//                             item github-exclude adds more, so they are never named in the repository
//
// "Outside" means an account that is not the repository owner and not a collaborator, so the maintainer's own
// accounts never count as community activity.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSecret } from './keychain.mjs';

const args = process.argv.slice(2);
const append = args.includes('--append');
const excludeAt = args.indexOf('--exclude');
const excluded = [
  ...(excludeAt >= 0 ? (args[excludeAt + 1] ?? '') : '').split(','),
  ...(readSecret('github-exclude') ?? '').split(','),
].map((login) => login.trim()).filter(Boolean);
const repo = args.find((arg, i) => !arg.startsWith('--') && i !== excludeAt + 1) ?? 'joaosousafranco/cubo';
const owner = repo.split('/')[0];

function gh(path) {
  const out = execFileSync('gh', ['api', '--paginate', '--slurp', path], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const pages = JSON.parse(out);
  return pages.length === 1 && !Array.isArray(pages[0]) ? pages[0] : pages.flat();
}

function tryGh(path, fallback) {
  try {
    return gh(path);
  } catch {
    return fallback;
  }
}

const insiders = new Set([owner, ...excluded].map((login) => login.toLowerCase()));
for (const person of tryGh(`repos/${repo}/collaborators?per_page=100`, [])) insiders.add(person.login.toLowerCase());
const isOutside = (login, association) =>
  Boolean(login) &&
  !insiders.has(login.toLowerCase()) &&
  !login.endsWith('[bot]') &&
  !['OWNER', 'MEMBER', 'COLLABORATOR'].includes(association ?? '');

const meta = gh(`repos/${repo}`);
const views = tryGh(`repos/${repo}/traffic/views`, { count: null, uniques: null });
const clones = tryGh(`repos/${repo}/traffic/clones`, { count: null, uniques: null });
const referrers = tryGh(`repos/${repo}/traffic/popular/referrers`, []);
const releases = tryGh(`repos/${repo}/releases?per_page=100`, []);
const contributors = tryGh(`repos/${repo}/contributors?per_page=100`, []);
const issues = tryGh(`repos/${repo}/issues?state=all&per_page=100`, []);
const author = tryGh(`users/${owner}`, { followers: null });

const outsideIssues = issues.filter((item) => !item.pull_request && isOutside(item.user?.login, item.author_association));
const outsidePrs = issues.filter((item) => item.pull_request && isOutside(item.user?.login, item.author_association));

const snapshot = {
  date: new Date().toISOString().slice(0, 10),
  repo,
  stars: meta.stargazers_count,
  forks: meta.forks_count,
  watchers: meta.subscribers_count,
  views14d: views.count,
  uniques14d: views.uniques,
  cloneUniques14d: clones.uniques,
  downloads: releases.reduce((sum, release) => sum + release.assets.reduce((s, a) => s + a.download_count, 0), 0),
  outsideContributors: contributors.filter((person) => isOutside(person.login)).length,
  outsideIssues: outsideIssues.length,
  outsidePrs: outsidePrs.length,
  authorFollowers: author.followers,
  topReferrers: referrers.slice(0, 5).map((r) => ({ referrer: r.referrer, uniques: r.uniques })),
};

if (append) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'METRICS.md');
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === '## Snapshots');
  if (start < 0) throw new Error('METRICS.md has no "## Snapshots" section');
  let first = start + 1;
  while (first < lines.length && !lines[first].startsWith('|')) first += 1;
  let end = first;
  while (end < lines.length && lines[end].startsWith('|')) end += 1;
  const show = (value) => (value === null || value === undefined ? '—' : String(value));
  const row = `| ${[
    snapshot.date,
    snapshot.stars,
    snapshot.forks,
    snapshot.views14d,
    snapshot.uniques14d,
    snapshot.downloads,
    snapshot.outsideContributors,
    snapshot.outsideIssues,
    snapshot.outsidePrs,
    snapshot.authorFollowers,
  ]
    .map(show)
    .join(' | ')} |`;
  const today = lines.slice(first + 2, end).findIndex((line) => line.startsWith(`| ${snapshot.date} `));
  if (today >= 0) lines[first + 2 + today] = row;
  else lines.splice(end, 0, row);
  const refStart = lines.findIndex((line) => line.trim() === '## Referrers (latest 14 days)');
  if (refStart >= 0) {
    let refEnd = refStart + 1;
    while (refEnd < lines.length && !lines[refEnd].startsWith('## ')) refEnd += 1;
    const body = snapshot.topReferrers.length
      ? snapshot.topReferrers.map((r) => `- ${r.referrer}: ${r.uniques} unique`).join('\n')
      : '- none yet';
    lines.splice(refStart + 1, refEnd - refStart - 1, '', `As of ${snapshot.date}:`, '', body, '');
  }
  writeFileSync(file, lines.join('\n'));
}

process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
