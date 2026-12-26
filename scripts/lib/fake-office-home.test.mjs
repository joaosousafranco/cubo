import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertFakeOfficeHome,
  FAKE_AGENT,
  FAKE_HARNESS_ID,
  fakeHarnessRecord,
  fakeOfficeHomeProblem,
  seedFakeOfficeHome,
  TEST_HOME_MARKER,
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

  it('flags a harness whose command is not node, even with the fake agent file as an argument', async () => {
    // Arrange
    await seedFakeOfficeHome(home, fakeHarnessRecord({ command: 'rm', args: [FAKE_AGENT] }));

    // Act / Assert
    await assert.rejects(assertFakeOfficeHome(home), /is not the fake ACP agent/);
  });

  it('accepts a harness that runs node by its name', async () => {
    // Arrange
    await seedFakeOfficeHome(home, fakeHarnessRecord({ command: 'node' }));

    // Act / Assert
    assert.equal(await fakeOfficeHomeProblem(home), undefined);
  });

  describe('which folders it writes into', () => {
    let outside;
    let savedHome;
    beforeEach(async () => {
      savedHome = process.env.CUBO_HOME;
      delete process.env.CUBO_HOME;
      outside = await mkdtemp(join(dirname(SCRIPT), 'outside-temp-'));
    });
    afterEach(async () => {
      if (savedHome === undefined) delete process.env.CUBO_HOME;
      else process.env.CUBO_HOME = savedHome;
      await rm(outside, { recursive: true, force: true });
    });

    it('refuses the real default home and anything inside it', async () => {
      // Act / Assert
      await assert.rejects(seedFakeOfficeHome(join(homedir(), '.cubo')), /real office home/);
      await assert.rejects(
        seedFakeOfficeHome(join(homedir(), '.cubo', 'not-a-real-test')),
        /real office home/,
      );
    });

    it('refuses the real home even when it carries the marker', async () => {
      // Arrange
      process.env.CUBO_HOME = join(homedir(), '.cubo');

      // Act / Assert
      await assert.rejects(seedFakeOfficeHome(join(homedir(), '.cubo')), /real office home/);
    });

    it('refuses a folder outside the temp folder that has no marker', async () => {
      // Act / Assert
      await assert.rejects(seedFakeOfficeHome(outside), /neither inside/);
      await assert.rejects(readFile(join(outside, 'global/settings.json')), { code: 'ENOENT' });
    });

    it('writes into a folder outside the temp folder that has the marker', async () => {
      // Arrange
      await writeFile(join(outside, TEST_HOME_MARKER), '');

      // Act
      await seedFakeOfficeHome(outside);

      // Assert
      assert.equal(await fakeOfficeHomeProblem(outside), undefined);
    });

    it('writes into a folder that does not exist yet inside the temp folder', async () => {
      // Act
      await seedFakeOfficeHome(join(home, 'new', 'office'));

      // Assert
      assert.equal(await fakeOfficeHomeProblem(join(home, 'new', 'office')), undefined);
    });

    it('refuses when CUBO_HOME points somewhere else', async () => {
      // Arrange
      process.env.CUBO_HOME = outside;

      // Act / Assert
      await assert.rejects(seedFakeOfficeHome(home), /CUBO_HOME is/);
    });

    it('writes when CUBO_HOME is the folder itself, or empty', async () => {
      // Act
      process.env.CUBO_HOME = home;
      await seedFakeOfficeHome(home);
      process.env.CUBO_HOME = '';
      await seedFakeOfficeHome(home);

      // Assert
      assert.equal(await fakeOfficeHomeProblem(home), undefined);
    });

    it('refuses from the command line too', () => {
      // Act / Assert
      assert.throws(
        () => execFileSync(process.execPath, [SCRIPT, 'seed', outside], { stdio: 'pipe' }),
        /neither inside/,
      );
    });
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
