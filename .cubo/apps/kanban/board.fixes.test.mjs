// Tests for the review fixes in board.mjs: node --test .cubo/apps/kanban/board.fixes.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { removeStaleLock, withLock, write } from './board.mjs';

const BOARD = join(dirname(fileURLToPath(import.meta.url)), 'board.mjs');
const DOD = [
  'Every acceptance criterion is met, with evidence.',
  'Builds, lint and typecheck pass with no new warnings.',
  'A test that fails without the change and passes with it; the suite passes.',
  'Reviewed for correctness, simplicity, naming, security (OWASP Top 10), performance and architecture.',
  'Docs updated where behaviour or setup changed.',
  'No secrets, credentials or personal data committed.',
];
let folder;
let file;

function board(args) {
  const { CUBO_INPUT: _input, ...rest } = process.env;
  const run = spawnSync(process.execPath, [BOARD, ...args], {
    cwd: folder,
    env: { ...rest, KANBAN_FILE: file },
    encoding: 'utf8',
  });
  return { code: run.status, out: run.stdout.trim(), err: run.stderr.trim() };
}

function saved() {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** A board with one card In progress whose done checklist is `dod`. */
function boardWith(dod, extra = {}) {
  writeFileSync(
    file,
    JSON.stringify({
      ...extra,
      tasks: [
        {
          id: 'abc123',
          status: 'in-progress',
          title: 'X',
          dod,
          createdBy: 'Ada',
          createdAt: '2026-12-01T00:00:00.000Z',
          startedAt: '2026-12-01T00:00:00.000Z',
          doneAt: null,
        },
      ],
    }),
  );
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'kanban-fixes-'));
  file = join(folder, 'kanban.json');
});

describe('the done checklist always has all six points', () => {
  test('a card with an empty checklist cannot be done', () => {
    // Arrange
    boardWith([]);

    // Act
    const result = board(['done', 'abc123', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /6 verification points left/);
    assert.equal(saved().tasks[0].status, 'in-progress');
  });

  test('checking point 6 of a three-point checklist marks it, with no crash, and fills in the rest', () => {
    // Arrange
    boardWith(DOD.slice(0, 3).map((text) => ({ text, state: 'ok' })));

    // Act
    const result = board(['check', 'abc123', '6', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 0, result.err);
    const dod = saved().tasks[0].dod;
    assert.equal(dod.length, 6);
    assert.deepEqual(
      dod.map((item) => item.state),
      ['ok', 'ok', 'ok', 'wait', 'wait', 'ok'],
    );
    assert.deepEqual(
      dod.map((item) => item.text),
      DOD,
    );
  });

  test('a null point is read as waiting, not a crash', () => {
    // Arrange
    boardWith([null, ...DOD.slice(1).map((text) => ({ text, state: 'ok' }))]);

    // Act
    const blocked = board(['done', 'abc123', '--by', 'Grace']);
    const checked = board(['check', 'abc123', '2', '--by', 'Grace']);

    // Assert
    assert.equal(blocked.code, 1);
    assert.match(blocked.err, /1 verification point left:\n1\. Every acceptance criterion/);
    assert.equal(checked.code, 0, checked.err);
    assert.deepEqual(saved().tasks[0].dod[0], { text: DOD[0], state: 'wait', auto: false });
  });

  test('a state named "toString" is not a valid state: it reads as waiting', () => {
    // Arrange
    boardWith(DOD.map((text, index) => ({ text, state: index === 0 ? 'toString' : 'ok' })));

    // Act
    const blocked = board(['done', 'abc123', '--by', 'Grace']);
    board(['check', 'abc123', '2', '--by', 'Grace']);

    // Assert
    assert.equal(blocked.code, 1);
    assert.match(blocked.err, /1\. Every acceptance criterion is met, with evidence\. \(waiting\)/);
    assert.equal(saved().tasks[0].dod[0].state, 'wait');
  });

  test('an old ticked point (done: true) reads as passed', () => {
    // Arrange
    boardWith(DOD.map((text) => ({ text, done: true })));

    // Act
    const result = board(['done', 'abc123', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 0, result.err);
    assert.equal(saved().tasks[0].status, 'done');
  });

  test('a reason is kept only on a failed point, and only when it is text', () => {
    // Arrange
    boardWith(
      DOD.map(
        (text, index) =>
          [
            { text, state: 'fail', reason: 'tests red' },
            { text, state: 'ok', reason: 'left over' },
            { text, state: 'fail', reason: { not: 'text' } },
          ][index] ?? { text, state: 'wait' },
      ),
    );

    // Act
    board(['check', 'abc123', '6', '--by', 'Grace']);

    // Assert
    const dod = saved().tasks[0].dod;
    assert.equal(dod[0].reason, 'tests red');
    assert.equal(Object.hasOwn(dod[1], 'reason'), false);
    assert.equal(Object.hasOwn(dod[2], 'reason'), false);
    assert.equal(dod[2].state, 'fail');
  });
});

describe('the board version', () => {
  test('a written board says its version', () => {
    // Arrange
    boardWith([]);

    // Act
    board(['uncheck', 'abc123', '1', '--by', 'Grace']);

    // Assert
    assert.equal(saved().version, 1);
  });

  test('a new board gets the version', () => {
    // Arrange
    const card = join(folder, 'card.md');
    writeFileSync(
      card,
      [
        '# X',
        ...[
          'What',
          'Why',
          'How',
          'Acceptance Criteria',
          'Assumptions',
          'Risks / Alternatives',
          'Tradeoffs',
        ].flatMap((heading) => [`## ${heading}`, 'Filled in.']),
      ].join('\n'),
    );

    // Act
    const result = board(['add', card, '--by', 'Ada']);

    // Assert
    assert.equal(result.code, 0, result.err);
    assert.equal(saved().version, 1);
    assert.deepEqual(JSON.parse(result.out), saved());
  });

  test('a board with no version prints what is written: the version too', () => {
    // Arrange
    boardWith([]);

    // Act
    const result = board(['uncheck', 'abc123', '1', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(JSON.parse(result.out), saved());
  });

  test('a board of a version this copy does not know is not changed, and says why', () => {
    // Arrange
    boardWith([], { version: 2 });
    const before = readFileSync(file, 'utf8');

    // Act
    const result = board(['uncheck', 'abc123', '1', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /version 2.*knows version 1/s);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.deepEqual(readdirSync(folder), ['kanban.json']);
  });

  for (const [name, content] of [
    ['with no tasks list', '{"version":2}'],
    ['whose tasks are not cards', '{"version":2,"tasks":[null]}'],
  ]) {
    test(`a board of an unknown version ${name} says to update board.mjs, not to fix the board`, () => {
      // Arrange
      writeFileSync(file, content);

      // Act
      const runs = [board(['state']), board(['done', 'abcdef', '--by', 'Grace'])];

      // Assert
      for (const run of runs) {
        assert.equal(run.code, 1);
        assert.match(
          run.err,
          /version 2.*knows version 1.*Update \.cubo\/apps\/kanban\/board\.mjs/s,
        );
        assert.doesNotMatch(run.err, /fix or remove/);
      }
      assert.equal(readFileSync(file, 'utf8'), content);
    });
  }

  test('a board of an unknown version with valid cards says to update board.mjs before any rule of a changing verb', () => {
    // Arrange
    boardWith([], { version: 2 });
    const before = readFileSync(file, 'utf8');
    const card = join(folder, 'card.md');
    writeFileSync(card, '# Missing every section');

    // Act
    const runs = [
      board(['add', card, '--by', 'Ada']),
      board(['start', 'abc123', '--by', 'Ada']),
      board(['check', 'abc123', '1', '--by', 'Grace']),
      board(['uncheck', 'abc123', '1', '--by', 'Grace']),
      board(['fail', 'abc123', '1', 'red', '--by', 'Grace']),
      board(['ask', 'abc123', 'Which?', '--by', 'Grace']),
      board(['answered', 'abc123', '--by', 'Grace']),
      board(['done', 'abc123', '--by', 'Grace']),
      board(['done', 'zzzzzz', '--by', 'Grace']),
      board(['clear-done']),
    ];

    // Assert
    for (const run of runs.slice(1)) {
      assert.equal(run.code, 1);
      assert.match(run.err, /version 2.*knows version 1.*Update \.cubo\/apps\/kanban\/board\.mjs/s);
    }
    assert.match(runs[0].err, /not ready/);
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('a board with a null task is not valid, and done leaves it as it is', () => {
    // Arrange
    writeFileSync(file, '{"tasks":[null]}');

    // Act
    const result = board(['done', 'abcdef', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /The board .* is not valid; fix or remove it/);
    assert.doesNotMatch(result.err, /TypeError/);
    assert.equal(readFileSync(file, 'utf8'), '{"tasks":[null]}');
  });

  test('a board of an unknown version can still be read', () => {
    // Arrange
    boardWith([], { version: 2 });

    // Act
    const result = board(['state']);

    // Assert
    assert.equal(result.code, 0, result.err);
    assert.equal(JSON.parse(result.out).version, 2);
  });
});

describe('the stale lock', () => {
  test('a stale lock replaced by a fresh one before it is removed is left alone', () => {
    // Arrange
    const lock = join(folder, 'kanban.json.lock');
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 60000);
    utimesSync(lock, old, old);
    const seen = statSync(lock);
    const fresh = join(folder, 'fresh');
    writeFileSync(fresh, 'another holder');
    renameSync(fresh, lock);

    // Act
    removeStaleLock(lock, seen);

    // Assert
    assert.equal(readFileSync(lock, 'utf8'), 'another holder');
    assert.deepEqual(readdirSync(folder), ['kanban.json.lock']);
  });

  test('a stale lock that is still the same lock is removed', () => {
    // Arrange
    const lock = join(folder, 'kanban.json.lock');
    writeFileSync(lock, '');
    const seen = statSync(lock);

    // Act
    removeStaleLock(lock, seen);

    // Assert
    assert.deepEqual(readdirSync(folder), []);
  });

  test('a lock that went away is no error', () => {
    // Arrange
    const lock = join(folder, 'kanban.json.lock');
    writeFileSync(lock, '');
    const seen = statSync(lock);
    closeSync(openSync(join(folder, 'other'), 'w'));
    renameSync(lock, join(folder, 'gone'));

    // Act
    const act = () => removeStaleLock(lock, seen);

    // Assert
    assert.doesNotThrow(act);
    assert.equal(existsSync(lock), false);
  });
});

describe('the lock around a change', () => {
  test('a change that lost its lock to a new one leaves the new lock in place', () => {
    // Arrange
    const lock = `${file}.lock`;
    const change = () => {
      renameSync(lock, join(folder, 'taken-over'));
      writeFileSync(lock, 'another holder');
      return 'changed';
    };

    // Act
    const result = withLock(file, change);

    // Assert
    assert.equal(result, 'changed');
    assert.equal(readFileSync(lock, 'utf8'), 'another holder');
  });

  test('a change that kept its lock removes it', () => {
    // Arrange
    const lock = `${file}.lock`;

    // Act
    const held = withLock(file, () => existsSync(lock));

    // Assert
    assert.equal(held, true);
    assert.equal(existsSync(lock), false);
  });

  test('a change whose lock went away is no error', () => {
    // Arrange
    const lock = `${file}.lock`;

    // Act
    const act = () => withLock(file, () => renameSync(lock, join(folder, 'gone')));

    // Assert
    assert.doesNotThrow(act);
    assert.equal(existsSync(lock), false);
  });
});

describe('writing the board', () => {
  test('a failed rename leaves no temp file behind', () => {
    // Arrange
    const target = join(folder, 'kanban.json');
    mkdirSync(join(target, 'inside'), { recursive: true });

    // Act
    const act = () => write(target, { tasks: [] });

    // Assert
    assert.throws(act);
    assert.deepEqual(readdirSync(folder), ['kanban.json']);
  });
});

const CARD = [
  '# X',
  '## What',
  'w',
  '## Why',
  'w',
  '## How',
  'h',
  '## Acceptance Criteria',
  'a',
  '## Assumptions',
  'N/A: none.',
  '## Risks / Alternatives',
  'r',
  '## Tradeoffs',
  't',
].join('\n');

function cardFile(text = CARD) {
  const path = join(folder, 'card.md');
  writeFileSync(path, text);
  return path;
}

describe('every verb prints the version', () => {
  test('state on a board with no version prints version 1, first', () => {
    // Arrange
    boardWith([]);

    // Act
    const result = board(['state']);

    // Assert
    assert.equal(result.code, 0);
    assert.deepEqual(Object.keys(JSON.parse(result.out)), ['version', 'tasks']);
    assert.equal(JSON.parse(result.out).version, 1);
    assert.equal('version' in saved(), false);
  });

  test('state on a new board prints version 1', () => {
    // Act
    const result = board(['state']);

    // Assert
    assert.deepEqual(JSON.parse(result.out), { version: 1, tasks: [] });
  });

  test('done on a card already Done writes nothing and prints the version', () => {
    // Arrange
    boardWith(DOD.map((text) => ({ text, state: 'ok' })));
    const [task] = saved().tasks;
    writeFileSync(file, JSON.stringify({ tasks: [{ ...task, status: 'done' }] }));

    // Act
    const result = board(['done', 'abc123', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 0);
    assert.equal(JSON.parse(result.out).version, 1);
    assert.equal('version' in saved(), false);
  });
});

describe('--by on add comes before the card', () => {
  test('a missing --by is reported before a card that is not ready', () => {
    // Act
    const result = board(['add', cardFile('# only a title')]);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /add needs --by <your name>/);
  });

  test('a card that is not ready is reported before an unknown board version', () => {
    // Arrange
    writeFileSync(file, JSON.stringify({ version: 99, tasks: [] }));

    // Act
    const result = board(['add', cardFile('# only a title'), '--by', 'Ada']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /The card is not ready/);
  });
});

describe('what --by and --design accept', () => {
  for (const name of ['unknown', 'Unknown', ' UNKNOWN ']) {
    test(`--by "${name}" is refused on add and on check`, () => {
      // Arrange
      boardWith([]);
      const before = readFileSync(file, 'utf8');

      // Act
      const runs = [
        board(['add', cardFile(), '--by', name]),
        board(['check', 'abc123', '1', '--by', name]),
      ];

      // Assert
      for (const result of runs) {
        assert.equal(result.code, 1);
        assert.match(result.err, /--by takes a name/);
      }
      assert.equal(readFileSync(file, 'utf8'), before);
    });
  }

  test('--by followed by another option is not a name', () => {
    // Arrange
    boardWith([]);
    const before = readFileSync(file, 'utf8');

    // Act
    const runs = [
      board(['add', cardFile(), '--by', '--design', 'd1']),
      board(['check', 'abc123', '1', '--by', '--stdin']),
    ];

    // Assert
    for (const result of runs) {
      assert.equal(result.code, 1);
      assert.match(result.err, /--by takes a name/);
    }
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('--design followed by another option is not a design id', () => {
    // Act
    const result = board(['add', cardFile(), '--design', '--by', 'Ada']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /--design takes a design id/);
    assert.equal(existsSync(file), false);
  });
});

describe("--by is required on every verb that changes a card's progress", () => {
  for (const args of [
    ['check', 'abc123', '1'],
    ['uncheck', 'abc123', '1'],
    ['fail', 'abc123', '1', 'red'],
    ['ask', 'abc123', 'Which?'],
    ['answered', 'abc123'],
    ['done', 'abc123'],
  ]) {
    test(`${args[0]} without --by is refused and leaves the board as it is`, () => {
      // Arrange
      boardWith([]);
      const before = readFileSync(file, 'utf8');

      // Act
      const result = board(args);

      // Assert
      assert.equal(result.code, 1);
      assert.match(result.err, new RegExp(`^${args[0]} needs --by <your name>`));
      assert.equal(readFileSync(file, 'utf8'), before);
    });
  }

  test('a missing --by is reported before a missing card id', () => {
    // Act
    const result = board(['check']);

    // Assert
    assert.match(result.err, /check needs --by <your name>/);
  });

  test('done with points left says to pass each with --by', () => {
    // Arrange
    boardWith([]);

    // Act
    const result = board(['done', 'abc123', '--by', 'Grace']);

    // Assert
    assert.equal(result.code, 1);
    assert.match(result.err, /check abc123 <n> --by <your name>/);
  });

  test('done and answered record who ran them as the lead', () => {
    // Arrange
    boardWith(DOD.map((text) => ({ text, state: 'ok' })));
    board(['ask', 'abc123', 'Which?', '--by', 'Grace']);

    // Act
    board(['answered', 'abc123', '--by', 'Ada']);
    const answeredLead = saved().tasks[0].lead;
    board(['done', 'abc123', '--by', 'Linus']);

    // Assert
    assert.equal(answeredLead, 'Ada');
    assert.equal(saved().tasks[0].lead, 'Linus');
  });

  test("the lead's brief says --by on answered and done", () => {
    // Arrange
    writeFileSync(
      file,
      JSON.stringify({ tasks: [{ id: 'abc123', status: 'todo', title: 'X', dod: [] }] }),
    );

    // Act
    const result = board(['brief', 'abc123']);

    // Assert
    assert.match(result.out, /answered abc123 --by <your name>/);
    assert.match(result.out, /done abc123 --by <your name>/);
  });
});
