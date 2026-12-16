import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import type { CommandResult } from '#shared/contract/Commands';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { CONTINUE_MESSAGE } from '../../domain/services/compaction/CompactingRuntime';
import { createOffice, type Office } from './Office';

const FIXTURE = join(import.meta.dirname, '../../test/fixtures/fake-acp-agent.ts');
const TSX = import.meta.resolve('tsx');

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

function valueIn<T>(result: CommandResult, schema: z.ZodType<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return schema.parse(result.value);
}

describe('Automatic compaction (end to end with a real ACP agent process)', () => {
  let dataDir: string;
  let office: Office;

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'cubo-compaction-'));
    office = createOffice({ dataDir });
  });

  afterEach(async () => {
    await office.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  /** A task for Ada on a fake agent that advertises /compact, with limits at 300k between turns and 500k mid-turn. */
  async function runTask(prompt: string): Promise<readonly TranscriptEntry[]> {
    await office.start();
    const project = join(dataDir, 'project');
    await mkdir(project);
    const { router } = office;
    const harness = valueIn(
      await router.execute('harnesses.create', {
        name: 'Fake',
        command: process.execPath,
        args: ['--import', TSX, FIXTURE],
        env: { FAKE_ACP_COMMANDS: '1' },
      }),
      created,
    );
    const agentType = valueIn(
      await router.execute('agentTypes.create', { title: 'Grower', harnessId: harness.id, defaultRunMode: 'yolo' }),
      created,
    );
    await router.execute('settings.update', {
      officeHarnessId: harness.id,
      compaction: {
        betweenTurns: { enabled: true, tokens: 300_000 },
        midTurn: { enabled: true, tokens: 500_000 },
      },
    });
    const floor = valueIn(await router.execute('floors.open', { path: project }), created);
    const withDepartment = valueIn(
      await router.execute('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await router.execute('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );
    const { task } = valueIn(
      await router.execute('tasks.create', {
        floorId: floor.id,
        prompt,
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () =>
        expect(office.tasks.list().find((each) => each.id === task.id)).toEqual(
          expect.objectContaining({ status: 'idle', turns: 2 }),
        ),
      { timeout: 15_000 },
    );
    await office.hub.flush();
    const [transcript] = await office.tasks.transcript(task.id);
    return transcript ?? [];
  }

  const officePrompts = (entries: readonly TranscriptEntry[]) =>
    entries.filter((entry) => entry.kind === 'user' && (entry.text === '/compact' || entry.text === CONTINUE_MESSAGE));

  it('stops a turn that grows past the mid-turn limit, compacts, and lets the agent continue', async () => {
    // Act
    const transcript = await runTask('grow-context');

    // Assert
    const compactions = transcript.filter((entry) => entry.kind === 'compaction');
    expect({ compactions, echoed: officePrompts(transcript) }).toEqual({
      compactions: [expect.objectContaining({ reason: 'mid-turn', before: expect.any(Number), after: 50_000 })],
      echoed: [],
    });
    expect(compactions[0]).toEqual(expect.objectContaining({ before: 500_000 }));
  }, 20_000);

  it('compacts before the next prompt when a turn ended over the between-turns limit', async () => {
    // Act
    const transcript = await runTask('grow-context 3');

    // Assert
    expect({
      compactions: transcript.filter((entry) => entry.kind === 'compaction'),
      echoed: officePrompts(transcript),
    }).toEqual({
      compactions: [expect.objectContaining({ reason: 'between-turns', before: 300_000, after: 50_000 })],
      echoed: [],
    });
  }, 20_000);
});
