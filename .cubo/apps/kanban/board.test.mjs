// Tests for board.mjs: node --test .cubo/apps/kanban/board.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  board(['start', task.id]);
  return task;
}

function checkAll(id) {
  for (let n = 1; n <= 6; n += 1) board(['check', id, String(n)]);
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

  test('start moves a Todo card to In progress and prints the brief with the description, the checklist and its commands', () => {
    // Arrange
    const task = added('X', ['--design', 'mock-1']);

    // Act
    const run = board(['start', task.id]);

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
    assert.ok(run.out.includes(`${cmd} answered ${task.id}`));
    assert.ok(run.out.endsWith(`When all six pass, run: ${cmd} done ${task.id}`));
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

  test('check passes an item, uncheck sets it back to waiting, and --by records the lead', () => {
    // Arrange
    const task = started();

    // Act
    const check = board(['check', task.id, '3', '--by', 'Grace']);
    const states = tasks()[0].dod.map((item) => item.state);
    const uncheck = board(['uncheck', task.id, '3']);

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
    const check = board(['check', task.id, '2']);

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
    const answered = board(['answered', task.id]);
    const before = readFileSync(file, 'utf8');
    const again = board(['answered', task.id]);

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
    const blocked = board(['done', task.id]);
    board(['check', task.id, '5']);
    const done = board(['done', task.id]);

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
    const doing = started('doing');
    const done = started('done');
    checkAll(done.id);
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
    const run = spawnSync(process.execPath, [BOARD, 'add', cardFile(markdown('From a tree'))], {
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

describe('ready gate', () => {
  test('a card with blank or missing required sections fails, names every one and adds nothing', () => {
    // Arrange
    const { Why: _why, Tradeoffs: _tradeoffs, ...rest } = SECTIONS;
    const text = markdown('X', { ...rest, How: '   ', Why: '' });

    // Act
    const run = board(['add', cardFile(text)]);

    // Assert
    assert.equal(run.code, 1);
    assert.match(run.err, /not ready/);
    assert.match(run.err, /Why, How, Tradeoffs/);
    assert.doesNotMatch(run.err, /What|Assumptions/);
    assert.equal(existsSync(file), false);
  });

  test('a card with no title or only a blank title fails and names it with the other gaps', () => {
    // Act
    const none = board(['add', cardFile(markdown('').replace(/^# .*$/m, ''))]);
    const blank = board(['add', cardFile(markdown('   '))]);
    const empty = board(['add', cardFile('')]);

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
    const bare = board(['add', cardFile(markdown('X', { ...SECTIONS, Assumptions: 'n/a.' }))]);

    // Assert
    assert.equal(bare.code, 1);
    assert.match(bare.err, /Assumptions \(N\/A needs a short reason\)/);
    assert.equal(existsSync(file), false);
  });

  test('an unknown or repeated section fails and names it', () => {
    // Act
    const unknown = board(['add', cardFile(`${markdown()}\n## Notes\nmore`)]);
    const twice = board(['add', cardFile(`${markdown()}\n## why\nagain`)]);

    // Assert
    assert.equal(unknown.code, 1);
    assert.match(unknown.err, /Unknown section "Notes"/);
    assert.equal(twice.code, 1);
    assert.match(twice.err, /"Why" appears twice/);
    assert.equal(existsSync(file), false);
  });

  test('a title over 120 characters or a section over 4000 fails', () => {
    // Act
    const long = board(['add', cardFile(markdown('x'.repeat(121)))]);
    const section = board(['add', cardFile(markdown('X', { ...SECTIONS, How: 'h'.repeat(4001) }))]);

    // Assert
    assert.equal(long.code, 1);
    assert.match(long.err, /title has 1 to 120/);
    assert.equal(section.code, 1);
    assert.match(section.err, /How has at most 4000/);
  });

  test('add with no file, a missing file, two files or a bad design id fails', () => {
    // Act
    const none = board(['add']);
    const missing = board(['add', join(folder, 'nope.md')]);
    const two = board(['add', cardFile(), cardFile(markdown(), 'b.md')]);
    const design = board(['add', cardFile(), '--design', '../x; rm']);
    const shortForm = board(['add', 'Just a title']);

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
    for (const n of ['1', '2', '4', '6']) board(['check', task.id, n]);
    board(['fail', task.id, '3', 'The new test passes without the change']);

    // Act
    const run = board(['done', task.id]);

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
    board(['done', done.id]);

    // Act
    const zero = board(['check', doing.id, '0']);
    const seven = board(['check', doing.id, '7']);
    const word = board(['uncheck', doing.id, 'two']);
    const none = board(['check', doing.id]);
    const onTodo = board(['check', todo.id, '1']);
    const onDone = board(['uncheck', done.id, '1']);
    const unknown = board(['check', 'zzzzzz', '1']);
    const noReason = board(['fail', doing.id, '1', '  ']);
    const longReason = board(['fail', doing.id, '1', 'r'.repeat(501)]);
    const failDone = board(['fail', done.id, '1', 'late']);
    const noQuestion = board(['ask', doing.id]);
    const askDone = board(['ask', done.id, 'Why?']);
    const longQuestion = board(['ask', doing.id, 'q'.repeat(1001)]);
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
    const doing = board(['start', task.id]);
    checkAll(task.id);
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
    const run = board(['add', cardFile()]);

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
