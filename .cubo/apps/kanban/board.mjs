#!/usr/bin/env node
// The kanban board of the floor: cards in Todo, In progress and Done, kept in .cubo/kanban.json.
// Node only, no dependencies. Every verb prints the whole board as JSON, except `brief`, which prints the lead's brief.
// Errors go to stderr with exit code 1.
//
//   node .cubo/apps/kanban/board.mjs state
//   node .cubo/apps/kanban/board.mjs add <card.md> | --stdin --by <name> [--design <designId>]
//   node .cubo/apps/kanban/board.mjs brief [<id>]        (no id: read from the CUBO_INPUT env var; changes nothing)
//   node .cubo/apps/kanban/board.mjs start <id> --by <lead>   (the lead moves a Todo card to In progress)
//   node .cubo/apps/kanban/board.mjs check <id> <n> --by <lead>              (verification point n passes)
//   node .cubo/apps/kanban/board.mjs uncheck <id> <n> --by <lead>            (back to waiting)
//   node .cubo/apps/kanban/board.mjs fail <id> <n> "<reason>" --by <lead>    (point n failed; check clears it)
//   node .cubo/apps/kanban/board.mjs ask <id> "<question>" --by <lead>       (an open question for the user)
//   node .cubo/apps/kanban/board.mjs answered <id> --by <lead>               (the question is answered)
//   node .cubo/apps/kanban/board.mjs done <id> --by <lead>   (only when all six verification points pass)
//   node .cubo/apps/kanban/board.mjs clear-done
//
// --by is required on add, on start and on every verb that changes a card's progress; clear-done is the user's, from
// the page. A name is not "unknown" (in any case) and does not start with "--": that is the next option, not a name.
//
// A card file is markdown: a "# <title>" line, then the sections in SECTIONS below. `add` refuses a card whose title
// or any required section is missing or blank (the ready gate); "N/A" and a short reason counts as filled.
//
// The board lives in the floor's folder. Run from a git worktree of the floor (where a lead works), it still finds the
// floor's board: the main checkout's .cubo/kanban.json. KANBAN_FILE names another file, for trying it out.

import { randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_TITLE = 120;
const MAX_SECTION = 4000;
const MAX_FILE = 60000;
const MAX_NAME = 80;
const MAX_REASON = 500;
const MAX_QUESTION = 1000;
const ID = /^[a-z0-9]{6}$/;
const DESIGN_ID = /^[A-Za-z0-9_-]{1,100}$/;
const BARE_NA = /^n\/?a[\s.:;,\-\u2013\u2014]*$/i;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10000;
/** The board file's format. A board with no version is this one; a board of another version is read but not written. */
const VERSION = 1;
/** A card's sections, in the order a card file and the lead's brief have them. */
const SECTIONS = [
  { key: 'what', heading: 'What', required: true },
  { key: 'why', heading: 'Why', required: true },
  { key: 'how', heading: 'How', required: true },
  { key: 'acceptanceCriteria', heading: 'Acceptance Criteria', required: true },
  { key: 'assumptions', heading: 'Assumptions', required: true },
  { key: 'risks', heading: 'Risks / Alternatives', required: true },
  { key: 'tradeoffs', heading: 'Tradeoffs', required: true },
  { key: 'dependencies', heading: 'Dependencies', required: false },
  { key: 'estimate', heading: 'Estimate', required: false },
  { key: 'security', heading: 'Security', required: false },
];
/**
 * The done checklist every card gets: its verification points. `done` waits until each one passes. Points 2, 3 and 6
 * are marked automatic (a check a tool can run); for now that is only a label, the lead still marks every point.
 */
const DOD = [
  'Every acceptance criterion is met, with evidence.',
  'Builds, lint and typecheck pass with no new warnings.',
  'A test that fails without the change and passes with it; the suite passes.',
  'Reviewed for correctness, simplicity, naming, security (OWASP Top 10), performance and architecture.',
  'Docs updated where behaviour or setup changed.',
  'No secrets, credentials or personal data committed.',
];
const AUTO = [false, true, true, false, false, true];
const STATES = { wait: 'waiting', ok: 'passed', fail: 'failed' };
const USAGE = [
  'Usage: node .cubo/apps/kanban/board.mjs <verb>',
  '  state',
  '  add <card.md> | --stdin --by <name> [--design <designId>]',
  "  brief [<id>]   (no id: reads CUBO_INPUT; prints the lead's brief, changes nothing)",
  '  start <id> --by <lead>',
  '  check <id> <n> | uncheck <id> <n> --by <lead>   (n: 1 to 6)',
  '  fail <id> <n> "<reason>" --by <lead>',
  '  ask <id> "<question>" --by <lead>',
  '  answered <id> --by <lead>',
  '  done <id> --by <lead>',
  '  clear-done',
].join('\n');

class BoardError extends Error {}

/** The floor's folder: the main checkout when run from one of its git worktrees, else the nearest git root, else here. */
function floorFolder(from) {
  let folder = resolve(from);
  for (;;) {
    const git = join(folder, '.git');
    if (existsSync(git)) {
      if (statSync(git).isDirectory()) return folder;
      const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(git, 'utf8'));
      if (!pointer) return folder;
      const gitdir = resolve(folder, pointer[1].trim());
      const marker = `${sep}.git${sep}worktrees${sep}`;
      const at = gitdir.lastIndexOf(marker);
      return at < 0 ? folder : gitdir.slice(0, at);
    }
    const parent = dirname(folder);
    if (parent === folder) return resolve(from);
    folder = parent;
  }
}

function boardFile() {
  const named = process.env.KANBAN_FILE;
  if (named) return isAbsolute(named) ? named : resolve(named);
  return join(floorFolder(process.cwd()), '.cubo', 'kanban.json');
}

/**
 * Reads the board. A verb that changes it passes `changing`: then a board of a version this copy does not know is
 * refused at once, before any of the verb's own rules looks at its cards.
 */
function read(file, { changing = false } = {}) {
  if (!existsSync(file)) return { tasks: [] };
  let board;
  try {
    board = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new BoardError(`The board ${file} is not valid JSON; fix or remove it.`);
  }
  // The version first: a newer board in a shape this copy does not know needs a newer copy, not a fix.
  const known = board?.version === undefined || board.version === VERSION;
  if (!known && changing) throw unknownVersion(file, board.version, 'does not change it');
  const cards = Array.isArray(board?.tasks) && board.tasks.every(isCard);
  if (!known && !cards) throw unknownVersion(file, board.version, 'cannot read it');
  if (!board || !Array.isArray(board.tasks)) {
    throw new BoardError(`The board ${file} has no "tasks" list; fix or remove it.`);
  }
  if (!cards) {
    const n = board.tasks.findIndex((task) => !isCard(task)) + 1;
    throw new BoardError(
      `The board ${file} is not valid; fix or remove it. Entry ${n} of its "tasks" list is not a card.`,
    );
  }
  return board;
}

function isCard(task) {
  return task !== null && typeof task === 'object' && !Array.isArray(task);
}

function unknownVersion(file, version, refusal) {
  return new BoardError(
    `The board ${file} is version ${JSON.stringify(version)}; this copy of the kanban app knows version ${VERSION}, so it ${refusal}. Update .cubo/apps/kanban/board.mjs.`,
  );
}

/**
 * Writes the board whole or not at all: a temp file beside it, then a rename over it. Refuses a board of a version
 * this copy does not know, so an older copy never rewrites a newer board in its own format. Returns the board as written,
 * with its version, so what a verb prints is what the file has.
 */
function write(file, board) {
  if (board.version !== undefined && board.version !== VERSION) {
    throw unknownVersion(file, board.version, 'does not change it');
  }
  mkdirSync(dirname(file), { recursive: true });
  const saved = { version: VERSION, ...board };
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  return saved;
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.mtimeMs === b.mtimeMs;
}

/**
 * Removes a lock seen as stale only if it is still that lock: another agent may have taken it over and made a fresh
 * one in the meantime. The lock is moved aside first (one atomic step), then looked at; a fresh one goes back.
 * A race of microseconds is left: while a fresh lock is aside, a third agent can take the board (then the fresh lock
 * does not go back and two agents hold it at once), or the fresh lock's holder can finish (then the lock that goes
 * back is an orphan, taken over once it is stale). Both need a lock seen as stale, so a change of over LOCK_STALE_MS.
 */
function removeStaleLock(lock, seen) {
  const aside = `${lock}.${process.pid}.${randomBytes(4).toString('hex')}.stale`;
  try {
    renameSync(lock, aside);
  } catch {
    return; // It went away already.
  }
  if (!sameFile(statSync(aside), seen)) {
    try {
      linkSync(aside, lock); // Put the fresh lock back, unless yet another lock has taken its place.
    } catch {
      // Another lock holds the board now.
    }
  }
  rmSync(aside, { force: true });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Runs a change with the board locked, so two agents adding at once both keep their cards. */
function withLock(file, change) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const until = Date.now() + LOCK_WAIT_MS;
  let handle;
  for (;;) {
    try {
      handle = openSync(lock, 'wx');
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const seen = statSync(lock);
        if (Date.now() - seen.mtimeMs > LOCK_STALE_MS) removeStaleLock(lock, seen);
      } catch {
        // The lock went away between the two calls: try again.
      }
      if (Date.now() > until) throw new BoardError('The board is busy; try again in a moment.');
      sleep(50);
    }
  }
  try {
    return change();
  } finally {
    // Remove the lock only if it is still ours: a change that took longer than LOCK_STALE_MS may have lost it.
    // Closed before it is removed, as Windows does not remove a file that is still open.
    let ours = false;
    try {
      ours = sameFile(fstatSync(handle), statSync(lock));
    } catch {
      // The lock is gone already.
    }
    closeSync(handle);
    if (ours) rmSync(lock, { force: true });
  }
}

function newId(tasks) {
  for (;;) {
    const id = randomBytes(4).readUInt32BE(0).toString(36).padStart(6, '0').slice(-6);
    if (!tasks.some((task) => task.id === id)) return id;
  }
}

function idFrom(value) {
  const id = (value ?? '').trim();
  if (!id) throw new BoardError('Say which card: its id.');
  if (!ID.test(id)) throw new BoardError(`"${id.slice(0, 40)}" is not a card id.`);
  return id;
}

function find(board, id) {
  const task = board.tasks.find((each) => each.id === id);
  if (!task) throw new BoardError(`No card has the id ${id}.`);
  return task;
}

/** Reads `add`'s words: one card file or --stdin, --by (required) and --design. */
function parseAdd(args) {
  const files = [];
  let by;
  let designId;
  let stdin = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--by') {
      by = nameFrom(args[i + 1]);
      i += 1;
    } else if (args[i] === '--design') {
      designId = (args[i + 1] ?? '').trim();
      i += 1;
      if (!DESIGN_ID.test(designId) || designId.startsWith('--')) {
        throw new BoardError(
          '--design takes a design id: letters, digits, "-" and "_", as designs_list shows it.',
        );
      }
    } else if (args[i] === '--stdin') {
      stdin = true;
    } else {
      files.push(args[i]);
    }
  }
  if (files.length + (stdin ? 1 : 0) !== 1) {
    throw new BoardError(
      files.length + (stdin ? 1 : 0) === 0
        ? `add takes a card file (or --stdin) in the card template.\n${USAGE}`
        : 'add takes one card file, or --stdin, not both or more.',
    );
  }
  if (!by) throw missingBy('add', 'who added the card');
  let text;
  try {
    text = readFileSync(stdin ? 0 : files[0], 'utf8');
  } catch {
    throw new BoardError(
      `Cannot read the card file ${stdin ? 'from stdin' : files[0]}. add takes a markdown file in the card template of .cubo/apps/kanban/APP.md.`,
    );
  }
  if (text.length > MAX_FILE)
    throw new BoardError(`A card file has at most ${MAX_FILE} characters.`);
  return { card: readCard(text), by, designId };
}

/** A heading's name as written, folded so "Risks/Alternatives" and "risks / alternatives" are the same. */
function fold(name) {
  return name
    .toLowerCase()
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The card a markdown file describes, when it passes the ready gate. */
function readCard(text) {
  let title;
  let current;
  const found = new Map();
  let fenced = false;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,2})(?:\s+(.*?))?\s*$/.exec(line);
    if (heading?.[1] === '#' && title === undefined && !current) {
      title = (heading[2] ?? '').trim();
    } else if (heading?.[1] === '##') {
      const written = (heading[2] ?? '').trim();
      const section = SECTIONS.find((each) => fold(each.heading) === fold(written));
      if (!section) {
        throw new BoardError(
          `Unknown section "${written.slice(0, 60)}". A card has: ${SECTIONS.map((each) => each.heading).join(', ')}.`,
        );
      }
      if (found.has(section.key))
        throw new BoardError(`The section "${section.heading}" appears twice.`);
      current = section;
      found.set(section.key, []);
    } else if (current) {
      found.get(current.key).push(line);
    }
  }
  const card = {};
  const missing = [];
  if (!title) missing.push('Title');
  else if (title.length > MAX_TITLE)
    throw new BoardError(`A card's title has 1 to ${MAX_TITLE} characters.`);
  for (const section of SECTIONS) {
    const value = (found.get(section.key) ?? []).join('\n').trim();
    if (value.length > MAX_SECTION) {
      throw new BoardError(`${section.heading} has at most ${MAX_SECTION} characters.`);
    }
    if (BARE_NA.test(value)) missing.push(`${section.heading} (N/A needs a short reason)`);
    else if (value) card[section.key] = value;
    else if (section.required) missing.push(section.heading);
  }
  if (missing.length > 0) {
    throw new BoardError(
      `The card is not ready; these are missing or blank: ${missing.join(', ')}.\n` +
        'Fill each one, or write N/A and a short reason. The template is in .cubo/apps/kanban/APP.md.',
    );
  }
  return { title, ...card };
}

function freshChecklist() {
  return DOD.map((text, index) => ({ text, state: 'wait', auto: AUTO[index] }));
}

/**
 * A card's six verification points, from the master list: a saved point gives its text, its state and its reason when
 * it failed; a missing or broken point is waiting; a tick from before points had states (done: true) has passed.
 */
function checklist(task) {
  const saved = Array.isArray(task.dod) ? task.dod : [];
  return DOD.map((text, index) => {
    const item = saved[index] && typeof saved[index] === 'object' ? saved[index] : {};
    const known = typeof item.state === 'string' && Object.hasOwn(STATES, item.state);
    const state = known ? item.state : item.done === true ? 'ok' : 'wait';
    const reason =
      state === 'fail' && typeof item.reason === 'string' ? { reason: item.reason } : {};
    return {
      text: typeof item.text === 'string' ? item.text : text,
      state,
      auto: AUTO[index],
      ...reason,
    };
  });
}

/**
 * The name `--by` gives: 1 to MAX_NAME characters, not "unknown" (the placeholder of cards from before names were
 * required) and not the next option, such as "--design".
 */
function nameFrom(value) {
  const name = (value ?? '').trim();
  if (
    !name ||
    name.length > MAX_NAME ||
    name.toLowerCase() === 'unknown' ||
    name.startsWith('--')
  ) {
    throw new BoardError(
      `--by takes a name of 1 to ${MAX_NAME} characters, not "unknown" and not starting with "--".`,
    );
  }
  return name;
}

function missingBy(verb, what) {
  return new BoardError(
    `${verb} needs --by <your name>, so the board shows ${what}. Add --by <your name> and run it again.`,
  );
}

/** Splits `--by <name>` from a verb's other words; a verb that changes a card's progress needs it. */
function withBy(verb, args) {
  const words = [];
  let by;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--by') {
      by = nameFrom(args[i + 1]);
      i += 1;
    } else {
      words.push(args[i]);
    }
  }
  if (!by) throw missingBy(verb, 'who changed the card');
  return { words, by };
}

function textFrom(value, what, max) {
  const text = (value ?? '').trim();
  if (!text || text.length > max)
    throw new BoardError(`Say it with a ${what} of 1 to ${max} characters.`);
  return text;
}

function itemFrom(value) {
  const n = Number((value ?? '').trim());
  if (!Number.isInteger(n) || n < 1 || n > DOD.length) {
    throw new BoardError(`Say which checklist item: an item number from 1 to ${DOD.length}.`);
  }
  return n;
}

function brief(task) {
  const command = 'node .cubo/apps/kanban/board.mjs';
  const sections = SECTIONS.filter((section) => task[section.key]).map(
    (section) => `## ${section.heading}\n${task[section.key]}\n`,
  );
  return [
    `Lead kanban card ${task.id}: ${task.title}`,
    '',
    ...sections,
    ...(task.designId
      ? [`Design: ${task.designId} (read it with the office's design_read tool)`, '']
      : []),
    `First, take the card: ${command} start ${task.id} --by <your name>`,
    'If `start` is refused, another lead has this card: stop and say so. Do not touch it.',
    '',
    'Then build it as a normal delivery. Mark each verification point when it is true, with evidence, and say who you are',
    'with --by. Points marked automatic are ones a tool can check (build, tests, a secret scan); still mark them.',
    ...checklist(task).map(
      (item, index) =>
        `${index + 1}. ${item.text} (${item.auto ? 'automatic' : 'agent'})\n` +
        `   Pass: ${command} check ${task.id} ${index + 1} --by <your name>`,
    ),
    `A point that does not hold: ${command} fail ${task.id} <n> "<reason>" --by <your name>`,
    'Fix it, then check it again.',
    `When you need the user to decide something, ask on the board as well as in your task:`,
    `   ${command} ask ${task.id} "<question>" --by <your name>`,
    `and once it is answered: ${command} answered ${task.id} --by <your name>`,
    `When all six pass, run: ${command} done ${task.id} --by <your name>`,
  ].join('\n');
}

/** Runs one verb; what it prints. */
function run(verb, args) {
  const file = boardFile();
  const now = () => new Date().toISOString();
  // Version first; a board saved before it had one is version VERSION.
  const show = (board) => JSON.stringify({ version: VERSION, ...board });
  switch (verb) {
    case 'state':
      return show(read(file));
    case 'add': {
      const { card, by, designId } = parseAdd(args);
      return withLock(file, () => {
        const board = read(file, { changing: true });
        board.tasks.push({
          id: newId(board.tasks),
          status: 'todo',
          ...card,
          ...(designId ? { designId } : {}),
          dod: freshChecklist(),
          createdBy: by,
          createdAt: now(),
          startedAt: null,
          doneAt: null,
        });
        return show(write(file, board));
      });
    }
    case 'brief': {
      // The Start button's command: the lead's brief for a card in Todo, with the board left as it is.
      const id = idFrom(args[0] ?? process.env.CUBO_INPUT);
      const task = find(read(file), id);
      if (task.status !== 'todo') {
        throw new BoardError(`Card ${id} is ${task.status}; only a card in Todo can be briefed.`);
      }
      return brief(task);
    }
    case 'start': {
      // The lead's own move, once it has the brief: the card goes to In progress with the lead's name on it.
      const { words, by } = withBy(verb, args);
      const id = idFrom(words[0]);
      return withLock(file, () => {
        const board = read(file, { changing: true });
        const task = find(board, id);
        if (task.status !== 'todo') {
          throw new BoardError(`Card ${id} is ${task.status}; only a card in Todo can start.`);
        }
        task.status = 'in-progress';
        task.startedAt = now();
        task.lead = by;
        return show(write(file, board));
      });
    }
    case 'check':
    case 'uncheck':
    case 'fail': {
      const { words, by } = withBy(verb, args);
      const id = idFrom(words[0]);
      const n = itemFrom(words[1]);
      const reason = verb === 'fail' ? textFrom(words[2], 'reason', MAX_REASON) : undefined;
      return withLock(file, () => {
        const board = read(file, { changing: true });
        const task = find(board, id);
        if (task.status !== 'in-progress') {
          throw new BoardError(
            `Card ${id} is ${task.status}; only a card In progress has its verification points marked.`,
          );
        }
        task.dod = checklist(task);
        const { reason: _reason, ...item } = task.dod[n - 1];
        task.dod[n - 1] = {
          ...item,
          state: verb === 'check' ? 'ok' : verb === 'fail' ? 'fail' : 'wait',
          ...(reason ? { reason } : {}),
        };
        task.lead = by;
        return show(write(file, board));
      });
    }
    case 'ask': {
      const { words, by } = withBy(verb, args);
      const id = idFrom(words[0]);
      const text = textFrom(words[1], 'question', MAX_QUESTION);
      return withLock(file, () => {
        const board = read(file, { changing: true });
        const task = find(board, id);
        if (task.status === 'done')
          throw new BoardError(`Card ${id} is done; it has nothing left to ask.`);
        task.question = { text, askedAt: now() };
        task.lead = by;
        return show(write(file, board));
      });
    }
    case 'answered': {
      const { words, by } = withBy(verb, args);
      const id = idFrom(words[0]);
      return withLock(file, () => {
        const board = read(file, { changing: true });
        const task = find(board, id);
        if (!task.question) return show(board);
        delete task.question;
        task.lead = by;
        return show(write(file, board));
      });
    }
    case 'done': {
      const { words, by } = withBy(verb, args);
      const id = idFrom(words[0]);
      return withLock(file, () => {
        const board = read(file, { changing: true });
        const task = find(board, id);
        if (task.status === 'todo') {
          throw new BoardError(`Card ${id} is still in Todo; start it before it can be done.`);
        }
        if (task.status === 'in-progress') {
          const left = checklist(task)
            .map((item, index) => ({ ...item, n: index + 1 }))
            .filter((item) => item.state !== 'ok');
          if (left.length > 0) {
            throw new BoardError(
              [
                `Card ${id} has ${left.length} verification ${left.length === 1 ? 'point' : 'points'} left:`,
                ...left.map(
                  (item) =>
                    `${item.n}. ${item.text} (${item.state === 'fail' ? `failed: ${item.reason ?? ''}` : 'waiting'})`,
                ),
                `Pass each when it is true: node .cubo/apps/kanban/board.mjs check ${id} <n> --by <your name>`,
              ].join('\n'),
            );
          }
          task.status = 'done';
          task.doneAt = now();
          task.lead = by;
          return show(write(file, board));
        }
        return show(board);
      });
    }
    case 'clear-done':
      return withLock(file, () => {
        const board = read(file, { changing: true });
        board.tasks = board.tasks.filter((task) => task.status !== 'done');
        return show(write(file, board));
      });
    default:
      throw new BoardError(verb ? `Unknown verb "${verb}".\n${USAGE}` : USAGE);
  }
}

/** True when this file is the command being run, not a module a test imports. */
function isMain() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const [verb, ...args] = process.argv.slice(2);
    process.stdout.write(`${run(verb, args)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof BoardError ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

export { removeStaleLock, withLock, write };
