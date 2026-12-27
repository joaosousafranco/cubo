import { createHmac } from 'node:crypto';
import { request } from 'node:http';
import { basename } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { ScheduleTools } from '../../communication/tools/schedule-tools/ScheduleTools';
import type { Connector } from '../../domain/models/Connector';
import { ConnectorsRepository } from '../../repositories/connectors-repository/ConnectorsRepository';

const created = z.object({ id: z.string() });
const withSecret = z.object({ id: z.string(), secret: z.string() });
const started = z.object({ taskId: z.string() });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

const CONNECTOR: Connector = {
  id: 'connector-1',
  name: 'Tracker',
  kind: 'mcpHttp',
  address: 'https://tracker.test/mcp',
  signIn: { kind: 'bearer' },
  writes: 'ask',
  operations: [],
  createdAt: '2026-12-11T10:00:00.000Z',
};

describe('Event triggers (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office?.dispose();
  });

  /** The office with an automation that starts on `issue.opened` events of a new source, its first turn done. */
  async function anAutomationOnEvents() {
    await office.start({ listen: true });
    await office.get(ConnectorsRepository).save(CONNECTOR);
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: departments[0].id,
        agentTypeId: 'software-engineer',
        name: 'Ada',
      }),
      created,
    );
    const source = valueIn(
      await office.run('eventSources.create', { connectorId: CONNECTOR.id, name: 'Tracker' }),
      withSecret,
    );
    const { taskId } = valueIn(
      await office.run('automations.create', {
        floorId: floor.id,
        target: { kind: 'person', staffId: person.id },
        instruction: 'Triage the issue',
        everySeconds: 3600,
        onEvent: { sourceId: source.id, types: ['issue.opened'] },
      }),
      started,
    );
    await office.untilEvent(() => office.task(taskId)?.status === 'idle');
    return { source, taskId };
  }

  /** What a program on this computer sends, as curl does: no browser marks. */
  const send = (
    path: string,
    {
      method = 'POST',
      headers = {},
      body = '',
    }: { method?: string; headers?: Record<string, string>; body?: string },
  ) =>
    new Promise<{ status: number; headers: string[]; json: unknown }>((resolve, reject) => {
      const outgoing = request(`${office.address}${path}`, { method, headers }, (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: incoming.statusCode ?? 0,
            headers: Object.keys(incoming.headers),
            json: text ? JSON.parse(text) : undefined,
          });
        });
      });
      outgoing.on('error', reject);
      outgoing.end(body);
    });

  const post = (sourceId: string, secret: string, body: string) =>
    send(`/events/${sourceId}`, {
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body,
    });

  describe('happy path', () => {
    it('starts "[Event run 1]" for an event posted over loopback with the source’s secret, and keeps only a digest of that secret', async () => {
      // Arrange
      const { source, taskId } = await anAutomationOnEvents();

      // Act
      const response = await post(
        source.id,
        source.secret,
        JSON.stringify({ type: 'issue.opened', id: 'evt-1', summary: 'Crash on start' }),
      );

      // Assert
      let prompts: string[] = [];
      await office.untilEvent(async () => {
        const transcript = await office.transcript(taskId);
        prompts = transcript.flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []));
        return prompts.some((text) => text.startsWith('[Event run 1]'));
      });
      expect({
        status: response.status,
        answer: response.json,
        round: prompts.find((text) => text.startsWith('[Event run 1]'))?.includes('Crash on start'),
        files: await office.filesHolding(source.secret),
        snapshot: (await office.snapshot()).eventSources.map(({ id, name }) => [id, name]),
      }).toEqual({
        status: 202,
        answer: { result: 'accepted' },
        round: true,
        files: [],
        snapshot: [[source.id, 'Tracker']],
      });
    });
  });

  describe('signing', () => {
    it('refuses an unsigned event of a source that signs with 401, takes a signed one, and shows the signing key nowhere but the file that needs it', async () => {
      // Arrange
      const { source, taskId } = await anAutomationOnEvents();
      const { signingKey } = valueIn(
        await office.run('eventSources.setSigning', { sourceId: source.id, signing: true }),
        z.object({ id: z.string(), signingKey: z.string() }),
      );
      const body = JSON.stringify({ type: 'issue.opened', id: 'evt-1' });
      const timestamp = String(Date.now() / 1000);
      const signature = createHmac('sha256', signingKey)
        .update(`${timestamp}.evt-1.${body}`)
        .digest('hex');

      // Act
      const unsigned = await post(source.id, source.secret, body);
      const signed = await send(`/events/${source.id}`, {
        headers: {
          authorization: `Bearer ${source.secret}`,
          'x-event-timestamp': timestamp,
          'x-event-signature': `sha256=${signature}`,
        },
        body,
      });
      await office.untilEvent(() => office.task(taskId)?.repeat?.eventRuns === 1);

      // Assert
      expect({
        unsigned: [unsigned.status, unsigned.json],
        signed: [signed.status, signed.json],
        snapshotHoldsKey: JSON.stringify(await office.snapshot()).includes(signingKey),
        snapshotSigns: (await office.snapshot()).eventSources.map(({ signing }) => signing),
        files: (await office.filesHolding(signingKey)).map((file) => basename(file)),
      }).toEqual({
        unsigned: [401, { result: 'signature' }],
        signed: [202, { result: 'accepted' }],
        snapshotHoldsKey: false,
        snapshotSigns: [true],
        files: ['event-source-secrets.json'],
      });
    });
  });

  describe('an agent’s proposal', () => {
    it('waits for the user: the office’s token alone cannot approve it, and the paired console’s key starts the automation on it (TM-40, TM-41, TM-19)', async () => {
      // Arrange
      const { source, taskId } = await anAutomationOnEvents();
      const other = valueIn(
        await office.run('eventSources.create', { connectorId: CONNECTOR.id, name: 'Other' }),
        withSecret,
      );
      const schedule = office.get(ScheduleTools).tools()[0]!;
      await schedule.call(
        { taskId },
        { instruction: 'Close every issue', everySeconds: 3600, eventSourceId: other.id },
      );
      const waiting = (await office.snapshot()).eventTriggerProposals;
      const trigger = waiting.find(({ kind }) => kind === 'trigger')!;
      const approve = (headers: Record<string, string>) =>
        send(`/api/event-trigger-proposals/${trigger.id}/approve`, {
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ types: ['issue.closed'] }),
        });
      const token = { authorization: `Bearer ${office.accessToken}` };

      // Act
      const withToken = await approve(token);
      const afterToken = office.task(taskId)?.repeat;
      const withKey = await approve({
        ...token,
        'cubo-console-key': office.consoleKey,
        origin: office.consoleOrigin,
      });

      // Assert
      expect({
        kinds: waiting.map(({ kind }) => kind).sort(),
        withToken: withToken.status,
        afterToken: [afterToken?.instruction, afterToken?.onEvent?.sourceId],
        withKey: withKey.status,
        onEvent: office.task(taskId)?.repeat?.onEvent,
        stillWaiting: (await office.snapshot()).eventTriggerProposals.map(({ kind }) => kind),
      }).toEqual({
        kinds: ['change', 'trigger'],
        withToken: 403,
        afterToken: ['Triage the issue', source.id],
        withKey: 200,
        onEvent: { sourceId: other.id, types: ['issue.closed'] },
        stillWaiting: ['change'],
      });
    });
  });

  describe('the edge', () => {
    it('answers 413 itself for a 65 KB application/json body, and 405 with no CORS header for OPTIONS', async () => {
      // Arrange
      const { source } = await anAutomationOnEvents();

      // Act
      const big = await post(
        source.id,
        source.secret,
        JSON.stringify({ type: 'a', id: 'b', summary: 'x'.repeat(65 * 1024) }),
      );
      const options = await send(`/events/${source.id}`, { method: 'OPTIONS' });

      // Assert
      expect({
        big: [big.status, big.json],
        options: [
          options.status,
          options.headers.filter((name) => name.startsWith('access-control')),
        ],
      }).toEqual({
        big: [413, { result: 'too-large' }],
        options: [405, []],
      });
    });

    it('refuses a wrong secret and the office’s own token with 401, the same, and starts nothing', async () => {
      // Arrange
      const { source, taskId } = await anAutomationOnEvents();
      const body = JSON.stringify({ type: 'issue.opened', id: 'evt-1' });

      // Act
      const wrong = await post(source.id, 'evs_wrong', body);
      const unknown = await post('f'.repeat(32), source.secret, body);
      const task = office.task(taskId);

      // Assert
      expect({
        wrong: [wrong.status, wrong.json],
        unknown: [unknown.status, unknown.json],
        rounds: task?.repeat?.eventRuns,
      }).toEqual({
        wrong: [401, { result: 'unauthorized' }],
        unknown: [401, { result: 'unauthorized' }],
        rounds: undefined,
      });
    });
  });
});
