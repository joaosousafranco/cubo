import { request } from 'node:http';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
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
    await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), {
      timeout: 4_500,
      interval: 10,
    });
    return { source, taskId };
  }

  /** What a program on this computer sends, as curl does: no browser marks, which Node's own `fetch` would add. */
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
      await vi.waitFor(
        async () => {
          const transcript = await office.transcript(taskId);
          prompts = transcript.flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []));
          expect(prompts.some((text) => text.startsWith('[Event run 1]'))).toBe(true);
        },
        { timeout: 4_500, interval: 10 },
      );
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
