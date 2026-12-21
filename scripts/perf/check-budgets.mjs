#!/usr/bin/env node
// biome-ignore-all lint/suspicious/noConsole: a command-line script prints its report.
// Runs the performance measurements on the built tree and compares each number with scripts/perf/budgets.json. Prints a
// before/now table (before is the baseline recorded with the budget) and exits 1 when any number is over its budget,
// naming it. Timings are printed, never gated: they are too noisy on shared machines.
//
// Usage: node scripts/perf/check-budgets.mjs [--only <group>[,<group>...]] [--desktop <folder>] [--record]
//   groups: bundle, snapshot, events, transcript, tools, text (all of them by default), and desktop (only when asked:
//   it needs the packages, which the release workflow builds).
//   --record writes the numbers measured now into budgets.json as their baselines, each budget 5% above. A pull
//   request that raises a budget says why in its description.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { shown, table } from './lib/report.mjs';

const BUDGETS = join(dirname(fileURLToPath(import.meta.url)), 'budgets.json');
const HEADROOM = 1.05;

/** Each group's script, by the name `--only` takes. */
const GROUPS = {
  bundle: './bundle-budget.mjs',
  snapshot: './snapshot-size.mjs',
  events: './event-traffic.mjs',
  transcript: './transcript-io.mjs',
  tools: './tool-cost.mjs',
  text: './agent-text-cost.mjs',
  desktop: './desktop-artifacts.mjs',
};
const DEFAULT_GROUPS = Object.keys(GROUPS).filter((group) => group !== 'desktop');

function optionsOf(argv) {
  const flagValue = (flag) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const only = flagValue('--only')?.split(',');
  const desktop = flagValue('--desktop');
  const groups = only ?? (desktop ? [...DEFAULT_GROUPS, 'desktop'] : DEFAULT_GROUPS);
  const unknown = groups.filter((group) => !(group in GROUPS));
  if (unknown.length > 0)
    throw new Error(
      `Unknown group: ${unknown.join(', ')}. Groups: ${Object.keys(GROUPS).join(', ')}.`,
    );
  return { groups, desktop, only: Boolean(only), record: argv.includes('--record') };
}

/** How a number compares with its budget, as the table's last column says it. */
function verdict(now, budget) {
  if (now === undefined) return 'not measured';
  if (!budget) return 'NO BUDGET';
  if (now > budget.max) return `OVER by ${(((now - budget.max) / budget.max) * 100).toFixed(1)}%`;
  return 'ok';
}

const options = optionsOf(process.argv.slice(2));
const budgets = JSON.parse(readFileSync(BUDGETS, 'utf8'));
const measured = {};
const timings = {};
for (const group of options.groups) {
  console.log(`\n== ${group}`);
  const { measure } = await import(GROUPS[group]);
  const result = await measure(group === 'desktop' && options.desktop ? [options.desktop] : []);
  for (const line of result.lines) console.log(line);
  Object.assign(measured, result.metrics);
  Object.assign(timings, result.timings ?? {});
}

const keys = [...new Set([...Object.keys(budgets), ...Object.keys(measured)])];
const rows = keys.map((key) => {
  const budget = budgets[key];
  const unit = budget?.unit ?? 'count';
  return {
    key,
    now: measured[key],
    budget,
    cells: [
      key,
      shown(budget?.baseline, unit),
      shown(measured[key], unit),
      shown(budget?.max, unit),
    ],
  };
});
console.log('\n== budgets');
for (const line of table(
  ['metric', 'before', 'now', 'budget', 'result'],
  rows
    .filter((row) => !options.only || row.now !== undefined)
    .map((row) => [...row.cells, verdict(row.now, row.budget)]),
)) {
  console.log(line);
}
if (Object.keys(timings).length > 0) {
  console.log('\nTimings (printed, never gated):');
  for (const [key, value] of Object.entries(timings))
    console.log(`  ${key}: ${shown(value, 'ms')}`);
}

if (options.record) {
  const unitOf = (key) => budgets[key]?.unit ?? (/\.bytes$|\.gz$/.test(key) ? 'bytes' : 'count');
  for (const [key, value] of Object.entries(measured)) {
    budgets[key] = { max: Math.ceil(value * HEADROOM), unit: unitOf(key), baseline: value };
  }
  const sorted = Object.fromEntries(Object.entries(budgets).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BUDGETS, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(
    `\nRecorded ${Object.keys(measured).length} baselines in ${BUDGETS}, each budget 5% above.`,
  );
  process.exit(0);
}

const over = rows
  .filter((row) => row.now !== undefined && row.budget && row.now > row.budget.max)
  .map((row) => row.key);
const unbudgeted = rows.filter((row) => row.now !== undefined && !row.budget).map((row) => row.key);
if (over.length > 0) console.error(`\nOver budget: ${over.join(', ')}`);
if (unbudgeted.length > 0)
  console.error(`\nNo budget in budgets.json for: ${unbudgeted.join(', ')}`);
if (over.length > 0 || unbudgeted.length > 0) process.exit(1);
console.log('\nEvery measured number is within its budget.');
// The office context the agent-text and tool measurements started may leave timers behind.
process.exit(0);
