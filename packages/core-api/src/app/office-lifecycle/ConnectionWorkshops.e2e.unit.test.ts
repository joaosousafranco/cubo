import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { ConnectorClients } from '../../domain/ports/ConnectorClients';
import { Workshops } from '../../domain/services/workshops/Workshops';

const created = z.object({ id: z.string() });

const CONNECTION = `---
name: Issues
kind: openapi
address: https://issues.example.com/openapi.json
sign-in: bearer
writes: ask
---
Reads and files the team's issues.
`;

/** Where the office keeps connections' sign-ins, apart from the connections. */
const SECRET_STORE = join('global', 'connector-secrets.json');

/** A token made up for this test; never a real credential. */
const TOKEN = 'tok-e2e-not-a-real-secret';

describe('Connection workshops (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;
  let signedInWith: (string | undefined)[];

  beforeEach(async () => {
    office = await OfficeTesting.create();
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    signedInWith = [];
    vi.spyOn(office.get(ConnectorClients), 'operations').mockImplementation(
      async (_connector, secret) => {
        signedInWith.push(secret);
        return Ok([{ name: 'list_issues', description: 'Lists issues', write: false }]);
      },
    );
  });

  afterEach(async () => {
    await office.dispose();
  });

  const folderOf = (id: string) => join(office.dataDir, 'global', 'workshops', id);

  /** Writes the draft the agent would, then has the agent take a turn so the office reads it. */
  async function draft(id: string, text: string) {
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.working).toBe(
          false,
        ),
      { timeout: 15_000 },
    );
    await writeFile(join(folderOf(id), 'CONNECTION.md'), text);
    await office.run('workshops.send', { workshopId: id, text: 'That is it.' });
    await vi.waitFor(
      async () =>
        expect((await office.snapshot()).workshops?.find((one) => one.id === id)?.draft).toBe(text),
      { timeout: 15_000 },
    );
  }

  it('writes a connection with an agent, signs it in with the token typed at save, and keeps the token only in the secret store', async () => {
    // Arrange
    const started = valueIn(
      await office.run('workshops.start', { kind: 'connection', text: 'Our issue tracker' }),
      created,
    );
    await draft(started.id, CONNECTION);
    const asked = (await office.snapshot()).workshops?.[0]?.secretFields;

    // Act
    const saved = await office.run('workshops.save', {
      workshopId: started.id,
      secrets: { 'sign-in': TOKEN },
    });
    const snapshot = await office.snapshot();

    // Assert
    expect({
      asked,
      saved: saved.ok,
      connection: snapshot.connectors.map((one) => [one.name, one.signedIn, one.operations.length]),
      signedInWith,
      inSnapshot: JSON.stringify(snapshot).includes(TOKEN),
      files: await office.filesHolding(TOKEN),
    }).toEqual({
      asked: [{ name: 'sign-in', kept: false }],
      saved: true,
      connection: [['Issues', true, 1]],
      signedInWith: [TOKEN],
      inSnapshot: false,
      files: [SECRET_STORE],
    });
  });

  it('changes a connection with an agent and keeps its sign-in when none is typed', async () => {
    // Arrange
    const first = valueIn(
      await office.run('workshops.start', { kind: 'connection', text: 'Our issue tracker' }),
      created,
    );
    await draft(first.id, CONNECTION);
    await office.run('workshops.save', { workshopId: first.id, secrets: { 'sign-in': TOKEN } });
    const connectorId = (await office.snapshot()).connectors[0]?.id;
    const change = valueIn(
      await office.run('workshops.start', {
        kind: 'connection',
        text: 'Call it Tickets',
        targetId: connectorId,
      }),
      created,
    );
    await draft(change.id, CONNECTION.replace('name: Issues', 'name: Tickets'));
    const asked = (await office.snapshot()).workshops?.[0]?.secretFields;

    // Act
    const saved = await office.run('workshops.save', { workshopId: change.id });
    const snapshot = await office.snapshot();

    // Assert
    expect({
      asked,
      saved,
      connection: snapshot.connectors.map((one) => [one.name, one.signedIn]),
      files: await office.filesHolding(TOKEN),
    }).toEqual({
      asked: [{ name: 'sign-in', kept: true }],
      saved: { ok: true, value: { id: connectorId } },
      connection: [['Tickets', true]],
      files: [SECRET_STORE],
    });
  });

  describe('error handling', () => {
    it('keeps the workshop open and the token nowhere when the draft carries a secret in its address', async () => {
      // Arrange
      const started = valueIn(
        await office.run('workshops.start', { kind: 'connection', text: 'Our issue tracker' }),
        created,
      );
      await draft(started.id, CONNECTION.replace('openapi.json', `openapi.json?api_key=leaked`));

      // Act
      const saved = await office.run('workshops.save', {
        workshopId: started.id,
        secrets: { 'sign-in': TOKEN },
      });
      const snapshot = await office.snapshot();
      const transcript = JSON.stringify((await office.get(Workshops).transcript(started.id))[0]);

      // Assert
      expect({
        saved,
        open: snapshot.workshops?.map((one) => one.id),
        connections: snapshot.connectors,
        files: await office.filesHolding(TOKEN),
        transcript: [TOKEN, 'That is it.'].map((text) => transcript.includes(text)),
        inSnapshot: JSON.stringify(snapshot).includes(TOKEN),
      }).toEqual({
        saved: {
          ok: false,
          failure: expect.objectContaining({
            name: 'InvalidConnectorFailure',
            message: 'Write the address without the secret; type it when you save.',
          }),
        },
        open: [started.id],
        connections: [],
        files: [],
        transcript: [false, true],
        inSnapshot: false,
      });
    });
  });
});
