#!/usr/bin/env node
// The kanban board of the floor: cards in Todo, In progress and Done, kept in .cubo/kanban.json.
// Node only, no dependencies. Every verb prints the whole board as JSON, except `start`, which prints the lead's brief.
// Errors go to stderr with exit code 1.
//
//   node .cubo/apps/kanban/board.mjs state
//   node .cubo/apps/kanban/board.mjs add <card.md> | --stdin [--by <name>] [--design <designId>]
//   node .cubo/apps/kanban/board.mjs start [<id>]        (no id: read from the CUBO_INPUT env var)
//   node .cubo/apps/kanban/board.mjs check <id> <n>      (tick item n of the done checklist; uncheck unticks it)
//   node .cubo/apps/kanban/board.mjs done <id>           (only when all six items are ticked)
//   node .cubo/apps/kanban/board.mjs clear-done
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
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';

const MAX_TITLE = 120;
const MAX_SECTION = 4000;
const MAX_FILE = 60000;
const MAX_NAME = 80;
const ID = /^[a-z0-9]{6}$/;
const DESIGN_ID = /^[A-Za-z0-9_-]{1,100}$/;
const BARE_NA = /^n\/?a[\s.:;,\-\u2013\u2014]*$/i;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10000;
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
/** The done checklist every card gets; `done` waits until each item is ticked. */
const DOD = [
  'Every acceptance criterion is met, with evidence.',
  'Builds, lint and typecheck pass with no new warnings.',
  'A test that fails without the change and passes with it; the suite passes.',
  'Reviewed for correctness, simplicity, naming, security (OWASP Top 10), performance and architecture.',
  'Docs updated where behaviour or setup changed.',
  'No secrets, credentials or personal data committed.',
];
const USAGE = [
  'Usage: node .cubo/apps/kanban/board.mjs <verb>',
  '  state',
  '  add <card.md> | --stdin [--by <name>] [--design <designId>]',
  '  start [<id>]   (no id: reads CUBO_INPUT)',
  '  check <id> <n> | uncheck <id> <n>   (n: 1 to 6)',
  '  done <id>',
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

function read(file) {
  if (!existsSync(file)) return { tasks: [] };
  let board;
  try {
    board = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new BoardError(`The board ${file} is not valid JSON; fix or remove it.`);
  }
  if (!board || !Array.isArray(board.tasks)) {
    throw new BoardError(`The board ${file} has no "tasks" list; fix or remove it.`);
  }
  return board;
}

/** Writes the board whole or not at all: a temp file beside it, then a rename over it. */
function write(file, board) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(temp, `${JSON.stringify(board, null, 2)}\n`, 'utf8');
  renameSync(temp, file);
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
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true });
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
    closeSync(handle);
    rmSync(lock, { force: true });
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

/** Reads `add`'s words: one card file or --stdin, and --by, --design. */
function parseAdd(args) {
  const files = [];
  let by = 'unknown';
  let designId;
  let stdin = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--by') {
      by = (args[i + 1] ?? '').trim();
      i += 1;
      if (!by || by.length > MAX_NAME)
        throw new BoardError(`--by takes a name of 1 to ${MAX_NAME} characters.`);
    } else if (args[i] === '--design') {
      designId = (args[i + 1] ?? '').trim();
      i += 1;
      if (!DESIGN_ID.test(designId)) {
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

function checklist(task) {
  return Array.isArray(task.dod) ? task.dod : DOD.map((text) => ({ text, done: false }));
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
    'Build it as a normal delivery. Tick each item of the done checklist when it is true, with evidence:',
    ...checklist(task).map(
      (item, index) =>
        `${index + 1}. ${item.text}\n   Tick it: ${command} check ${task.id} ${index + 1}`,
    ),
    `When all six are ticked, run: ${command} done ${task.id}`,
  ].join('\n');
}

/** Runs one verb; what it prints. */
function run(verb, args) {
  const file = boardFile();
  const now = () => new Date().toISOString();
  const show = (board) => JSON.stringify(board);
  switch (verb) {
    case 'state':
      return show(read(file));
    case 'add': {
      const { card, by, designId } = parseAdd(args);
      return withLock(file, () => {
        const board = read(file);
        board.tasks.push({
          id: newId(board.tasks),
          status: 'todo',
          ...card,
          ...(designId ? { designId } : {}),
          dod: DOD.map((text) => ({ text, done: false })),
          createdBy: by,
          createdAt: now(),
          startedAt: null,
          doneAt: null,
        });
        write(file, board);
        return show(board);
      });
    }
    case 'start': {
      const id = idFrom(args[0] ?? process.env.CUBO_INPUT);
      return withLock(file, () => {
        const board = read(file);
        const task = find(board, id);
        if (task.status !== 'todo') {
          throw new BoardError(`Card ${id} is ${task.status}; only a card in Todo can start.`);
        }
        task.status = 'in-progress';
        task.startedAt = now();
        write(file, board);
        return brief(task);
      });
    }
    case 'check':
    case 'uncheck': {
      const id = idFrom(args[0]);
      const n = itemFrom(args[1]);
      return withLock(file, () => {
        const board = read(file);
        const task = find(board, id);
        if (task.status !== 'in-progress') {
          throw new BoardError(
            `Card ${id} is ${task.status}; only a card In progress has its checklist ticked.`,
          );
        }
        task.dod = checklist(task);
        task.dod[n - 1].done = verb === 'check';
        write(file, board);
        return show(board);
      });
    }
    case 'done': {
      const id = idFrom(args[0]);
      return withLock(file, () => {
        const board = read(file);
        const task = find(board, id);
        if (task.status === 'todo') {
          throw new BoardError(`Card ${id} is still in Todo; start it before it can be done.`);
        }
        if (task.status === 'in-progress') {
          const left = checklist(task)
            .map((item, index) => ({ ...item, n: index + 1 }))
            .filter((item) => !item.done);
          if (left.length > 0) {
            throw new BoardError(
              [
                `Card ${id} has ${left.length} done-checklist items left:`,
                ...left.map((item) => `${item.n}. ${item.text}`),
                `Tick each when it is true: node .cubo/apps/kanban/board.mjs check ${id} <n>`,
              ].join('\n'),
            );
          }
          task.status = 'done';
          task.doneAt = now();
          write(file, board);
        }
        return show(board);
      });
    }
    case 'clear-done':
      return withLock(file, () => {
        const board = read(file);
        board.tasks = board.tasks.filter((task) => task.status !== 'done');
        write(file, board);
        return show(board);
      });
    default:
      throw new BoardError(verb ? `Unknown verb "${verb}".\n${USAGE}` : USAGE);
  }
}

try {
  const [verb, ...args] = process.argv.slice(2);
  process.stdout.write(`${run(verb, args)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof BoardError ? error.message : String(error)}\n`);
  process.exit(1);
}
