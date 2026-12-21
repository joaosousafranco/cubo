import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { z } from 'zod';

import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { CONTINUE_MESSAGE } from '../../domain/services/compacting-runtime/CompactingSession';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

describe('Automatic compaction (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A task for Ada on a fake agent that advertises /compact, with limits at 300k between turns and 500k mid-turn. */
  async function runTask(prompt: string): Promise<readonly TranscriptEntry[]> {
    await office.start();
    const harness = valueIn(
      await office.run('harnesses.create', fakeHarness('Fake', { FAKE_ACP_COMMANDS: '1' })),
      created,
    );
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Grower',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('settings.update', {
      officeHarnessId: harness.id,
      compaction: {
        betweenTurns: { enabled: true, tokens: 300_000 },
        midTurn: { enabled: true, tokens: 500_000 },
      },
    });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt,
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    const idleAfter = (turns: number) =>
      vi.waitFor(
        () =>
          expect(office.tasks().find((each) => each.id === task.id)).toEqual(
            expect.objectContaining({ status: 'idle', turns }),
          ),
        { timeout: 15_000 },
      );
    await idleAfter(1);
    // The user's next message: a session over the between-turns limit compacts before it.
    await office.run('tasks.send', { taskId: task.id, text: 'carry on', attachments: [] });
    await idleAfter(2);
    await office.flushEvents();
    return office.transcript(task.id);
  }

  const officePrompts = (entries: readonly TranscriptEntry[]) =>
    entries.filter(
      (entry) =>
        entry.kind === 'user' && (entry.text === '/compact' || entry.text === CONTINUE_MESSAGE),
    );

  it('stops a turn that grows past the mid-turn limit, compacts, and lets the agent continue', async () => {
    // Act
    const transcript = await runTask('fake: grow-context');

    // Assert
    const compactions = transcript.filter((entry) => entry.kind === 'compaction');
    expect({ compactions, echoed: officePrompts(transcript) }).toEqual({
      compactions: [
        expect.objectContaining({ reason: 'mid-turn', before: expect.any(Number), after: 50_000 }),
      ],
      echoed: [],
    });
    expect(compactions[0]).toEqual(expect.objectContaining({ before: 500_000 }));
  }, 20_000);

  it('compacts before the next prompt when a turn ended over the between-turns limit', async () => {
    // Act
    const transcript = await runTask('fake: grow-context 3');

    // Assert
    expect({
      compactions: transcript.filter((entry) => entry.kind === 'compaction'),
      echoed: officePrompts(transcript),
    }).toEqual({
      compactions: [
        expect.objectContaining({ reason: 'between-turns', before: 300_000, after: 50_000 }),
      ],
      echoed: [],
    });
  }, 20_000);
});
