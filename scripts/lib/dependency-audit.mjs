// biome-ignore-all lint/suspicious/noConsole: a command-line script prints its report.
// The weekly dependency check (.github/workflows/dependency-audit.yml): asks the registry for known problems in the
// locked dependencies with `npm audit`, which installs nothing and runs no package script, and says which ones ship.
// What to do when it fails: docs/UPDATING-DEPENDENCIES.md, "The weekly check".
//
//   node scripts/lib/dependency-audit.mjs                 audits package-lock.json
//   node scripts/lib/dependency-audit.mjs <report.json>   reads a saved `npm audit --json` report instead
//
// Exit code: 0 nothing open, 1 findings, 2 the audit could not run (never a pass).
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Findings the maintainer accepted for a while: `[{ "id": "GHSA-…", "reason": "…", "until": "yyyy-mm-dd" }]`. */
export const ACCEPTED_FILE = join(ROOT, 'scripts/lib/accepted-advisories.json');

/** Below the job's own timeout, so a registry that hangs ends with a message. */
export const AUDIT_TIMEOUT_MS = 5 * 60 * 1000;

const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'];

/** Dev dependencies in the lockfile that are in the packages all the same: the desktop app runs on Electron. */
const SHIPPED_DEV_DEPENDENCIES = ['electron'];

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what} is not JSON: "${oneLine(text).slice(0, 200)}"`);
  }
}

/** The report of an `npm audit --json` that ran (a spawnSync result). Throws when it did not really audit. */
export function readReport({ error, signal, status, stdout, stderr = '' }) {
  if (error) throw new Error(`npm audit did not run: ${error.message}`);
  if (signal) throw new Error(`npm audit was stopped by ${signal}`);
  const report = parseJson(stdout || stderr, "npm audit's output");
  if (report?.error)
    throw new Error(
      `npm audit failed: ${report.error.summary || report.message || report.error.code || 'no reason given'}`,
    );
  if (report?.auditReportVersion !== 2 || typeof report.vulnerabilities !== 'object')
    throw new Error("npm audit's output is not an audit report of version 2");
  if (!report.metadata?.dependencies?.total) throw new Error('npm audit checked no dependencies');
  if (status !== 0 && Object.keys(report.vulnerabilities).length === 0)
    throw new Error(`npm audit ended with exit code ${status} but reported no finding`);
  return report;
}

/** Whether an installed copy is in what users get. A copy the lockfile does not know counts as shipped. */
function shipsAt(node, lockfile) {
  const name = node.split('node_modules/').at(-1);
  return !lockfile.packages[node]?.dev || SHIPPED_DEV_DEPENDENCIES.includes(name);
}

/** One finding per package and advisory, worst first. A package that is only affected through another is not repeated. */
export function findingsOf(report, lockfile) {
  const vulnerabilities = Object.values(report.vulnerabilities);
  const findings = new Map();
  for (const { name, via, nodes } of vulnerabilities) {
    const missing = via.find(
      (each) => typeof each !== 'object' && !Object.hasOwn(report.vulnerabilities, each),
    );
    if (missing !== undefined)
      throw new Error(`npm audit says ${name} is affected through ${missing}, not in the report`);
    for (const advisory of via.filter((each) => typeof each === 'object')) {
      const isLink = /^https:\/\/[^\s()<>|]+$/.test(advisory.url);
      if (!isLink && !advisory.source)
        throw new Error(`npm audit gives neither an address nor a number for a problem in ${name}`);
      const id = isLink ? advisory.url.split('/').at(-1) : `npm-${advisory.source}`;
      findings.set(`${name} ${id}`, {
        package: name,
        id,
        title: advisory.title,
        url: isLink ? advisory.url : undefined,
        severity: advisory.severity,
        ships: nodes.some((node) => shipsAt(node, lockfile)),
      });
    }
  }
  if (vulnerabilities.length > 0 && findings.size === 0)
    throw new Error('npm audit reported a vulnerable package but names no advisory');
  return [...findings.values()].sort(
    (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity),
  );
}

const isDate = (text) => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

/** The accepted findings, from the file's text. Throws on an entry without an id, a reason or a real end date. */
export function readAccepted(text) {
  const entries = parseJson(text, 'accepted-advisories.json');
  if (!Array.isArray(entries)) throw new Error('accepted-advisories.json must be a list');
  const ids = new Set();
  for (const [index, entry] of entries.entries()) {
    const where = `accepted-advisories.json, entry ${index + 1}:`;
    for (const field of ['id', 'reason'])
      if (typeof entry?.[field] !== 'string' || entry[field].trim() === '')
        throw new Error(`${where} "${field}" is missing`);
    if (!isDate(entry.until)) throw new Error(`${where} "until" must be a date, yyyy-mm-dd`);
    if (ids.has(entry.id)) throw new Error(`${where} ${entry.id} is listed twice`);
    ids.add(entry.id);
  }
  return entries;
}

/** Findings split into open and accepted on `today` (yyyy-mm-dd); an entry holds up to and including its end date. */
export function judge(findings, acceptedEntries, today) {
  const open = [];
  const accepted = [];
  for (const finding of findings) {
    const entry = acceptedEntries.find((each) => each.id === finding.id);
    if (!entry) open.push(finding);
    else if (entry.until < today) open.push({ ...finding, expired: entry.until });
    else accepted.push({ ...finding, reason: entry.reason, until: entry.until });
  }
  const unused = acceptedEntries
    .map((each) => each.id)
    .filter((id) => !findings.some((finding) => finding.id === id));
  return { open, accepted, unused };
}

/** Text from outside, safe in a Markdown table cell. */
const cell = (text) =>
  oneLine(text)
    .replace(/[\\|[\]`*_]/g, '\\$&')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const count = ({ length }) => `${length} known ${length === 1 ? 'problem' : 'problems'}`;

function tableOf(findings, extraHeader, extra) {
  const row = (cells) => `| ${cells.filter((each) => each !== undefined).join(' | ')} |`;
  return [
    row(['Package', 'Severity', 'Advisory', 'Where it is', extraHeader]),
    row(['---', '---', '---', '---', extraHeader && '---']),
    ...findings.map((finding) =>
      row([
        cell(finding.package),
        cell(finding.severity),
        `${finding.url ? `[${cell(finding.id)}](${finding.url})` : cell(finding.id)}: ${cell(finding.title)}${finding.expired ? ` (accepted until ${finding.expired}, now over)` : ''}`,
        finding.ships ? '**Ships with the app**' : 'Build tool only',
        extra?.(finding),
      ]),
    ),
  ];
}

/** The run's summary, in Markdown. */
export function summaryOf({ open, accepted, unused }) {
  const lines = ['## Dependency check', ''];
  if (open.length === 0) lines.push('No known problems are open in the locked dependencies.');
  else
    lines.push(
      `${count(open)} in the locked dependencies. What to do: docs/UPDATING-DEPENDENCIES.md, "The weekly check".`,
      '',
      ...tableOf(open),
    );
  if (accepted.length > 0)
    lines.push(
      '',
      '### Accepted for now',
      '',
      ...tableOf(accepted, 'Accepted', ({ reason, until }) => `Until ${until}: ${cell(reason)}`),
    );
  if (unused.length > 0)
    lines.push(
      '',
      `No longer found, so remove from accepted-advisories.json: ${unused.map(cell).join(', ')}.`,
    );
  return `${lines.join('\n')}\n`;
}

/** On GitHub the summary goes to the run's page; the log always has it. */
function print(summary, summaryFile) {
  console.log(summary);
  if (summaryFile) appendFileSync(summaryFile, summary);
}

const annotate = (message) =>
  console.log(`::error title=Dependency check::${oneLine(message).replaceAll('%', '%25')}`);

/** Offline, npm gives an empty report as if all were well, so a machine's own offline setting is overruled. */
function runAudit(spawn) {
  const args = ['audit', '--json', '--package-lock-only', '--include=dev', '--offline=false'];
  return spawn('npm', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
    timeout: AUDIT_TIMEOUT_MS,
  });
}

/** Runs the check and gives its exit code. */
export function main({
  savedReport,
  acceptedFile = ACCEPTED_FILE,
  spawn = spawnSync,
  summaryFile = process.env.GITHUB_STEP_SUMMARY,
}) {
  try {
    const accepted = readAccepted(readFileSync(acceptedFile, 'utf8'));
    const lockfile = parseJson(
      readFileSync(join(ROOT, 'package-lock.json'), 'utf8'),
      'package-lock.json',
    );
    const report = readReport(
      savedReport ? { status: 0, stdout: readFileSync(savedReport, 'utf8') } : runAudit(spawn),
    );
    const today = new Date().toISOString().slice(0, 10);
    const result = judge(findingsOf(report, lockfile), accepted, today);
    print(summaryOf(result), summaryFile);
    if (result.open.length === 0) return 0;
    const shipped = result.open.filter((each) => each.ships).length;
    annotate(
      `${count(result.open)}, ${shipped} in what ships with the app. See the run's summary.`,
    );
    return 1;
  } catch (error) {
    print(
      `## Dependency check\n\nThe audit could not run, so nothing was checked. This is not a clean result.\n\nReason: ${cell(error.message)}\n`,
      summaryFile,
    );
    annotate(`The audit could not run, so nothing was checked: ${error.message}`);
    return 2;
  }
}

// Node gives this module's real path but the path as typed in argv, which may go through a link.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))
  process.exitCode = main({ savedReport: process.argv[2] });
