// Tests for APP.md and page.html wiring: node --test .cubo/apps/kanban/app.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appMd = readFileSync(join(here, 'APP.md'), 'utf8');
const page = readFileSync(join(here, 'page.html'), 'utf8');

describe('APP.md', () => {
  test('Start runs board.mjs start for the lead and never names CUBO_INPUT on its Run line', () => {
    // Arrange
    const section = appMd.split('\n## Start\n')[1]?.split('\n## ')[0] ?? '';
    // Act
    const lines = section.trim().split('\n');
    // Assert
    assert.deepEqual(lines, ['Run: node .cubo/apps/kanban/board.mjs start', 'Lead: yes']);
  });

  test('State and Clear done are not lead commands', () => {
    // Arrange / Act
    const leads = appMd.match(/^Lead: yes$/gm) ?? [];
    // Assert
    assert.equal(leads.length, 1);
  });
});

describe('page.html', () => {
  test('the Start button posts the start command with the card id as input', () => {
    // Arrange / Act / Assert
    assert.match(page, /post\('start', task\.id\)/);
    assert.match(page, /command, input \}/);
    assert.doesNotMatch(page, /startNotYet/);
  });

  test('both languages say why no lead may start', () => {
    // Arrange / Act
    const asked = page.match(/startAsked: '[^']*'/g) ?? [];
    // Assert
    assert.equal(asked.length, 2);
  });
});
