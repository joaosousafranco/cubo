// Tests for board.mjs: node --test .cubo/apps/kanban/board.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const BOARD = join(dirname(fileURLToPath(import.meta.url)), 'board.mjs');
let folder;
let file;

function board(args, env = {}, cwd = folder) {
  const { CUBO_INPUT: _input, ...rest } = process.env;
  const run = spawnSync(process.execPath, [BOARD, ...args], {
    cwd,
    env: { ...rest, KANBAN_FILE: file, ...env },
    encoding: 'utf8',
  });
  return { code: run.status, out: run.stdout.trim(), err: run.stderr.trim() };
}

function tasks() {
  return JSON.parse(readFileSync(file, 'utf8')).tasks;
}

function added(title = 'X', detail = 'D') {
  return JSON.parse(board(['add', title, detail, '--by', 'Ada']).out).tasks.at(-1);
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'kanban-'));
  file = join(folder, '.cubo', 'kanban.json');
});

describe('happy path', () => {
  test('state on a new board prints an empty board', () => {
    // Act
    const run = board(['state']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(JSON.parse(run.out), { tasks: [] });
  });

  test('add puts the card in Todo with its detail, author and time', () => {
    // Act
    const run = board(['add', 'X', 'D', '--by', 'Ada']);

    // Assert
    assert.equal(run.code, 0);
    const [task] = JSON.parse(run.out).tasks;
    assert.equal(task.title, 'X');
    assert.equal(task.detail, 'D');
    assert.equal(task.status, 'todo');
    assert.equal(task.createdBy, 'Ada');
    assert.ok(Date.parse(task.createdAt));
    assert.equal(task.startedAt, null);
    assert.equal(task.doneAt, null);
    assert.deepEqual(tasks(), [task]);
  });

  test('start moves a Todo card to In progress and prints the brief', () => {
    // Arrange
    const task = added();

    // Act
    const run = board(['start', task.id]);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(
      run.out,
      `Lead kanban card ${task.id}: X\nD\nBuild it as a normal delivery. When it is done run: node .cubo/apps/kanban/board.mjs done ${task.id}`,
    );
    assert.equal(tasks()[0].status, 'in-progress');
    assert.ok(Date.parse(tasks()[0].startedAt));
  });

  test('start with no id reads CUBO_INPUT', () => {
    // Arrange
    const task = added();

    // Act
    const run = board(['start'], { CUBO_INPUT: task.id });

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].status, 'in-progress');
  });

  test('done moves an In progress card to Done; done again changes nothing', () => {
    // Arrange
    const task = added();
    board(['start', task.id]);

    // Act
    const first = board(['done', task.id]);
    const before = readFileSync(file, 'utf8');
    const again = board(['done', task.id]);

    // Assert
    assert.equal(first.code, 0);
    assert.equal(JSON.parse(first.out).tasks[0].status, 'done');
    assert.ok(Date.parse(tasks()[0].doneAt));
    assert.equal(again.code, 0);
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('clear-done removes only Done cards and prints the board', () => {
    // Arrange
    const todo = added('todo');
    const doing = added('doing');
    const done = added('done');
    board(['start', doing.id]);
    board(['start', done.id]);
    board(['done', done.id]);

    // Act
    const run = board(['clear-done']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(
      JSON.parse(run.out).tasks.map((task) => task.id),
      [todo.id, doing.id],
    );
    assert.deepEqual(
      tasks().map((task) => task.status),
      ['todo', 'in-progress'],
    );
  });

  test('from a git worktree it finds the main checkout board', () => {
    // Arrange
    const main = join(folder, 'main');
    const tree = join(folder, 'tree');
    mkdirSync(join(main, '.git', 'worktrees', 'tree'), { recursive: true });
    mkdirSync(tree);
    writeFileSync(join(tree, '.git'), `gitdir: ${join(main, '.git', 'worktrees', 'tree')}\n`);
    const { KANBAN_FILE: _file, ...env } = process.env;

    // Act
    const run = spawnSync(process.execPath, [BOARD, 'add', 'From a tree'], {
      cwd: tree,
      env,
      encoding: 'utf8',
    });

    // Assert
    assert.equal(run.status, 0);
    const kept = JSON.parse(readFileSync(join(main, '.cubo', 'kanban.json'), 'utf8'));
    assert.equal(kept.tasks[0].title, 'From a tree');
  });
});

describe('error handling', () => {
  test('an empty title fails and adds nothing', () => {
    // Act
    const run = board(['add', '  ']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /title has 1 to 120/);
    assert.deepEqual(JSON.parse(board(['state']).out).tasks, []);
  });

  test('a title over 120 or a detail over 2000 characters fails', () => {
    // Act
    const long = board(['add', 'x'.repeat(121)]);
    const detail = board(['add', 'X', 'd'.repeat(2001)]);

    // Assert
    assert.equal(long.code, 1);
    assert.equal(detail.code, 1);
    assert.match(detail.err, /at most 2000/);
  });

  test('start on a card In progress or Done fails', () => {
    // Arrange
    const task = added();
    board(['start', task.id]);

    // Act
    const doing = board(['start', task.id]);
    board(['done', task.id]);
    const done = board(['start', task.id]);

    // Assert
    assert.equal(doing.code, 1);
    assert.match(doing.err, /only a card in Todo/);
    assert.equal(done.code, 1);
  });

  test('start with no id and no CUBO_INPUT fails', () => {
    // Act
    const run = board(['start']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /Say which card/);
  });

  test('start with shell characters in CUBO_INPUT fails without running them', () => {
    // Arrange
    added();
    const pwned = join(folder, 'pwned');

    // Act
    const run = board(['start'], { CUBO_INPUT: `$(touch ${pwned}); rm -rf ~` });

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /is not a card id/);
    assert.throws(() => readFileSync(pwned));
  });

  test('done on a Todo card or an unknown id fails', () => {
    // Arrange
    const task = added();

    // Act
    const todo = board(['done', task.id]);
    const unknown = board(['done', 'zzzzzz']);

    // Assert
    assert.equal(todo.code, 1);
    assert.match(todo.err, /still in Todo/);
    assert.equal(unknown.code, 1);
    assert.match(unknown.err, /No card has the id zzzzzz/);
  });

  test('a broken board file fails and is left as it is', () => {
    // Arrange
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '{oops');

    // Act
    const run = board(['add', 'X']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /not valid JSON/);
    assert.equal(readFileSync(file, 'utf8'), '{oops');
  });

  test('an unknown verb prints the usage', () => {
    // Act
    const run = board(['move']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /Unknown verb "move"/);
  });
});
