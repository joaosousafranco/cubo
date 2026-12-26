import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertFakeOfficeHome,
  FAKE_HARNESS_ID,
  fakeHarnessRecord,
  fakeOfficeHomeProblem,
  seedFakeOfficeHome,
} from './fake-office-home.mjs';

const SCRIPT = fileURLToPath(new URL('./fake-office-home.mjs', import.meta.url));

describe('fake-office-home', () => {
  let home;
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'cubo-fake-home-'));
  });
  afterEach(() => rm(home, { recursive: true, force: true }));

  it('flags a fresh folder, whose office harness would be the real default', async () => {
    // Act
    const problem = await fakeOfficeHomeProblem(home);

    // Assert
    assert.match(problem, /names no office harness/);
  });

  it('accepts a folder once it is seeded', async () => {
    // Act
    const id = await seedFakeOfficeHome(home);

    // Assert
    assert.equal(id, FAKE_HARNESS_ID);
    assert.equal(await fakeOfficeHomeProblem(home), undefined);
  });

  it('keeps other settings and harnesses, and replaces an earlier fake one', async () => {
    // Arrange
    await mkdir(join(home, 'global'));
    await writeFile(join(home, 'global/settings.json'), '{"maxWorking":2}');
    await writeFile(
      join(home, 'global/harnesses.json'),
      JSON.stringify([{ id: 'codex' }, { id: FAKE_HARNESS_ID }]),
    );

    // Act
    await seedFakeOfficeHome(home);
    await seedFakeOfficeHome(home);

    // Assert
    const settings = JSON.parse(await readFile(join(home, 'global/settings.json'), 'utf8'));
    const harnesses = JSON.parse(await readFile(join(home, 'global/harnesses.json'), 'utf8'));
    assert.deepEqual(settings, { maxWorking: 2, officeHarnessId: FAKE_HARNESS_ID });
    assert.deepEqual(
      harnesses.map((each) => each.id),
      ['codex', FAKE_HARNESS_ID],
    );
  });

  it('flags an office harness that is a real agent', async () => {
    // Arrange
    await mkdir(join(home, 'global'));
    await writeFile(join(home, 'global/settings.json'), '{"officeHarnessId":"claude-code"}');
    await writeFile(
      join(home, 'global/harnesses.json'),
      JSON.stringify([
        { id: 'claude-code', name: 'Claude Code', launch: { kind: 'bundled', entry: 'x' } },
      ]),
    );

    // Act / Assert
    await assert.rejects(assertFakeOfficeHome(home), /is not the fake ACP agent/);
  });

  it('flags an office harness that is not stored', async () => {
    // Arrange
    await mkdir(join(home, 'global'));
    await writeFile(join(home, 'global/settings.json'), '{"officeHarnessId":"gone"}');

    // Act / Assert
    await assert.rejects(assertFakeOfficeHome(home), /not one of its harnesses/);
  });

  it('flags a harness that runs another command', async () => {
    // Arrange
    await seedFakeOfficeHome(home, fakeHarnessRecord({ command: 'claude', args: ['--acp'] }));

    // Act / Assert
    await assert.rejects(assertFakeOfficeHome(home), /is not the fake ACP agent/);
  });

  it('seeds and checks from the command line, and fails on an unseeded folder', () => {
    // Act
    execFileSync(process.execPath, [SCRIPT, 'seed', home]);
    execFileSync(process.execPath, [SCRIPT, 'check', home]);

    // Assert
    assert.throws(() =>
      execFileSync(process.execPath, [SCRIPT, 'check', join(home, 'elsewhere')], {
        stdio: 'pipe',
      }),
    );
  });
});
