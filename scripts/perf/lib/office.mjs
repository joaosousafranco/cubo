// Boots the built office (packages/core-api/dist) on a data folder of its own, and drives it over HTTP the way the
// console does. Every agent it runs is the fake ACP agent: never a real harness or this computer's credentials.
import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  assertFakeOfficeHome,
  assertTestOfficeHome,
  fakeHarnessRecord,
  seedFakeOfficeHome,
} from '../../lib/fake-office-home.mjs';
import { writeClosedTranscripts } from './transcripts.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const MAIN = join(ROOT, 'packages/core-api/dist/src/main.js');
export const FAKE_AGENT = join(ROOT, 'packages/core-api/test/fixtures/fake-acp-agent.mts');
export const REFERENCE_OFFICE = join(ROOT, 'scripts/perf/fixtures/reference-office');
/** The closed tasks' transcripts the reference office holds once copied, written then: see lib/transcripts.mjs. */
export const CLOSED_TRANSCRIPTS = join(ROOT, 'scripts/perf/fixtures/closed-transcripts.json');
export const PROJECT_NAMES = ['atlas', 'harbour', 'meadow'];

const require = createRequire(join(ROOT, 'packages/core-api/package.json'));
const TSX = pathToFileURL(require.resolve('tsx')).href;

/** Placeholders the committed fixture holds instead of this computer's paths, filled in when it is copied. */
const PLACEHOLDERS = () => ({
  '@@PERF_NODE@@': process.execPath,
  '@@PERF_TSX@@': TSX,
  '@@PERF_FAKE_AGENT@@': FAKE_AGENT,
});

/** What `harnesses.create` takes to run the fake agent. */
export function fakeHarness(name, env = {}) {
  return { name, command: process.execPath, args: ['--import', TSX, FAKE_AGENT], env };
}

/**
 * Makes `dataDir` an office whose office harness is the fake agent before anything boots on it: a folder without
 * settings is new, so it is seeded; a copied one must already name the fake agent. Fails otherwise, so no helper can open
 * a floor on this computer's real agent.
 */
export async function ensureFakeOffice(dataDir) {
  await assertTestOfficeHome(dataDir);
  const settings = join(dataDir, 'global', 'settings.json');
  if (!(await readFile(settings, 'utf8').catch(() => ''))) {
    const { args } = fakeHarness('Fake agent');
    await seedFakeOfficeHome(dataDir, fakeHarnessRecord({ args }));
  }
  await assertFakeOfficeHome(dataDir);
}

/** A folder a floor opens: a git repository with one commit, as a project is. */
export async function makeProject(path) {
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, 'README.md'),
    `# ${path.split(/[\\/]/).pop()}\n\nA synthetic project.\n`,
  );
  const git = (...args) => execFileSync('git', args, { cwd: path, stdio: 'ignore' });
  git('init', '--quiet', '--initial-branch=main');
  git('add', '.');
  git(
    '-c',
    'user.name=Perf',
    '-c',
    'user.email=perf@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '-m',
    'Start',
  );
}

/** Writes `text` into JSON as a string's inside, so Windows' backslashes stay valid. */
const inJson = (text) => JSON.stringify(text).slice(1, -1);

async function* filesUnder(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* filesUnder(path);
    else yield path;
  }
}

/** Replaces each key of `swaps` with its value, in every JSON file under `folder`. */
export async function swapInJsonFiles(folder, swaps) {
  for await (const path of filesUnder(folder)) {
    if (!path.endsWith('.json')) continue;
    const before = await readFile(path, 'utf8');
    let after = before;
    for (const [from, to] of Object.entries(swaps)) after = after.split(from).join(to);
    if (after !== before) await writeFile(path, after);
  }
}

/** A fresh copy of the reference office, with its closed transcripts written, its projects made and this computer's
 * paths filled in. Nothing is left in the temp folder when a step fails. */
export async function copyReferenceOffice() {
  const root = await mkdtemp(join(tmpdir(), 'cubo-perf-'));
  const dataDir = join(root, 'data');
  const dispose = () => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  let copied = false;
  try {
    await cp(REFERENCE_OFFICE, dataDir, { recursive: true });
    await writeClosedTranscripts(dataDir, CLOSED_TRANSCRIPTS);
    const swaps = Object.fromEntries(
      Object.entries(PLACEHOLDERS()).map(([key, value]) => [key, inJson(value)]),
    );
    for (const name of PROJECT_NAMES) {
      const project = join(root, 'projects', name);
      await makeProject(project);
      swaps[`@@PERF_PROJECT_${name}@@`] = inJson(project);
    }
    await swapInJsonFiles(dataDir, swaps);
    copied = true;
    return { root, dataDir, dispose };
  } finally {
    if (!copied) await dispose();
  }
}

/** The placeholders to put back in place of this computer's paths, longest first. */
export function placeholdersFor(projects) {
  const swaps = Object.entries(PLACEHOLDERS()).map(([key, value]) => [inJson(value), key]);
  for (const [name, path] of Object.entries(projects))
    swaps.push([inJson(path), `@@PERF_PROJECT_${name}@@`]);
  return Object.fromEntries(swaps.sort((a, b) => b[0].length - a[0].length));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The office's environment: this one, without what would make it think an agent started it, and on `dataDir`. */
function officeEnvironment(dataDir, extra) {
  const env = { ...process.env, CUBO_HOME: dataDir, LOG_LEVELS: 'warn,error,fatal', ...extra };
  for (const name of [
    'AI_AGENT',
    'CLAUDECODE',
    'CUBO_DATA_DIR',
    'XP_OFFICE_HOME',
    'CUBO_PORT',
    'XP_OFFICE_PORT',
  ]) {
    delete env[name];
  }
  return env;
}

/**
 * Pairs a console the way the desktop app does: asks the office over its process channel for a console link, and swaps
 * the launch code in it for the key the commands that need the paired console take.
 */
async function pairConsole(child, base, token) {
  const link = new Promise((resolve) =>
    child.on('message', (message) => {
      if (message?.kind === 'console-link') resolve(message.url);
    }),
  );
  child.send({ kind: 'open-console' });
  const url = await Promise.race([
    link,
    sleep(15_000).then(() => {
      throw new Error('The office gave no console link');
    }),
  ]);
  const answer = await fetch(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ code: new URL(url).hash.replace(/^#pair=/, '') }),
  });
  if (!answer.ok) throw new Error(`Pairing answered ${answer.status}`);
  const paired = await answer.json();
  if (paired.token !== token) throw new Error('Pairing answered another token');
  return paired.key;
}

/** Starts `node dist/src/main.js` on `dataDir` (its office harness the fake agent, or it refuses), and waits until it answers with its token. */
export async function bootOffice(dataDir, { env = {}, onOutput } = {}) {
  await ensureFakeOffice(dataDir);
  const port = await freePort();
  const child = spawn(process.execPath, [MAIN, '--port', String(port), '--no-open'], {
    env: officeEnvironment(dataDir, env),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk;
    onOutput?.(String(chunk));
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const base = `http://127.0.0.1:${port}`;
  const tokenPath = join(dataDir, 'global', 'token');
  let token = '';
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`The office stopped while starting:\n${output}`);
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error(`The office did not start within a minute:\n${output}`);
    }
    token = (await readFile(tokenPath, 'utf8').catch(() => '')).trim();
    if (token) {
      const answer = await fetch(`${base}/api/snapshot`, {
        headers: { authorization: `Bearer ${token}` },
      }).catch(() => undefined);
      if (answer?.ok) break;
    }
    await sleep(200);
  }
  const key = await pairConsole(child, base, token);
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'cubo-console-key': key,
    origin: base,
  };
  return {
    base,
    token,
    output: () => output,
    async get(path) {
      const answer = await fetch(`${base}${path}`, { headers });
      if (!answer.ok) throw new Error(`GET ${path} answered ${answer.status}`);
      return answer;
    },
    /** Runs a command; its value, or an error with the failure it answered. */
    async run(name, body = {}) {
      const answer = await fetch(`${base}/api/commands/${name}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const result = await answer.json();
      if (!result.ok)
        throw new Error(`${name} failed: ${JSON.stringify(result.failure ?? result)}`);
      return result.value;
    },
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      const stopped = await Promise.race([
        exited.then(() => true),
        sleep(15_000).then(() => false),
      ]);
      if (!stopped) {
        child.kill('SIGKILL');
        await exited;
      }
    },
  };
}

/** Waits until `check` gives something other than undefined, or fails after `timeoutMs`. */
export async function waitFor(check, { timeoutMs = 60_000, what = 'a condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(100);
  }
}
