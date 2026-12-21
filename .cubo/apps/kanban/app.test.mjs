// Tests for APP.md and page.html wiring: node --test .cubo/apps/kanban/app.test.mjs
// The page script runs in jsdom (a dependency of the console package, installed at the repo root) with a fake parent
// that records what the page posts, and timers the test fires itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// jsdom is a dependency of the console package, hoisted to the repo root by `npm run setup`. Where it cannot be
// resolved (an install that skipped the console), the page tests skip with a reason instead of crashing the run.
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  JSDOM = undefined;
}

const here = dirname(fileURLToPath(import.meta.url));
const appMd = readFileSync(join(here, 'APP.md'), 'utf8');
const page = readFileSync(join(here, 'page.html'), 'utf8');

const card = (id, status = 'todo', extra = {}) => ({
  id,
  title: `Card ${id}`,
  status,
  dod: [],
  createdBy: 'Ada',
  createdAt: '2026-12-01T00:00:00.000Z',
  startedAt: null,
  doneAt: null,
  ...extra,
});

/** Loads the page; `posts` collects what it sends to its parent, `fire` runs its pending timeouts. */
function loadPage(lang = 'en-GB') {
  const posts = [];
  const timeouts = [];
  let nextTimer = 0;
  const parent = { postMessage: (message) => posts.push(JSON.parse(JSON.stringify(message))) };
  const dom = new JSDOM(page, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      Object.defineProperty(window, 'parent', { value: parent, configurable: true });
      Object.defineProperty(window.navigator, 'language', { value: lang, configurable: true });
      window.setInterval = () => 0;
      window.setTimeout = (callback, ms) => {
        nextTimer += 1;
        timeouts.push({ callback, ms, id: nextTimer });
        return nextTimer;
      };
      window.clearTimeout = (id) => {
        const at = timeouts.findIndex((timeout) => timeout.id === id);
        if (at >= 0) timeouts.splice(at, 1);
      };
    },
  });
  const { window } = dom;
  const send = (tasks, running = [], extra = {}) =>
    window.dispatchEvent(
      new window.MessageEvent('message', {
        data: { type: 'cubo:state', state: JSON.stringify({ version: 1, tasks }), running, ...extra },
        source: parent,
      }),
    );
  return {
    window,
    posts,
    send,
    startButton: () => window.document.querySelector('button[data-role="start"]'),
    startButtonOf: (id) => window.document.querySelector(`.card[data-id="${id}"] button[data-role="start"]`),
    // What the user reads: the body without its script (the script holds every message of both languages).
    text: () => {
      const body = window.document.body.cloneNode(true);
      body.querySelectorAll('script').forEach((script) => script.remove());
      return body.textContent;
    },
    fire: () => timeouts.splice(0).forEach((timeout) => timeout.callback()),
    timeouts,
  };
}

describe('APP.md', () => {
  test('Start runs board.mjs brief for the lead and never names CUBO_INPUT on its Run line', () => {
    // Arrange
    const section = appMd.split('\n## Start\n')[1]?.split('\n## ')[0] ?? '';
    // Act
    const lines = section.trim().split('\n');
    // Assert
    assert.deepEqual(lines, ['Run: node .cubo/apps/kanban/board.mjs brief', 'Lead: yes']);
  });

  test('State and Clear done are not lead commands', () => {
    // Arrange / Act
    const leads = appMd.match(/^Lead: yes$/gm) ?? [];
    // Assert
    assert.equal(leads.length, 1);
  });

  test('says both switches must be on and that the lead moves the card', () => {
    // Arrange / Act / Assert
    assert.match(appMd, /Both\s+switches must be on in Library › Apps/);
    assert.match(appMd, /the lead moves the card when it starts/);
    assert.doesNotMatch(appMd, /still moves to In progress but no lead/);
  });
});

const SKIP_PAGE = JSDOM ? false : 'jsdom cannot be resolved: run `npm run setup` at the repo root to test page.html';

describe('page.html in a browser', { skip: SKIP_PAGE }, () => {
  test('the Start click posts the start command with the card id, after saying both switches matter', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.posts.length = 0;

    // Act
    app.startButton().click();

    // Assert
    assert.deepEqual(app.posts, [{ type: 'cubo:run', command: 'start', input: 'abc123' }]);
    assert.match(app.text(), /both switches are on in Library › Apps/);
  });

  test('a click while a start is running posts nothing', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')], ['start']);
    app.posts.length = 0;

    // Act
    app.startButton().click();

    // Assert
    assert.deepEqual(app.posts, []);
  });

  test('the board is read again when the run ends', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.posts.length = 0;

    // Act
    app.send([card('abc123')], []);

    // Assert
    assert.deepEqual(app.posts, [{ type: 'cubo:run', command: 'state' }]);
  });

  test('the wait cap is two minutes, set at the click, and nothing fires before it', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);

    // Act
    app.startButton().click();

    // Assert
    assert.deepEqual(app.timeouts.map((timeout) => timeout.ms), [120000]);
  });

  test('after the run it says it is waiting for the lead, and not that none came', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);

    // Act
    app.send([card('abc123')], []);

    // Assert
    assert.match(app.text(), /Waiting for the lead to pick up the card…/);
    assert.doesNotMatch(app.text(), /No lead has picked up/);
  });

  test('a start run the page never sees still waits, and still warns at the cap', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();

    // Act
    app.fire();

    // Assert
    assert.match(app.text(), /No lead has picked up the card yet\. If none is coming, check both switches in Library › Apps\./);
  });

  test('the warning shows only after the cap, in warning style, and a refresh before it adds nothing', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);
    app.send([card('abc123')]);
    const before = app.text();

    // Act
    app.fire();

    // Assert
    assert.doesNotMatch(before, /No lead has picked up/);
    assert.match(app.text(), /No lead has picked up the card yet/);
    assert.ok(app.window.document.getElementById('message').classList.contains('error'));
  });

  test('Start is disabled with a reason while the card waits for its lead, and a second click posts nothing', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')]);
    app.posts.length = 0;

    // Act
    app.startButton().click();

    // Assert
    assert.equal(app.startButton().getAttribute('aria-disabled'), 'true');
    assert.match(app.startButton().title, /Waiting for the lead/);
    assert.deepEqual(app.posts, []);
    assert.equal(app.timeouts.length, 1);
  });

  test('Start is available again after the cap, and a click then posts start again', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.fire();
    app.posts.length = 0;
    const available = app.startButton().getAttribute('aria-disabled');

    // Act
    app.startButton().click();

    // Assert
    assert.equal(available, null);
    assert.deepEqual(app.posts, [{ type: 'cubo:run', command: 'start', input: 'abc123' }]);
  });

  test('two cards asked to start are tracked apart: one leaving Todo does not end the other\'s wait', () => {
    // Arrange
    const app = loadPage();
    const both = () => [card('aaa111'), card('bbb222')];
    app.send(both());
    app.startButtonOf('aaa111').click();
    app.send(both());
    app.startButtonOf('bbb222').click();
    app.send(both(), ['start']);
    app.send(both(), []);

    // Act
    app.send([card('aaa111', 'in-progress', { lead: 'Grace' }), card('bbb222')]);

    // Assert
    assert.equal(app.timeouts.length, 1);
    assert.match(app.text(), /Waiting for the lead/);
    assert.equal(app.startButtonOf('bbb222').getAttribute('aria-disabled'), 'true');
    app.fire();
    assert.match(app.text(), /No lead has picked up/);
  });

  test('when the card leaves Todo the notice goes and its timer is cleared', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);

    // Act
    app.send([card('abc123', 'in-progress', { lead: 'Grace', startedAt: '2026-12-02T00:00:00.000Z' })]);

    // Assert
    assert.equal(app.timeouts.length, 0);
    assert.doesNotMatch(app.text(), /Waiting for the lead|No lead has picked up/);
  });

  test('a warning is cleared once the card finally leaves Todo', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.fire();

    // Act
    app.send([card('abc123', 'in-progress', { lead: 'Grace' })]);

    // Assert
    assert.doesNotMatch(app.text(), /No lead has picked up/);
  });

  test('a second card\'s Start notice does not lose the first card\'s wait: it comes back on its own', () => {
    // Arrange
    const app = loadPage();
    const both = () => [card('aaa111'), card('bbb222')];
    app.send(both());
    app.startButtonOf('aaa111').click();
    app.send(both(), ['start']);
    app.send(both(), []);

    // Act
    app.startButtonOf('bbb222').click();
    const asked = app.text();
    app.send(both(), ['start']);
    app.send(both(), []);

    // Assert
    assert.match(asked, /Asked to start "/);
    assert.match(app.text(), /Waiting for the lead/);
    assert.doesNotMatch(app.text(), /Asked to start/);
  });

  test('the cap does not replace a message the user has not read, and Start still re-enables', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);
    const doc = app.window.document;
    const drag = (type, target) => {
      const event = new app.window.Event(type, { bubbles: true, cancelable: true });
      event.dataTransfer = { setData() {}, effectAllowed: '', dropEffect: '' };
      target.dispatchEvent(event);
    };
    drag('dragstart', doc.querySelector('.card'));
    drag('drop', doc.getElementById('in-progress'));

    // Act
    app.fire();

    // Assert
    assert.match(app.text(), /To start a card, use its Start button\./);
    assert.doesNotMatch(app.text(), /No lead has picked up/);
    assert.equal(app.startButton().getAttribute('aria-disabled'), null);
  });

  test('the wait and the warning are in Portuguese for a Portuguese browser', () => {
    // Arrange
    const app = loadPage('pt-PT');
    app.send([card('abc123')]);
    app.startButton().click();
    const asked = app.text();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);
    const waitingText = app.text();

    // Act
    app.fire();

    // Assert
    assert.match(asked, /dois interruptores ligados em Biblioteca › Aplicações/);
    assert.match(waitingText, /À espera que o líder pegue no cartão…/);
    assert.match(app.text(), /Ainda nenhum líder pegou no cartão/);
  });

  test('the language the console sends wins over navigator.language', () => {
    // Arrange
    const app = loadPage('en-GB');

    // Act
    app.send([card('abc123')], [], { language: 'pt', theme: 'light' });

    // Assert
    assert.match(app.text(), /Por fazer/);
    assert.equal(app.window.document.documentElement.lang, 'pt-PT');
    assert.equal(app.window.document.getElementById('heading').textContent, 'Kanban');
  });

  test('English from the console wins over a Portuguese browser', () => {
    // Arrange
    const app = loadPage('pt-PT');

    // Act
    app.send([card('abc123')], [], { language: 'en' });

    // Assert
    assert.doesNotMatch(app.text(), /Por fazer/);
    assert.equal(app.window.document.documentElement.lang, 'en');
  });

  test('switching the language re-renders the page', () => {
    // Arrange
    const app = loadPage('en-GB');
    app.send([card('abc123')], [], { language: 'en' });
    const english = app.startButton().textContent;

    // Act
    app.send([card('abc123')], [], { language: 'pt' });

    // Assert
    assert.notEqual(app.startButton().textContent, english);
    assert.equal(app.window.document.documentElement.lang, 'pt-PT');
    app.send([card('abc123')], [], { language: 'en' });
    assert.equal(app.startButton().textContent, english);
    assert.equal(app.window.document.documentElement.lang, 'en');
  });

  test('navigator.language is used while the message carries no language or an unknown one', () => {
    // Arrange
    const app = loadPage('pt-PT');

    // Act
    app.send([card('abc123')]);
    app.send([card('abc123')], [], { language: 'fr' });

    // Assert
    assert.match(app.text(), /Por fazer/);
    assert.equal(app.window.document.documentElement.lang, 'pt-PT');
  });

  test('the theme the console sends is applied and can change', () => {
    // Arrange
    const app = loadPage();
    const root = app.window.document.documentElement;

    // Act / Assert
    app.send([], [], { theme: 'dark' });
    assert.equal(root.dataset.theme, 'dark');
    app.send([], [], { theme: 'light' });
    assert.equal(root.dataset.theme, 'light');
  });

  test('without a usable theme the page follows prefers-color-scheme', () => {
    // Arrange
    const app = loadPage();
    const root = app.window.document.documentElement;
    app.send([], [], { theme: 'dark' });

    // Act
    app.send([], [], { theme: 'sepia' });

    // Assert
    assert.equal(root.dataset.theme, undefined);
    assert.match(page, /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\)/);
    assert.match(page, /:root\[data-theme="dark"\]/);
  });

  test('a message without a theme leaves the theme alone', () => {
    // Arrange
    const app = loadPage();
    app.send([], [], { theme: 'dark' });

    // Act
    app.send([]);

    // Assert
    assert.equal(app.window.document.documentElement.dataset.theme, 'dark');
  });
});
