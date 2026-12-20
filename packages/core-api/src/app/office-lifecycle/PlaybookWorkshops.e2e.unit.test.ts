import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const workshop = z.object({ id: z.string() });

const PLAYBOOK = `---
name: spike
title: Spike
description: Tries an idea out and says what it learned.
floors: any
send-back: 1
---

## Try
Who: software-engineer

Try the idea in the smallest way that shows whether it works.

## Decide
Who: you

Read what was learned and decide what comes next.
`;

describe('Playbook workshops (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** The workshop's scratch folder, where its agent writes the draft. */
  const folderOf = (id: string) => join(office.dataDir, 'global', 'workshops', id);

  /** Writes the draft the agent would, then has the agent take a turn so the office reads it. */
  async function draftAndSave(id: string, text: string) {
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.working).toBe(
          false,
        ),
      { timeout: 15_000 },
    );
    await writeFile(join(folderOf(id), 'PLAYBOOK.md'), text);
    await office.run('workshops.send', { workshopId: id, text: 'That is it.' });
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.draft).toBe(text),
      { timeout: 15_000 },
    );
    return office.run('workshops.save', { workshopId: id });
  }

  it('writes a new playbook with an agent and saves it to the library', async () => {
    // Arrange
    const started = valueIn(
      await office.run('workshops.start', { kind: 'playbook', text: 'A way to try ideas out' }),
      workshop,
    );

    // Act
    const saved = await draftAndSave(started.id, PLAYBOOK);
    const snapshot = await office.snapshot();

    // Assert
    expect({
      saved,
      playbook: snapshot.playbooks.find((one) => one.id === 'spike')?.title,
      workshops: snapshot.workshops ?? [],
    }).toEqual({
      saved: { ok: true, value: { id: 'spike' } },
      playbook: 'Spike',
      workshops: [],
    });
  });

  it('changes a built-in playbook with an agent, starting from its PLAYBOOK.md and keeping its name', async () => {
    // Arrange
    const before = (await office.snapshot()).playbooks.find((one) => one.id === 'bug-fix');
    const started = valueIn(
      await office.run('workshops.start', {
        kind: 'playbook',
        text: 'Review it twice',
        targetId: 'bug-fix',
      }),
      workshop,
    );
    const base = await readFile(join(folderOf(started.id), 'PLAYBOOK.md'), 'utf8');
    const changed = base.replace('send-back: 2', 'send-back: 3');

    // Act
    const saved = await draftAndSave(started.id, changed);
    const after = (await office.snapshot()).playbooks.find((one) => one.id === 'bug-fix');

    // Assert
    expect({
      before: before?.sendBack,
      saved,
      after: after?.sendBack,
      builtIn: after?.builtIn,
    }).toEqual({
      before: 2,
      saved: { ok: true, value: { id: 'bug-fix' } },
      after: 3,
      builtIn: false,
    });
  });

  describe('error handling', () => {
    it('refuses to change a playbook the library does not have, and opens no workshop', async () => {
      // Arrange
      const body = { kind: 'playbook', text: 'Change it', targetId: 'no-such-playbook' };

      // Act
      const result = await office.run('workshops.start', body);
      const snapshot = await office.snapshot();

      // Assert
      expect({ result, workshops: snapshot.workshops ?? [] }).toEqual({
        result: {
          ok: false,
          failure: expect.objectContaining({ name: 'PlaybookNotFoundFailure' }),
        },
        workshops: [],
      });
    });

    it('keeps the workshop open and the library unchanged when the draft is not a valid playbook', async () => {
      // Arrange
      const started = valueIn(
        await office.run('workshops.start', { kind: 'playbook', text: 'A broken one' }),
        workshop,
      );
      const before = (await office.snapshot()).playbooks.map((one) => one.id);

      // Act
      const saved = await draftAndSave(started.id, '---\nname: broken\n---\nNo steps here.\n');
      const snapshot = await office.snapshot();

      // Assert
      expect({
        saved,
        playbooks: snapshot.playbooks.map((one) => one.id),
        open: snapshot.workshops?.map((one) => one.id),
      }).toEqual({
        saved: {
          ok: false,
          failure: expect.objectContaining({ name: 'InvalidPlaybookFailure' }),
        },
        playbooks: before,
        open: [started.id],
      });
    });

    it('refuses a new playbook named like one the library already has', async () => {
      // Arrange
      const started = valueIn(
        await office.run('workshops.start', { kind: 'playbook', text: 'Another bug fix' }),
        workshop,
      );
      const before = (await office.snapshot()).playbooks.find((one) => one.id === 'bug-fix');

      // Act
      const saved = await draftAndSave(
        started.id,
        PLAYBOOK.replace('name: spike', 'name: bug-fix'),
      );
      const after = (await office.snapshot()).playbooks.find((one) => one.id === 'bug-fix');

      // Assert
      expect({ saved, unchanged: after?.title === before?.title, builtIn: after?.builtIn }).toEqual(
        {
          saved: {
            ok: false,
            failure: expect.objectContaining({
              name: 'InvalidPlaybookFailure',
              message: 'The library already has a playbook called bug-fix.',
            }),
          },
          unchanged: true,
          builtIn: true,
        },
      );
    });

    it('refuses a change that renames the playbook, and keeps the original', async () => {
      // Arrange
      const started = valueIn(
        await office.run('workshops.start', {
          kind: 'playbook',
          text: 'Rename it',
          targetId: 'bug-fix',
        }),
        workshop,
      );
      const base = await readFile(join(folderOf(started.id), 'PLAYBOOK.md'), 'utf8');

      // Act
      const saved = await draftAndSave(started.id, base.replace('name: bug-fix', 'name: bug-hunt'));
      const ids = (await office.snapshot()).playbooks.map((one) => one.id);

      // Assert
      expect({ saved, kept: ids.includes('bug-fix'), renamed: ids.includes('bug-hunt') }).toEqual({
        saved: {
          ok: false,
          failure: expect.objectContaining({
            name: 'InvalidPlaybookFailure',
            message: "Keep the playbook's name bug-fix; add a new one for another name.",
          }),
        },
        kept: true,
        renamed: false,
      });
    });
  });
});
