import type { Connector } from '../src/domain/models/Connector';
import type { Task } from '../src/domain/models/Task';
import type { TaskRepeat } from '../src/domain/models/TaskRepeat';
import type { IdGenerator } from '../src/domain/ports/System';
import { aTask } from './builders';
import { testOffice } from './TestOffice';
import { TEST_NOW } from './TestSystem';

export const SOURCE_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const SECRET = 'evs_secret-of-the-fake-source-0000000000000';

export const aConnector = (overrides: Partial<Connector> = {}): Connector => ({
  id: 'connector-1',
  name: 'Tracker',
  kind: 'mcpHttp',
  address: 'https://tracker.test/mcp',
  signIn: { kind: 'bearer' },
  writes: 'ask',
  operations: [],
  createdAt: TEST_NOW,
  ...overrides,
});

/** An automation that starts on the source's `issue.opened` events, between turns. */
export const anAutomation = (repeat: Partial<TaskRepeat> = {}, task: Partial<Task> = {}): Task =>
  aTask({
    status: 'idle',
    sessionId: 'old',
    ...task,
    repeat: {
      instruction: 'Triage the issue',
      everySeconds: 3600,
      paused: false,
      runs: 0,
      quietRuns: 0,
      onEvent: { sourceId: SOURCE_ID, types: ['issue.opened'] },
      ...repeat,
    },
  });

/** An office with a connection and one event source whose secret is `SECRET`. */
export async function eventOffice(tasks: Task[] = []) {
  const test = testOffice({ tasks });
  await test.tasksService.recover();
  await test.connectorRecords.save(aConnector());
  await test.eventSourceRecords.save({
    id: SOURCE_ID,
    connectorId: 'connector-1',
    name: 'Tracker',
    createdAt: TEST_NOW,
  });
  await test.eventSourceSecrets.save({
    id: SOURCE_ID,
    secretDigest: test.eventSecrets.digest(SECRET),
  });
  return test;
}

/** What a sender posts. */
export const eventBody = (event: Record<string, unknown>): Buffer =>
  Buffer.from(JSON.stringify(event), 'utf8');

/** Ids that look like the office's own (a UUID), so the sources made with them have addresses that can be used. */
export class UuidLikeIds implements IdGenerator {
  private next = 0;

  newId(): string {
    this.next += 1;
    return `00000000-0000-4000-8000-${String(this.next).padStart(12, '0')}`;
  }
}
