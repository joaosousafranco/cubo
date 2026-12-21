// Tests for APP.md and page.html wiring: node --test .cubo/apps/kanban/app.test.mjs
// The page script runs in jsdom (a dependency of the console package, installed at the repo root) with a fake parent
// that records what the page posts, and timers the test fires itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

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
  const parent = { postMessage: (message) => posts.push(JSON.parse(JSON.stringify(message))) };
  const dom = new JSDOM(page, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      Object.defineProperty(window, 'parent', { value: parent, configurable: true });
      Object.defineProperty(window.navigator, 'language', { value: lang, configurable: true });
      window.setInterval = () => 0;
      window.setTimeout = (callback, ms) => {
        timeouts.push({ callback, ms });
        return timeouts.length;
      };
    },
  });
  const { window } = dom;
  const send = (tasks, running = []) =>
    window.dispatchEvent(
      new window.MessageEvent('message', {
        data: { type: 'cubo:state', state: JSON.stringify({ version: 1, tasks }), running },
        source: parent,
      }),
    );
  return {
    window,
    posts,
    send,
    startButton: () => window.document.querySelector('button[data-role="start"]'),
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

describe('page.html in a browser', () => {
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

  test('when the card is still in Todo after the lead had time, it says no lead started', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);

    // Act
    app.fire();
    app.send([card('abc123')]);

    // Assert
    assert.match(app.text(), /No lead started: the card is still in Todo\. Check both switches in Library › Apps\./);
  });

  test('when the lead moved the card, there is no follow-up', () => {
    // Arrange
    const app = loadPage();
    app.send([card('abc123')]);
    app.startButton().click();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);

    // Act
    app.fire();
    app.send([card('abc123', 'in-progress', { lead: 'Grace', startedAt: '2026-12-02T00:00:00.000Z' })]);

    // Assert
    assert.doesNotMatch(app.text(), /No lead started/);
  });

  test('the follow-up and the notice are in Portuguese for a Portuguese browser', () => {
    // Arrange
    const app = loadPage('pt-PT');
    app.send([card('abc123')]);
    app.startButton().click();
    const asked = app.text();
    app.send([card('abc123')], ['start']);
    app.send([card('abc123')], []);

    // Act
    app.fire();
    app.send([card('abc123')]);

    // Assert
    assert.match(asked, /dois interruptores ligados em Biblioteca › Aplicações/);
    assert.match(app.text(), /Nenhum líder iniciou/);
  });
});
