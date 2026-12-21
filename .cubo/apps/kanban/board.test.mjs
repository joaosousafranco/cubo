// Tests for board.mjs: node --test .cubo/apps/kanban/board.test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const BOARD = join(dirname(fileURLToPath(import.meta.url)), 'board.mjs');
const DOD = [
  'Every acceptance criterion is met, with evidence.',
  'Builds, lint and typecheck pass with no new warnings.',
  'A test that fails without the change and passes with it; the suite passes.',
  'Reviewed for correctness, simplicity, naming, security (OWASP Top 10), performance and architecture.',
  'Docs updated where behaviour or setup changed.',
  'No secrets, credentials or personal data committed.',
];
const SECTIONS = {
  What: 'Export the report as CSV.',
  Why: 'Users paste it into spreadsheets.',
  How: 'Add an Export button that writes the rows.',
  'Acceptance Criteria': '- Given a report, when I export, then I get a CSV.',
  Assumptions: 'N/A: no new data is needed.',
  'Risks / Alternatives': 'Large reports could be slow; stream them.',
  Tradeoffs: 'CSV only, no spreadsheet format.',
};
const AUTO = [false, true, true, false, false, true];
let folder;
let file;

function board(args, env = {}, { cwd = folder, input } = {}) {
  const { CUBO_INPUT: _input, ...rest } = process.env;
  const run = spawnSync(process.execPath, [BOARD, ...args], {
    cwd,
    env: { ...rest, KANBAN_FILE: file, ...env },
    encoding: 'utf8',
    input,
  });
  return { code: run.status, out: run.stdout.trim(), err: run.stderr.trim() };
}

function tasks() {
  return JSON.parse(readFileSync(file, 'utf8')).tasks;
}

function markdown(title = 'X', sections = SECTIONS) {
  return [
    `# ${title}`,
    '',
    ...Object.entries(sections).flatMap(([name, text]) => [`## ${name}`, text, '']),
  ].join('\n');
}

function cardFile(text = markdown(), name = 'card.md') {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
}

function added(title = 'X', extra = []) {
  return JSON.parse(
    board(['add', cardFile(markdown(title)), '--by', 'Ada', ...extra]).out,
  ).tasks.at(-1);
}

function started(title = 'X') {
  const task = added(title);
  board(['start', task.id, '--by', 'Ada']);
  return task;
}

function checkAll(id) {
  for (let n = 1; n <= 6; n += 1) board(['check', id, String(n), '--by', 'Grace']);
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
    assert.deepEqual(JSON.parse(run.out), { version: 1, tasks: [] });
  });

  test('add reads the card file into Todo with every section, the author, the time and an open checklist', () => {
    // Act
    const run = board(['add', cardFile(), '--by', 'Ada']);

    // Assert
    assert.equal(run.code, 0);
    const [task] = JSON.parse(run.out).tasks;
    assert.match(task.id, /^[a-z0-9]{6}$/);
    assert.equal(task.title, 'X');
    assert.equal(task.status, 'todo');
    assert.equal(task.what, SECTIONS.What);
    assert.equal(task.why, SECTIONS.Why);
    assert.equal(task.how, SECTIONS.How);
    assert.equal(task.acceptanceCriteria, SECTIONS['Acceptance Criteria']);
    assert.equal(task.assumptions, SECTIONS.Assumptions);
    assert.equal(task.risks, SECTIONS['Risks / Alternatives']);
    assert.equal(task.tradeoffs, SECTIONS.Tradeoffs);
    assert.equal('dependencies' in task, false);
    assert.equal('designId' in task, false);
    assert.deepEqual(
      task.dod,
      DOD.map((text, index) => ({ text, state: 'wait', auto: AUTO[index] })),
    );
    assert.equal(task.createdBy, 'Ada');
    assert.ok(Date.parse(task.createdAt));
    assert.equal(task.startedAt, null);
    assert.equal(task.doneAt, null);
    assert.deepEqual(tasks(), [task]);
  });

  test('add keeps the optional sections, the design and multi-line text, ignoring headings in code fences', () => {
    // Arrange
    const text = markdown('Y', {
      ...SECTIONS,
      How: 'Step one.\n\n```md\n## What\nnot a heading\n```\nStep two.',
      Dependencies: 'The export service.',
      Estimate: '2 days',
      Security: 'The CSV escapes formulas.',
    });

    // Act
    const run = board(['add', cardFile(text), '--design', 'design-1_A', '--by', 'Ada']);

    // Assert
    assert.equal(run.code, 0);
    const [task] = tasks();
    assert.equal(task.how, 'Step one.\n\n```md\n## What\nnot a heading\n```\nStep two.');
    assert.equal(task.what, SECTIONS.What);
    assert.equal(task.dependencies, 'The export service.');
    assert.equal(task.estimate, '2 days');
    assert.equal(task.security, 'The CSV escapes formulas.');
    assert.equal(task.designId, 'design-1_A');
  });

  test('add --stdin reads the same markdown from stdin, headings in any case', () => {
    // Arrange
    const text = markdown()
      .replace('## Acceptance Criteria', '##   acceptance criteria')
      .replace('Risks / Alternatives', 'Risks/Alternatives');

    // Act
    const run = board(['add', '--stdin', '--by', 'Ada'], {}, { input: text });

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].acceptanceCriteria, SECTIONS['Acceptance Criteria']);
    assert.equal(tasks()[0].risks, SECTIONS['Risks / Alternatives']);
  });

  test('brief prints the lead\'s brief with the description, the checklist and its commands, and changes nothing', () => {
    // Arrange
    const task = added('X', ['--design', 'mock-1']);
    const before = readFileSync(file, 'utf8');

    // Act
    const run = board(['brief', task.id]);

    // Assert
    assert.equal(run.code, 0);
    const cmd = 'node .cubo/apps/kanban/board.mjs';
    assert.ok(run.out.startsWith(`Lead kanban card ${task.id}: X\n`));
    for (const [name, text] of Object.entries(SECTIONS)) {
      assert.ok(run.out.includes(`## ${name}\n${text}\n`), name);
    }
    assert.ok(run.out.includes('Design: mock-1'));
    DOD.forEach((text, index) => {
      const kind = AUTO[index] ? 'automatic' : 'agent';
      assert.ok(
        run.out.includes(
          `${index + 1}. ${text} (${kind})\n   Pass: ${cmd} check ${task.id} ${index + 1} --by <your name>`,
        ),
        text,
      );
    });
    assert.ok(run.out.includes(`${cmd} fail ${task.id} <n> "<reason>" --by <your name>`));
    assert.ok(run.out.includes(`${cmd} ask ${task.id} "<question>" --by <your name>`));
    assert.ok(run.out.includes(`${cmd} answered ${task.id} --by <your name>`));
    assert.ok(run.out.endsWith(`When all six pass, run: ${cmd} done ${task.id} --by <your name>`));
    assert.ok(
      run.out.includes(`First, take the card: ${cmd} start ${task.id} --by <your name>`),
    );
    assert.ok(
      run.out.includes(
        'If `start` is refused, another lead has this card: stop and say so. Do not touch it.',
      ),
    );
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.equal(tasks()[0].status, 'todo');
    assert.equal(tasks()[0].startedAt, null);
  });

  test('brief with no id reads CUBO_INPUT', () => {
    // Arrange
    const task = added();

    // Act
    const run = board(['brief'], { CUBO_INPUT: task.id });

    // Assert
    assert.equal(run.code, 0);
    assert.ok(run.out.startsWith(`Lead kanban card ${task.id}:`));
    assert.equal(tasks()[0].status, 'todo');
  });

  test('brief on a card In progress or Done, or an unknown card, fails and changes nothing', () => {
    // Arrange
    const doing = started('doing');
    const done = started('done');
    checkAll(done.id);
    board(['done', done.id, '--by', 'Grace']);
    const before = readFileSync(file, 'utf8');

    // Act
    const inProgress = board(['brief', doing.id]);
    const finished = board(['brief', done.id]);
    const unknown = board(['brief', 'zzzzzz']);

    // Assert
    assert.equal(inProgress.code, 1);
    assert.match(inProgress.err, /in-progress; only a card in Todo can be briefed/);
    assert.equal(finished.code, 1);
    assert.match(finished.err, /done; only a card in Todo can be briefed/);
    assert.equal(unknown.code, 1);
    assert.match(unknown.err, /No card has the id zzzzzz/);
    assert.equal(inProgress.out + finished.out + unknown.out, '');
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('brief on a missing board fails and creates no board', () => {
    // Act
    const run = board(['brief', 'abcdef']);

    // Assert
    assert.equal(run.code, 1);
    assert.equal(existsSync(file), false);
  });

  test('start moves a Todo card to In progress with the lead named by --by and prints the board', () => {
    // Arrange
    const task = added();

    // Act
    const run = board(['start', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 0);
    const card = JSON.parse(run.out).tasks[0];
    assert.equal(card.status, 'in-progress');
    assert.equal(card.lead, 'Grace');
    assert.ok(Date.parse(card.startedAt));
    assert.equal(tasks()[0].lead, 'Grace');
  });

  test('start without --by, or with a bad name, fails and leaves the card in Todo', () => {
    // Arrange
    const task = added();

    // Act
    const runs = [
      board(['start', task.id]),
      board(['start', task.id, '--by']),
      board(['start', task.id, '--by', 'unknown']),
      board(['start', task.id, '--by', '--design']),
    ];

    // Assert
    for (const run of runs) assert.equal(run.code, 1);
    assert.match(runs[0].err, /start needs --by/);
    assert.equal(tasks()[0].status, 'todo');
    assert.equal(tasks()[0].startedAt, null);
  });

  test('start reads no CUBO_INPUT: the lead names the card', () => {
    // Arrange
    const task = added();

    // Act
    const run = board(['start', '--by', 'Grace'], { CUBO_INPUT: task.id });

    // Assert
    assert.equal(run.code, 1);
    assert.equal(tasks()[0].status, 'todo');
  });

  test('check passes an item, uncheck sets it back to waiting, and --by records the lead', () => {
    // Arrange
    const task = started();

    // Act
    const check = board(['check', task.id, '3', '--by', 'Grace']);
    const states = tasks()[0].dod.map((item) => item.state);
    const uncheck = board(['uncheck', task.id, '3', '--by', 'Grace']);

    // Assert
    assert.equal(check.code, 0);
    assert.equal(JSON.parse(check.out).tasks[0].dod[2].state, 'ok');
    assert.deepEqual(states, ['wait', 'wait', 'ok', 'wait', 'wait', 'wait']);
    assert.equal(tasks()[0].lead, 'Grace');
    assert.equal(uncheck.code, 0);
    assert.equal(tasks()[0].dod[2].state, 'wait');
    assert.equal(tasks()[0].lead, 'Grace');
  });

  test('fail marks an item failed with its reason, and check clears the failure', () => {
    // Arrange
    const task = started();

    // Act
    const fail = board(['fail', task.id, '2', 'Lint reports 3 new warnings', '--by', 'Grace']);
    const failed = tasks()[0].dod[1];
    const check = board(['check', task.id, '2', '--by', 'Grace']);

    // Assert
    assert.equal(fail.code, 0);
    assert.deepEqual(failed, {
      text: DOD[1],
      state: 'fail',
      auto: true,
      reason: 'Lint reports 3 new warnings',
    });
    assert.equal(tasks()[0].lead, 'Grace');
    assert.equal(check.code, 0);
    assert.deepEqual(tasks()[0].dod[1], { text: DOD[1], state: 'ok', auto: true });
  });

  test('ask records an open question for the user and answered clears it; answered again changes nothing', () => {
    // Arrange
    const task = started();

    // Act
    const ask = board([
      'ask',
      task.id,
      'Should inputs be limited to 200 characters?',
      '--by',
      'Grace',
    ]);
    const asked = tasks()[0];
    const answered = board(['answered', task.id, '--by', 'Grace']);
    const before = readFileSync(file, 'utf8');
    const again = board(['answered', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(ask.code, 0);
    assert.equal(asked.question.text, 'Should inputs be limited to 200 characters?');
    assert.ok(Date.parse(asked.question.askedAt));
    assert.equal(asked.lead, 'Grace');
    assert.equal(answered.code, 0);
    assert.equal('question' in tasks()[0], false);
    assert.equal(again.code, 0);
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('a board from before the verification states still reads its ticks', () => {
    // Arrange
    const task = started();
    const old = JSON.parse(readFileSync(file, 'utf8'));
    old.tasks[0].dod = DOD.map((text, index) => ({ text, done: index !== 4 }));
    writeFileSync(file, JSON.stringify(old));

    // Act
    const blocked = board(['done', task.id, '--by', 'Grace']);
    board(['check', task.id, '5', '--by', 'Grace']);
    const done = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(blocked.code, 1);
    assert.match(blocked.err, /1 verification point left/);
    assert.equal(done.code, 0);
    assert.deepEqual(
      tasks()[0].dod.map((item) => item.state),
      ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'],
    );
  });

  test('done with all six ticked moves the card to Done; done again changes nothing', () => {
    // Arrange
    const task = started();
    checkAll(task.id);

    // Act
    const first = board(['done', task.id, '--by', 'Grace']);
    const before = readFileSync(file, 'utf8');
    const again = board(['done', task.id, '--by', 'Grace']);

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
    const doing = started('doing');
    const done = started('done');
    checkAll(done.id);
    board(['done', done.id, '--by', 'Grace']);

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
    const run = spawnSync(
      process.execPath,
      [BOARD, 'add', '--by', 'Ada', cardFile(markdown('From a tree'))],
      {
        cwd: tree,
        env,
        encoding: 'utf8',
      },
    );

    // Assert
    assert.equal(run.status, 0);
    const kept = JSON.parse(readFileSync(join(main, '.cubo', 'kanban.json'), 'utf8'));
    assert.equal(kept.tasks[0].title, 'From a tree');
  });
});

describe('ready gate', () => {
  test('a card with blank or missing required sections fails, names every one and adds nothing', () => {
    // Arrange
    const { Why: _why, Tradeoffs: _tradeoffs, ...rest } = SECTIONS;
    const text = markdown('X', { ...rest, How: '   ', Why: '' });

    // Act
    const run = board(['add', '--by', 'Ada', cardFile(text)]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /not ready/);
    assert.match(run.err, /Why, How, Tradeoffs/);
    assert.doesNotMatch(run.err, /What|Assumptions/);
    assert.equal(existsSync(file), false);
  });

  test('a card with no title or only a blank title fails and names it with the other gaps', () => {
    // Act
    const none = board(['add', '--by', 'Ada', cardFile(markdown('').replace(/^# .*$/m, ''))]);
    const blank = board(['add', '--by', 'Ada', cardFile(markdown('   '))]);
    const empty = board(['add', '--by', 'Ada', cardFile('')]);

    // Assert
    assert.equal(none.code, 1);
    assert.match(none.err, /missing or blank: Title\b/);
    assert.equal(blank.code, 1);
    assert.match(blank.err, /Title/);
    assert.equal(empty.code, 1);
    assert.match(
      empty.err,
      /Title, What, Why, How, Acceptance Criteria, Assumptions, Risks \/ Alternatives, Tradeoffs/,
    );
    assert.equal(existsSync(file), false);
  });

  test('a bare N/A without a reason is not filled; N/A with a reason is', () => {
    // Act
    const bare = board([
      'add',
      '--by',
      'Ada',
      cardFile(markdown('X', { ...SECTIONS, Assumptions: 'n/a.' })),
    ]);

    // Assert
    assert.equal(bare.code, 1);
    assert.match(bare.err, /Assumptions \(N\/A needs a short reason\)/);
    assert.equal(existsSync(file), false);
  });

  test('an unknown or repeated section fails and names it', () => {
    // Act
    const unknown = board(['add', '--by', 'Ada', cardFile(`${markdown()}\n## Notes\nmore`)]);
    const twice = board(['add', '--by', 'Ada', cardFile(`${markdown()}\n## why\nagain`)]);

    // Assert
    assert.equal(unknown.code, 1);
    assert.match(unknown.err, /Unknown section "Notes"/);
    assert.equal(twice.code, 1);
    assert.match(twice.err, /"Why" appears twice/);
    assert.equal(existsSync(file), false);
  });

  test('a title over 120 characters or a section over 4000 fails', () => {
    // Act
    const long = board(['add', '--by', 'Ada', cardFile(markdown('x'.repeat(121)))]);
    const section = board([
      'add',
      '--by',
      'Ada',
      cardFile(markdown('X', { ...SECTIONS, How: 'h'.repeat(4001) })),
    ]);

    // Assert
    assert.equal(long.code, 1);
    assert.match(long.err, /title has 1 to 120/);
    assert.equal(section.code, 1);
    assert.match(section.err, /How has at most 4000/);
  });

  test('add with no file, a missing file, two files or a bad design id fails', () => {
    // Act
    const none = board(['add', '--by', 'Ada']);
    const missing = board(['add', '--by', 'Ada', join(folder, 'nope.md')]);
    const two = board(['add', '--by', 'Ada', cardFile(), cardFile(markdown(), 'b.md')]);
    const design = board(['add', '--by', 'Ada', cardFile(), '--design', '../x; rm']);
    const shortForm = board(['add', '--by', 'Ada', 'Just a title']);

    // Assert
    assert.equal(none.code, 1);
    assert.match(none.err, /add takes a card file/);
    assert.equal(missing.code, 1);
    assert.match(missing.err, /Cannot read the card file/);
    assert.equal(two.code, 1);
    assert.match(two.err, /one card file/);
    assert.equal(design.code, 1);
    assert.match(design.err, /--design takes a design id/);
    assert.equal(shortForm.code, 1);
    assert.equal(existsSync(file), false);
  });
});

describe('error handling', () => {
  test('done with items waiting or failed fails, lists them and leaves the card In progress', () => {
    // Arrange
    const task = started();
    for (const n of ['1', '2', '4', '6']) board(['check', task.id, n, '--by', 'Grace']);
    board(['fail', task.id, '3', 'The new test passes without the change', '--by', 'Grace']);

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /2 verification points left/);
    assert.ok(run.err.includes(`3. ${DOD[2]} (failed: The new test passes without the change)`));
    assert.ok(run.err.includes(`5. ${DOD[4]} (waiting)`));
    assert.ok(!run.err.includes(`1. ${DOD[0]}`));
    assert.match(run.err, new RegExp(`check ${task.id} <n>`));
    assert.equal(tasks()[0].status, 'in-progress');
    assert.equal(tasks()[0].doneAt, null);
  });

  test('check and uncheck fail on a bad item number, a Todo or Done card, or an unknown id', () => {
    // Arrange
    const todo = added('todo');
    const doing = started('doing');
    const done = started('done');
    checkAll(done.id);
    board(['done', done.id, '--by', 'Grace']);

    // Act
    const zero = board(['check', doing.id, '0', '--by', 'Grace']);
    const seven = board(['check', doing.id, '7', '--by', 'Grace']);
    const word = board(['uncheck', doing.id, 'two', '--by', 'Grace']);
    const none = board(['check', doing.id, '--by', 'Grace']);
    const onTodo = board(['check', todo.id, '1', '--by', 'Grace']);
    const onDone = board(['uncheck', done.id, '1', '--by', 'Grace']);
    const unknown = board(['check', 'zzzzzz', '1', '--by', 'Grace']);
    const noReason = board(['fail', doing.id, '1', '  ', '--by', 'Grace']);
    const longReason = board(['fail', doing.id, '1', 'r'.repeat(501), '--by', 'Grace']);
    const failDone = board(['fail', done.id, '1', 'late', '--by', 'Grace']);
    const noQuestion = board(['ask', doing.id, '--by', 'Grace']);
    const askDone = board(['ask', done.id, 'Why?', '--by', 'Grace']);
    const longQuestion = board(['ask', doing.id, 'q'.repeat(1001), '--by', 'Grace']);
    const badBy = board(['check', doing.id, '1', '--by', '']);

    // Assert
    assert.equal(noReason.code, 1);
    assert.match(noReason.err, /reason of 1 to 500/);
    assert.equal(longReason.code, 1);
    assert.equal(failDone.code, 1);
    assert.match(failDone.err, /only a card In progress/);
    assert.equal(noQuestion.code, 1);
    assert.match(noQuestion.err, /question of 1 to 1000/);
    assert.equal(askDone.code, 1);
    assert.match(askDone.err, /is done/);
    assert.equal(longQuestion.code, 1);
    assert.equal(badBy.code, 1);
    assert.match(badBy.err, /--by takes a name/);
    for (const bad of [zero, seven, word, none]) {
      assert.equal(bad.code, 1);
      assert.match(bad.err, /item number from 1 to 6/);
    }
    assert.equal(onTodo.code, 1);
    assert.match(onTodo.err, /only a card In progress/);
    assert.equal(onDone.code, 1);
    assert.equal(unknown.code, 1);
    assert.match(unknown.err, /No card has the id zzzzzz/);
    assert.deepEqual(
      tasks()
        .find((task) => task.id === done.id)
        .dod.map((item) => item.state),
      ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'],
    );
  });

  test('start on a card In progress or Done fails', () => {
    // Arrange
    const task = started();

    // Act
    const doing = board(['start', task.id, '--by', 'Ada']);
    checkAll(task.id);
    board(['done', task.id, '--by', 'Grace']);
    const done = board(['start', task.id, '--by', 'Ada']);

    // Assert
    assert.equal(doing.code, 1);
    assert.match(doing.err, /only a card in Todo/);
    assert.equal(done.code, 1);
  });

  test('brief with no id and no CUBO_INPUT fails', () => {
    // Act
    const run = board(['brief']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /Say which card/);
  });

  test('brief with shell characters in CUBO_INPUT fails without running them', () => {
    // Arrange
    added();
    const pwned = join(folder, 'pwned');

    // Act
    const run = board(['brief'], { CUBO_INPUT: `$(touch ${pwned}); rm -rf ~` });

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /is not a card id/);
    assert.throws(() => readFileSync(pwned));
  });

  test('done on a Todo card or an unknown id fails', () => {
    // Arrange
    const task = added();

    // Act
    const todo = board(['done', task.id, '--by', 'Grace']);
    const unknown = board(['done', 'zzzzzz', '--by', 'Grace']);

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
    const run = board(['add', '--by', 'Ada', cardFile()]);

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

describe('error paths of every verb', () => {
  test('every verb that takes an id fails on an unknown id and leaves the board as it is', () => {
    // Arrange
    added();
    const before = readFileSync(file, 'utf8');

    // Act
    const runs = [
      board(['start', 'zzzzzz', '--by', 'Ada']),
      board(['check', 'zzzzzz', '1', '--by', 'Grace']),
      board(['uncheck', 'zzzzzz', '1', '--by', 'Grace']),
      board(['fail', 'zzzzzz', '1', 'why', '--by', 'Grace']),
      board(['ask', 'zzzzzz', 'Why?', '--by', 'Grace']),
      board(['answered', 'zzzzzz', '--by', 'Grace']),
      board(['done', 'zzzzzz', '--by', 'Grace']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /No card has the id zzzzzz/);
      assert.equal(run.out, '');
    }
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('every verb that takes an id fails on a malformed id', () => {
    // Arrange
    added();

    // Act
    const runs = [
      board(['start', 'ABCDEF', '--by', 'Ada']),
      board(['check', 'abc', '1', '--by', 'Grace']),
      board(['uncheck', 'abcdefg', '1', '--by', 'Grace']),
      board(['fail', '../x', '1', 'why', '--by', 'Grace']),
      board(['ask', 'ab cd!', 'Why?', '--by', 'Grace']),
      board(['answered', 'ABCDEF', '--by', 'Grace']),
      board(['done', 'abc-12', '--by', 'Grace']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /is not a card id/);
    }
  });

  test('every verb that takes an id fails without one', () => {
    // Act
    const runs = [
      board(['start', '', '--by', 'Ada']),
      board(['check', '--by', 'Grace']),
      board(['uncheck', '--by', 'Grace']),
      board(['fail', '--by', 'Grace']),
      board(['ask', '--by', 'Grace']),
      board(['answered', '--by', 'Grace']),
      board(['done', '--by', 'Grace']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /Say which card: its id/);
    }
    assert.equal(existsSync(file), false);
  });

  test('fail without an item number or without a reason fails and leaves the item waiting', () => {
    // Arrange
    const task = started();

    // Act
    const noItem = board(['fail', task.id, '--by', 'Grace']);
    const noReason = board(['fail', task.id, '2', '--by', 'Grace']);

    // Assert
    assert.equal(noItem.code, 1);
    assert.match(noItem.err, /item number from 1 to 6/);
    assert.equal(noReason.code, 1);
    assert.match(noReason.err, /reason of 1 to 500/);
    assert.equal(tasks()[0].dod[1].state, 'wait');
  });

  test('an item number that is not a whole number fails; one with spaces around it passes', () => {
    // Arrange
    const task = started();

    // Act
    const half = board(['check', task.id, '1.5', '--by', 'Grace']);
    const negative = board(['check', task.id, '-1', '--by', 'Grace']);
    const spaced = board(['check', task.id, ' 2 ', '--by', 'Grace']);

    // Assert
    assert.equal(half.code, 1);
    assert.match(half.err, /item number from 1 to 6/);
    assert.equal(negative.code, 1);
    assert.equal(spaced.code, 0);
    assert.equal(tasks()[0].dod[1].state, 'ok');
  });

  test('--by over 80 characters or with no name fails on add, check, fail and ask', () => {
    // Arrange
    const task = started();
    const long = 'n'.repeat(81);

    // Act
    const runs = [
      board(['add', cardFile(), '--by', long]),
      board(['add', cardFile(), '--by']),
      board(['check', task.id, '1', '--by', long]),
      board(['fail', task.id, '1', 'why', '--by', '   ']),
      board(['ask', task.id, 'Why?', '--by']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /--by takes a name of 1 to 80/);
    }
    assert.equal(tasks().length, 1);
    assert.equal(tasks()[0].dod[0].state, 'wait');
    assert.equal('question' in tasks()[0], false);
  });

  test('--by of exactly 80 characters is kept', () => {
    // Act
    const run = board(['add', cardFile(), '--by', 'n'.repeat(80)]);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].createdBy, 'n'.repeat(80));
  });

  test('add with no --by is refused, says to add --by <your name>, and leaves the board as it is', () => {
    // Arrange
    added('first');
    const before = readFileSync(file, 'utf8');

    // Act
    const fromFile = board(['add', cardFile()]);
    const stdin = board(['add', '--stdin'], {}, { input: markdown() });

    // Assert
    for (const run of [fromFile, stdin]) {
      assert.equal(run.code, 1);
      assert.match(run.err, /add needs --by <your name>/);
      assert.equal(run.out, '');
    }
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  test('add with no --by on a new board makes no board file', () => {
    // Act
    const run = board(['add', cardFile()]);

    // Assert
    assert.equal(run.code, 1);
    assert.equal(existsSync(file), false);
  });

  test('a card started twice keeps its first start time', () => {
    // Arrange
    const task = started();
    const first = tasks()[0].startedAt;

    // Act
    const again = board(['start', task.id, '--by', 'Ada']);

    // Assert
    assert.equal(again.code, 1);
    assert.match(
      again.err,
      new RegExp(`Card ${task.id} is in-progress; only a card in Todo can start`),
    );
    assert.equal(tasks()[0].startedAt, first);
  });

  test('check, uncheck and fail on a Todo card fail and leave its checklist waiting', () => {
    // Arrange
    const task = added();

    // Act
    const runs = [
      board(['check', task.id, '1', '--by', 'Grace']),
      board(['uncheck', task.id, '1', '--by', 'Grace']),
      board(['fail', task.id, '1', 'why', '--by', 'Grace']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /is todo; only a card In progress/);
    }
    assert.ok(tasks()[0].dod.every((item) => item.state === 'wait'));
  });

  test('done with no item passed lists all six as waiting', () => {
    // Arrange
    const task = started();

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /6 verification points left/);
    DOD.forEach((text, index) => {
      assert.ok(run.err.includes(`${index + 1}. ${text} (waiting)`), text);
    });
  });

  test('done with five passed and one failed names the single point left', () => {
    // Arrange
    const task = started();
    for (const n of ['1', '2', '3', '4', '5']) board(['check', task.id, n, '--by', 'Grace']);
    board(['fail', task.id, '6', 'A token is in .env', '--by', 'Grace']);

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /1 verification point left:/);
    assert.ok(run.err.includes(`6. ${DOD[5]} (failed: A token is in .env)`));
    assert.equal(tasks()[0].status, 'in-progress');
  });

  test('done after a pass is unchecked again fails', () => {
    // Arrange
    const task = started();
    checkAll(task.id);
    board(['uncheck', task.id, '4', '--by', 'Grace']);

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 1);
    assert.ok(run.err.includes(`4. ${DOD[3]} (waiting)`));
  });

  test('ask on a Todo card is allowed; answered with no open question changes nothing', () => {
    // Arrange
    const task = added();
    const before = readFileSync(file, 'utf8');

    // Act
    const answered = board(['answered', task.id, '--by', 'Grace']);
    const after = readFileSync(file, 'utf8');
    const ask = board(['ask', task.id, 'Which format?', '--by', 'Grace']);

    // Assert
    assert.equal(answered.code, 0);
    assert.equal(after, before);
    assert.equal(ask.code, 0);
    assert.equal(tasks()[0].question.text, 'Which format?');
  });

  test('a second question replaces the open one', () => {
    // Arrange
    const task = started();
    board(['ask', task.id, 'First?', '--by', 'Grace']);

    // Act
    const run = board(['ask', task.id, 'Second?', '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].question.text, 'Second?');
  });

  test('no verb prints the usage and fails', () => {
    // Act
    const run = board([]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /^Usage: node \.cubo\/apps\/kanban\/board\.mjs <verb>/);
  });
});

describe('ready gate edges', () => {
  test('a section with only blank lines is blank and fails the gate', () => {
    // Act
    const run = board([
      'add',
      '--by',
      'Ada',
      cardFile(markdown('X', { ...SECTIONS, What: '\n   \n\t\n' })),
    ]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /missing or blank: What\./);
    assert.equal(existsSync(file), false);
  });

  test('a heading with no section name fails as an unknown section', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile(`${markdown()}\n##\nmore`)]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /Unknown section ""/);
  });

  test('sub-headings and a second "#" line inside a section stay part of its text', () => {
    // Arrange
    const how = '### Step 1\nDo it.\n# Not a title\nDone.';

    // Act
    const run = board(['add', '--by', 'Ada', cardFile(markdown('X', { ...SECTIONS, How: how }))]);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].title, 'X');
    assert.equal(tasks()[0].how, how);
  });

  test('a card file with Windows line endings reads the same', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile(markdown().replace(/\n/g, '\r\n'))]);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].what, SECTIONS.What);
    assert.equal(tasks()[0].acceptanceCriteria, SECTIONS['Acceptance Criteria']);
  });

  test('a card file over 60000 characters fails', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile(`${markdown()}\n${' '.repeat(60001)}`)]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /at most 60000 characters/);
    assert.equal(existsSync(file), false);
  });

  test('add --stdin with nothing on stdin fails the gate', () => {
    // Act
    const run = board(['add', '--by', 'Ada', '--stdin'], {}, { input: '' });

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /not ready/);
  });

  test('add with both a file and --stdin fails', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile(), '--stdin'], {}, { input: markdown() });

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /one card file, or --stdin, not both/);
    assert.equal(existsSync(file), false);
  });
});

describe('boards in the old format', () => {
  function oldBoard(dod, status = 'in-progress') {
    const task = added();
    const old = JSON.parse(readFileSync(file, 'utf8'));
    old.tasks[0].status = status;
    if (dod === undefined) delete old.tasks[0].dod;
    else old.tasks[0].dod = dod;
    writeFileSync(file, JSON.stringify(old));
    return task;
  }

  test('state prints an old board as it is stored', () => {
    // Arrange
    oldBoard(DOD.map((text) => ({ text, done: true })));
    const stored = JSON.parse(readFileSync(file, 'utf8'));

    // Act
    const run = board(['state']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(JSON.parse(run.out), stored);
  });

  test('done on an old card with every tick done:false lists all six as waiting', () => {
    // Arrange
    const task = oldBoard(DOD.map((text) => ({ text, done: false })));

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /6 verification points left/);
    assert.equal(tasks()[0].status, 'in-progress');
  });

  test('done on an old card with every tick done:true moves it to Done', () => {
    // Arrange
    const task = oldBoard(DOD.map((text) => ({ text, done: true })));

    // Act
    const run = board(['done', task.id, '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].status, 'done');
  });

  test('a check on an old card turns every tick into a state, keeping its done ticks', () => {
    // Arrange
    const task = oldBoard(DOD.map((text, index) => ({ text, done: index < 2 })));

    // Act
    const run = board(['check', task.id, '3', '--by', 'Grace']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(
      tasks()[0].dod,
      DOD.map((text, index) => ({
        text,
        state: index < 3 ? 'ok' : 'wait',
        auto: AUTO[index],
      })),
    );
  });

  test('a card from before the checklist (no dod) gets the six points on its first check', () => {
    // Arrange
    const task = oldBoard(undefined);

    // Act
    const blocked = board(['done', task.id, '--by', 'Grace']);
    const check = board(['check', task.id, '1', '--by', 'Grace']);

    // Assert
    assert.equal(blocked.code, 1);
    assert.match(blocked.err, /6 verification points left/);
    assert.equal(check.code, 0);
    assert.deepEqual(
      tasks()[0].dod,
      DOD.map((text, index) => ({ text, state: index === 0 ? 'ok' : 'wait', auto: AUTO[index] })),
    );
  });

  test('an old Todo card with no dod has a brief that lists the six points', () => {
    // Arrange
    const task = oldBoard(undefined, 'todo');

    // Act
    const run = board(['brief', task.id]);

    // Assert
    assert.equal(run.code, 0);
    for (const [index, text] of DOD.entries()) {
      assert.ok(run.out.includes(`${index + 1}. ${text}`), text);
    }
  });
});

describe('a missing or corrupt board file', () => {
  test('state on a missing board prints an empty board and does not create the file', () => {
    // Act
    const run = board(['state']);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(existsSync(file), false);
    assert.equal(existsSync(dirname(file)), false);
  });

  test('a verb on a card of a missing board fails with no card and creates no board', () => {
    // Act
    const runs = [
      board(['start', 'abcdef', '--by', 'Ada']),
      board(['done', 'abcdef', '--by', 'Grace']),
      board(['answered', 'abcdef', '--by', 'Grace']),
    ];

    // Assert
    for (const run of runs) {
      assert.equal(run.code, 1);
      assert.match(run.err, /No card has the id abcdef/);
    }
    assert.equal(existsSync(file), false);
  });

  test('clear-done on a missing board writes an empty board', () => {
    // Act
    const run = board(['clear-done']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(JSON.parse(run.out), { version: 1, tasks: [] });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { version: 1, tasks: [] });
  });

  test('add on a missing board creates its folder and the file', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile()]);

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks().length, 1);
  });

  for (const [name, content, message] of [
    ['an empty file', '', /not valid JSON/],
    ['truncated JSON', '{"tasks": [{"id": "abc', /not valid JSON/],
    ['an object with no tasks', '{}', /has no "tasks" list/],
    ['tasks that is not a list', '{"tasks": {}}', /has no "tasks" list/],
    ['null', 'null', /has no "tasks" list/],
    ['a list', '[]', /has no "tasks" list/],
    ['a null task', '{"tasks":[null]}', /is not valid; fix or remove it/],
    ['a number task', '{"tasks":[1]}', /is not valid; fix or remove it/],
    ['a text task', '{"tasks":["abcdef"]}', /is not valid; fix or remove it/],
    ['a list task', '{"tasks":[[]]}', /is not valid; fix or remove it/],
    [
      'a card followed by a null task',
      '{"tasks":[{"id":"abcdef","status":"in-progress","title":"X","dod":[]},null]}',
      /is not valid; fix or remove it/,
    ],
  ]) {
    test(`${name} fails every verb, is left as it is and leaves no lock or temp file`, () => {
      // Arrange
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);

      // Act
      const runs = [
        board(['state']),
        board(['add', '--by', 'Ada', cardFile()]),
        board(['start', 'abcdef', '--by', 'Ada']),
        board(['check', 'abcdef', '1', '--by', 'Grace']),
        board(['ask', 'abcdef', 'Why?', '--by', 'Grace']),
        board(['answered', 'abcdef', '--by', 'Grace']),
        board(['done', 'abcdef', '--by', 'Grace']),
        board(['clear-done']),
      ];

      // Assert
      for (const run of runs) {
        assert.equal(run.code, 1);
        assert.match(run.err, message);
        assert.ok(run.err.includes(file), 'names the file');
      }
      assert.equal(readFileSync(file, 'utf8'), content);
      assert.deepEqual(readdirSync(dirname(file)), ['kanban.json']);
    });
  }

  test('KANBAN_FILE as a relative path is read from the current folder', () => {
    // Act
    const run = board(['add', '--by', 'Ada', cardFile()], { KANBAN_FILE: 'boards/k.json' });

    // Assert
    assert.equal(run.code, 0);
    assert.equal(
      JSON.parse(readFileSync(join(folder, 'boards', 'k.json'), 'utf8')).tasks.length,
      1,
    );
  });
});

describe('clear-done', () => {
  test('leaves every Todo and In progress card exactly as it was', () => {
    // Arrange
    const todo = added('todo');
    const doing = started('doing');
    board(['check', doing.id, '2', '--by', 'Grace']);
    board(['fail', doing.id, '3', 'flaky', '--by', 'Grace']);
    board(['ask', doing.id, 'Which?', '--by', 'Grace']);
    const done = started('done');
    checkAll(done.id);
    board(['done', done.id, '--by', 'Grace']);
    const kept = tasks().filter((task) => task.id !== done.id);

    // Act
    const run = board(['clear-done']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(tasks(), kept);
    assert.deepEqual(JSON.parse(run.out).tasks, kept);
    assert.deepEqual(
      kept.map((task) => task.id),
      [todo.id, doing.id],
    );
  });

  test('with no Done card leaves the board unchanged', () => {
    // Arrange
    added('a');
    started('b');
    const before = tasks();

    // Act
    const run = board(['clear-done']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(tasks(), before);
  });

  test('with only Done cards empties the board', () => {
    // Arrange
    for (const title of ['a', 'b']) {
      const task = started(title);
      checkAll(task.id);
      board(['done', task.id, '--by', 'Grace']);
    }

    // Act
    const run = board(['clear-done']);

    // Assert
    assert.equal(run.code, 0);
    assert.deepEqual(tasks(), []);
  });
});

describe('shell-looking input is plain text', () => {
  const nasty = (pwned) => `"; rm -rf x; $(touch ${pwned}) \`touch ${pwned}\` 'q' \\ && echo $HOME`;

  test('a card title, its sections and --by keep the text as written and run nothing', () => {
    // Arrange
    const pwned = join(folder, 'pwned');
    const text = nasty(pwned);
    const card = markdown(text.slice(0, 120), {
      ...SECTIONS,
      What: text,
      How: `| ${text} > /tmp/x`,
    });

    // Act
    const run = board(['add', cardFile(card), '--by', text.slice(0, 80)]);

    // Assert
    assert.equal(run.code, 0);
    const [task] = tasks();
    assert.equal(task.title, text.slice(0, 120));
    assert.equal(task.what, text);
    assert.equal(task.how, `| ${text} > /tmp/x`);
    assert.equal(task.createdBy, text.slice(0, 80));
    assert.equal(existsSync(pwned), false);
  });

  test('the same text through --stdin is kept as written', () => {
    // Arrange
    const pwned = join(folder, 'pwned');
    const text = nasty(pwned);

    // Act
    const run = board(
      ['add', '--by', 'Ada', '--stdin'],
      {},
      { input: markdown('X', { ...SECTIONS, Why: text }) },
    );

    // Assert
    assert.equal(run.code, 0);
    assert.equal(tasks()[0].why, text);
    assert.equal(existsSync(pwned), false);
  });

  test('a fail reason and a question keep the text as written, and the brief prints it back', () => {
    // Arrange
    const pwned = join(folder, 'pwned');
    const text = nasty(pwned);
    const task = added('X');
    const old = JSON.parse(readFileSync(file, 'utf8'));
    old.tasks[0].what = text;
    writeFileSync(file, JSON.stringify(old));

    // Act
    const start = board(['brief', task.id]);
    board(['start', task.id, '--by', 'Ada']);
    const fail = board(['fail', task.id, '1', text, '--by', 'Grace']);
    const ask = board(['ask', task.id, text, '--by', 'Grace']);

    // Assert
    assert.equal(start.code, 0);
    assert.ok(start.out.includes(`## What\n${text}\n`));
    assert.equal(fail.code, 0);
    assert.equal(tasks()[0].dod[0].reason, text);
    assert.equal(ask.code, 0);
    assert.equal(tasks()[0].question.text, text);
    assert.equal(existsSync(pwned), false);
  });

  test('shell characters as an id or an item number are refused, not run', () => {
    // Arrange
    const pwned = join(folder, 'pwned');
    const task = started();

    // Act
    const id = board(['done', `$(touch ${pwned})`, '--by', 'Grace']);
    const item = board(['check', task.id, `1; touch ${pwned}`, '--by', 'Grace']);

    // Assert
    assert.equal(id.code, 1);
    assert.match(id.err, /is not a card id/);
    assert.equal(item.code, 1);
    assert.match(item.err, /item number/);
    assert.equal(existsSync(pwned), false);
  });
});

describe('concurrency and the lock', () => {
  function boardAsync(args) {
    const { CUBO_INPUT: _input, ...rest } = process.env;
    return new Promise((done) => {
      const child = spawn(process.execPath, [BOARD, ...args], {
        cwd: folder,
        env: { ...rest, KANBAN_FILE: file },
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
      });
      child.stderr.on('data', (chunk) => {
        err += chunk;
      });
      child.on('close', (code) => done({ code, out: out.trim(), err: err.trim() }));
    });
  }

  test('two add processes at once both keep their cards', async () => {
    // Arrange
    const a = cardFile(markdown('A'), 'a.md');
    const b = cardFile(markdown('B'), 'b.md');

    // Act
    const runs = await Promise.all([
      boardAsync(['add', '--by', 'Ada', a]),
      boardAsync(['add', '--by', 'Ada', b]),
    ]);

    // Assert
    for (const run of runs) assert.equal(run.code, 0, run.err);
    assert.deepEqual(
      tasks()
        .map((task) => task.title)
        .sort(),
      ['A', 'B'],
    );
  });

  test('ten add processes at once keep all ten cards with distinct ids', async () => {
    // Arrange
    const titles = Array.from({ length: 10 }, (_, index) => `card ${index}`);
    const files = titles.map((title, index) => cardFile(markdown(title), `${index}.md`));

    // Act
    const runs = await Promise.all(files.map((path) => boardAsync(['add', '--by', 'Ada', path])));

    // Assert
    for (const run of runs) assert.equal(run.code, 0, run.err);
    assert.deepEqual(
      tasks()
        .map((task) => task.title)
        .sort(),
      [...titles].sort(),
    );
    assert.equal(new Set(tasks().map((task) => task.id)).size, 10);
    assert.deepEqual(readdirSync(dirname(file)), ['kanban.json']);
  });

  test('two processes starting the same card at once: exactly one starts it', async () => {
    // Arrange
    const task = added();

    // Act
    const runs = await Promise.all([
      boardAsync(['start', task.id, '--by', 'Ada']),
      boardAsync(['start', task.id, '--by', 'Grace']),
    ]);

    // Assert
    assert.deepEqual(runs.map((run) => run.code).sort(), [0, 1]);
    assert.match(runs.find((run) => run.code === 1).err, /only a card in Todo can start/);
    assert.equal(tasks()[0].status, 'in-progress');
  });

  test('checks of all six points at once all land', async () => {
    // Arrange
    const task = started();

    // Act
    const runs = await Promise.all(
      ['1', '2', '3', '4', '5', '6'].map((n) => boardAsync(['check', task.id, n, '--by', 'Grace'])),
    );

    // Assert
    for (const run of runs) assert.equal(run.code, 0, run.err);
    assert.ok(tasks()[0].dod.every((item) => item.state === 'ok'));
  });

  test('a stale lock (over 10 seconds old) is taken over and removed', () => {
    // Arrange
    mkdirSync(dirname(file), { recursive: true });
    const lock = `${file}.lock`;
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 20000);
    utimesSync(lock, old, old);

    // Act
    const run = board(['add', '--by', 'Ada', cardFile()]);

    // Assert
    assert.equal(run.code, 0, run.err);
    assert.equal(tasks().length, 1);
    assert.equal(existsSync(lock), false);
  });

  test('a fresh lock held by another process makes add fail as busy and leaves the board as it is', () => {
    // Arrange
    added('first');
    const before = readFileSync(file, 'utf8');
    const lock = `${file}.lock`;
    writeFileSync(lock, '');

    // Act
    const run = board(['add', '--by', 'Ada', cardFile(markdown('second'))]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /The board is busy; try again in a moment/);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.equal(existsSync(lock), true, 'the other holder keeps its lock');
  });

  test('a failing verb releases the lock', () => {
    // Arrange
    added();

    // Act
    const failed = board(['start', 'zzzzzz', '--by', 'Ada']);
    const next = board(['add', '--by', 'Ada', cardFile(markdown('next'))]);

    // Assert
    assert.equal(failed.code, 1);
    assert.equal(existsSync(`${file}.lock`), false);
    assert.equal(next.code, 0);
  });
});
