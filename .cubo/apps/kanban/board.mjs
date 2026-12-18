#!/usr/bin/env node
// The kanban board of the floor: cards in Todo, In progress and Done, kept in .cubo/kanban.json.
// Node only, no dependencies. Every verb prints the whole board as JSON, except `start`, which prints the lead's brief.
// Errors go to stderr with exit code 1.
//
//   node .cubo/apps/kanban/board.mjs state
//   node .cubo/apps/kanban/board.mjs add "<title>" ["<detail>"] [--by <name>]
//   node .cubo/apps/kanban/board.mjs start [<id>]        (no id: read from the CUBO_INPUT env var)
//   node .cubo/apps/kanban/board.mjs done <id>
//   node .cubo/apps/kanban/board.mjs clear-done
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
const MAX_DETAIL = 2000;
const MAX_NAME = 80;
const ID = /^[a-z0-9]{6}$/;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10000;
const USAGE = [
  'Usage: node .cubo/apps/kanban/board.mjs <verb>',
  '  state',
  '  add "<title>" ["<detail>"] [--by <name>]',
  '  start [<id>]   (no id: reads CUBO_INPUT)',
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

function parseAdd(args) {
  const words = [];
  let by = 'unknown';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--by') {
      by = (args[i + 1] ?? '').trim();
      i += 1;
      if (!by || by.length > MAX_NAME) throw new BoardError(`--by takes a name of 1 to ${MAX_NAME} characters.`);
    } else {
      words.push(args[i]);
    }
  }
  if (words.length > 2) throw new BoardError('add takes a title and at most one detail; quote each.');
  const title = (words[0] ?? '').trim();
  const detail = (words[1] ?? '').trim();
  if (!title || title.length > MAX_TITLE) {
    throw new BoardError(`A card's title has 1 to ${MAX_TITLE} characters.`);
  }
  if (detail.length > MAX_DETAIL) {
    throw new BoardError(`A card's detail has at most ${MAX_DETAIL} characters.`);
  }
  return { title, detail, by };
}

function brief(task) {
  return [
    `Lead kanban card ${task.id}: ${task.title}`,
    task.detail,
    `Build it as a normal delivery. When it is done run: node .cubo/apps/kanban/board.mjs done ${task.id}`,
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
      const { title, detail, by } = parseAdd(args);
      return withLock(file, () => {
        const board = read(file);
        board.tasks.push({
          id: newId(board.tasks),
          title,
          detail,
          status: 'todo',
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
    case 'done': {
      const id = idFrom(args[0]);
      return withLock(file, () => {
        const board = read(file);
        const task = find(board, id);
        if (task.status === 'todo') {
          throw new BoardError(`Card ${id} is still in Todo; start it before it can be done.`);
        }
        if (task.status === 'in-progress') {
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
