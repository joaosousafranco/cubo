import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { Workshops } from '../../domain/services/workshops/Workshops';

const created = z.object({ id: z.string() });

const HARNESS = `---
name: Gateway agent
description: The agent, through our gateway
command: gateway-agent
---
## Args
--acp

## Environment
API_KEY
`;

/** A value made up for this test; never a real credential. */
const KEY = 'key-e2e-not-a-real-secret';

/** Where the office keeps its harnesses, each with the environment its agent starts with. */
const HARNESSES = join('global', 'harnesses.json');

describe('Harness workshops (end to end with a real ACP agent process)', () => {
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

  const folderOf = (id: string) => join(office.dataDir, 'global', 'workshops', id);

  async function draft(id: string, text: string) {
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.working).toBe(
          false,
        ),
      { timeout: 4_500 },
    );
    await writeFile(join(folderOf(id), 'HARNESS.md'), text);
    await office.run('workshops.send', { workshopId: id, text: 'That is it.' });
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.draft).toBe(text),
      { timeout: 4_500 },
    );
  }

  it('writes a harness with an agent, with the value typed at save kept only with the harness', async () => {
    // Arrange
    const started = valueIn(
      await office.run('workshops.start', { kind: 'harness', text: 'Our gateway agent' }),
      created,
    );
    await draft(started.id, HARNESS);
    const open = await office.snapshot();

    // Act
    const saved = await office.run('workshops.save', {
      workshopId: started.id,
      secrets: { API_KEY: KEY },
    });
    const snapshot = await office.snapshot();
    const added = snapshot.harnesses.find((one) => one.name === 'Gateway agent');

    // Assert
    expect({
      asked: open.workshops?.[0]?.secretFields,
      inWorkshop: JSON.stringify(open.workshops).includes(KEY),
      saved: saved.ok,
      launch: added?.launch,
      envNames: added?.envNames,
      snapshotHoldsValue: JSON.stringify(snapshot.harnesses).includes(KEY),
      workshops: snapshot.workshops ?? [],
      files: await office.filesHolding(KEY),
    }).toEqual({
      asked: [{ name: 'API_KEY', kept: false }],
      inWorkshop: false,
      saved: true,
      launch: { kind: 'command', command: 'gateway-agent', args: ['--acp'] },
      envNames: ['API_KEY'],
      snapshotHoldsValue: false,
      workshops: [],
      files: [HARNESSES],
    });
  });

  it('changes a harness with an agent and keeps the value of a variable not typed again', async () => {
    // Arrange
    const first = valueIn(
      await office.run('workshops.start', { kind: 'harness', text: 'Our gateway agent' }),
      created,
    );
    await draft(first.id, HARNESS);
    const added = valueIn(
      await office.run('workshops.save', { workshopId: first.id, secrets: { API_KEY: KEY } }),
      created,
    );
    const change = valueIn(
      await office.run('workshops.start', {
        kind: 'harness',
        text: 'Rename it',
        targetId: added.id,
      }),
      created,
    );
    const base = (await office.snapshot()).workshops?.[0]?.base;
    await draft(change.id, HARNESS.replace('name: Gateway agent', 'name: Our gateway'));
    const asked = (await office.snapshot()).workshops?.[0]?.secretFields;

    // Act
    const saved = await office.run('workshops.save', { workshopId: change.id });
    const harness = (await office.snapshot()).harnesses.find((one) => one.id === added.id);

    // Assert
    expect({
      baseHoldsValue: base?.includes(KEY),
      asked,
      saved,
      harness: [harness?.name, harness?.envNames],
      valueKept: await office.filesHolding(KEY),
    }).toEqual({
      baseHoldsValue: false,
      asked: [{ name: 'API_KEY', kept: true }],
      saved: { ok: true, value: { id: added.id } },
      harness: ['Our gateway', ['API_KEY']],
      valueKept: [HARNESSES],
    });
  });

  describe('error handling', () => {
    it('refuses to change a built-in harness with an agent, starting no workshop', async () => {
      // Arrange
      const builtIn = (await office.snapshot()).harnesses.find((one) => one.builtIn);

      // Act
      const started = await office.run('workshops.start', {
        kind: 'harness',
        text: 'Give it my gateway key',
        targetId: builtIn?.id,
      });
      const snapshot = await office.snapshot();

      // Assert
      expect({
        started,
        workshops: snapshot.workshops ?? [],
        folders: await office.filesHolding('Give it my gateway key'),
      }).toEqual({
        started: {
          ok: false,
          failure: expect.objectContaining({
            name: 'BuiltInHarnessFailure',
            harnessId: builtIn?.id,
          }),
        },
        workshops: [],
        folders: [],
      });
    });

    it('refuses a draft that writes a value in its environment, keeping the workshop open and the value nowhere', async () => {
      // Arrange
      const started = valueIn(
        await office.run('workshops.start', { kind: 'harness', text: 'Our gateway agent' }),
        created,
      );
      await draft(started.id, HARNESS.replace('API_KEY\n', `API_KEY=${KEY}-in-draft\n`));
      const before = (await office.snapshot()).harnesses.length;

      // Act
      const saved = await office.run('workshops.save', {
        workshopId: started.id,
        secrets: { API_KEY: KEY },
      });
      const snapshot = await office.snapshot();
      const transcript = JSON.stringify((await office.get(Workshops).transcript(started.id))[0]);

      // Assert
      expect({
        saved,
        open: snapshot.workshops?.map((one) => one.id),
        harnesses: snapshot.harnesses.length,
        typedValueIn: [
          JSON.stringify(snapshot).includes(`"${KEY}"`),
          transcript.includes(KEY),
          (await office.filesHolding(`"${KEY}"`)).length > 0,
        ],
      }).toEqual({
        saved: {
          ok: false,
          failure: expect.objectContaining({
            name: 'InvalidHarnessFailure',
            reason: "Write only the variable's name; you type its value when you save.",
          }),
        },
        open: [started.id],
        harnesses: before,
        typedValueIn: [false, false, false],
      });
    });
  });
});
