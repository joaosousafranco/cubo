// The one step every script that boots an office outside the unit tests takes first: a data folder (CUBO_HOME) whose
// office harness is the fake ACP agent, so opening a floor (which starts the office interview) never runs this
// computer's real agent with its credentials. The office keeps its product default; only the folder a script boots on
// is seeded: `global/harnesses.json` gets the fake agent and `global/settings.json` names it the office harness.
//
//   import { seedFakeOfficeHome, assertFakeOfficeHome } from './fake-office-home.mjs';
//   node scripts/lib/fake-office-home.mjs seed  <data folder> [agent file]   writes the seed
//   node scripts/lib/fake-office-home.mjs check <data folder>                fails unless the office harness is fake
import { access, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const FAKE_AGENT = join(ROOT, 'packages/core-api/test/fixtures/fake-acp-agent.mts');
export const FAKE_HARNESS_ID = 'fake-acp-agent';

/** The agents a test office may run: the fake ACP agent, and the recording scripts' demo agent built from it. */
const ALLOWED_AGENT_FILES = /^(fake|demo)-acp-agent\.mts$/;

/** A folder outside the system temp folder is a test office home only when it holds this file. */
export const TEST_HOME_MARKER = '.cubo-test-home';

/** `path` with symlinks resolved, also when its last parts do not exist yet (they are kept as written). */
async function realPathOf(path) {
  const absolute = resolve(path);
  try {
    return await realpath(absolute);
  } catch (error) {
    if (error?.code !== 'ENOENT' || dirname(absolute) === absolute) throw error;
    return join(await realPathOf(dirname(absolute)), basename(absolute));
  }
}

const isInside = (folder, parent) => {
  const path = relative(parent, folder);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

/**
 * Throws unless `dataDir` is a folder a test office may be written into: inside the system temp folder, or marked with
 * `.cubo-test-home`. Never this computer's real home (`~/.cubo`), and never when CUBO_HOME names another folder.
 */
export async function assertTestOfficeHome(dataDir) {
  const folder = await realPathOf(dataDir);
  if (isInside(folder, await realPathOf(join(homedir(), '.cubo'))))
    throw new Error(
      `${dataDir} is this computer's real office home; refusing to write a fake office into it.`,
    );
  const configured = process.env.CUBO_HOME;
  if (configured && (await realPathOf(configured)) !== folder)
    throw new Error(
      `CUBO_HOME is ${configured}, not ${dataDir}; refusing to write a fake office somewhere else.`,
    );
  if (isInside(folder, await realPathOf(tmpdir()))) return;
  const marked = await access(join(folder, TEST_HOME_MARKER)).then(
    () => true,
    () => false,
  );
  if (!marked)
    throw new Error(
      `${dataDir} is neither inside ${tmpdir()} nor marked with a ${TEST_HOME_MARKER} file; refusing to write a fake office into it.`,
    );
}

async function readJson(path, whenMissing) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return whenMissing;
    throw error;
  }
}

/** The fake agent as a stored harness. `args` are what follows `command`; the agent file is the last of them. */
export function fakeHarnessRecord({
  command = process.execPath,
  args = [FAKE_AGENT],
  env = {},
} = {}) {
  return {
    id: FAKE_HARNESS_ID,
    name: 'Fake agent',
    description: '',
    launch: { kind: 'command', command, args },
    env,
    modeMap: {},
    builtIn: false,
  };
}

/**
 * Writes the fake agent into `dataDir` as a harness and as the office harness, keeping whatever else the folder holds.
 * Refuses a folder that is not a test home (see assertTestOfficeHome). Returns the harness id.
 */
export async function seedFakeOfficeHome(dataDir, harness = fakeHarnessRecord()) {
  await assertTestOfficeHome(dataDir);
  const global = join(dataDir, 'global');
  await mkdir(global, { recursive: true });
  const harnessesPath = join(global, 'harnesses.json');
  const harnesses = (await readJson(harnessesPath, [])).filter((each) => each.id !== harness.id);
  await writeFile(harnessesPath, `${JSON.stringify([...harnesses, harness], null, 2)}\n`);
  const settingsPath = join(global, 'settings.json');
  const settings = await readJson(settingsPath, {});
  await writeFile(
    settingsPath,
    `${JSON.stringify({ ...settings, officeHarnessId: harness.id }, null, 2)}\n`,
  );
  return harness.id;
}

/** Why `dataDir`'s office harness is not a test agent, or undefined when it is one. */
export async function fakeOfficeHomeProblem(dataDir) {
  const global = join(dataDir, 'global');
  const settings = await readJson(join(global, 'settings.json'), {});
  const id = settings.officeHarnessId;
  if (typeof id !== 'string' || id === '')
    return `${dataDir} names no office harness, so the office would use its default, the real Claude Code.`;
  const harnesses = await readJson(join(global, 'harnesses.json'), []);
  const harness = harnesses.find((each) => each.id === id);
  if (!harness) return `${dataDir}'s office harness "${id}" is not one of its harnesses.`;
  const launch = harness.launch;
  const runsNode =
    launch?.kind === 'command' &&
    (launch.command === process.execPath || /^node(\.exe)?$/i.test(basename(launch.command ?? '')));
  const files = runsNode ? launch.args.map((a) => basename(a)) : [];
  if (!files.some((file) => ALLOWED_AGENT_FILES.test(file)))
    return `${dataDir}'s office harness "${harness.name}" is not the fake ACP agent (fake-acp-agent.mts).`;
  return undefined;
}

/** Throws unless `dataDir`'s office harness is the fake agent: the check every booting helper runs before it starts. */
export async function assertFakeOfficeHome(dataDir) {
  const problem = await fakeOfficeHomeProblem(dataDir);
  if (problem) throw new Error(problem);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [action, dataDir, agent] = process.argv.slice(2);
  if (!dataDir || (action !== 'seed' && action !== 'check')) {
    process.stderr.write('usage: fake-office-home.mjs <seed|check> <data folder> [agent file]\n');
    process.exit(2);
  }
  try {
    if (action === 'seed')
      await seedFakeOfficeHome(dataDir, fakeHarnessRecord(agent ? { args: [agent] } : {}));
    await assertFakeOfficeHome(dataDir);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
