import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

/** A brief with office-like words the old fake agent tripped on: "a failing test", "slow". */
const BRIEF =
  'Cover the cart total\n\nWrite a failing test for the slow cart total, then say what you found.';

describe('Delegation (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** The text of every entry of a kind on a task's transcript, in order. */
  async function texts(taskId: string, kind: 'agent' | 'user'): Promise<string[]> {
    const transcript = await office.transcript(taskId);
    return (transcript ?? []).flatMap((entry) =>
      entry.kind === kind && 'text' in entry ? [entry.text] : [],
    );
  }

  /** Waits until a task's agent said `marker`, and gives that reply. */
  async function agentReply(taskId: string, marker: string): Promise<string> {
    let reply: string | undefined;
    await vi.waitFor(
      async () => {
        const replies = await texts(taskId, 'agent');
        reply = replies.find((text) => text.includes(marker));
        expect(
          reply,
          `no reply saying "${marker}"; last: ${replies.at(-1)?.slice(0, 300)}`,
        ).toBeDefined();
      },
      { timeout: 15_000, interval: 100 },
    );
    return reply ?? '';
  }

  describe('happy path', () => {
    it('a lead delegates, the colleague finishes, the report reaches the lead, and the lead’s turn ends without a failure', async () => {
      // Arrange: built-in types on the fake harness, so both prompts carry the office's real skills lists.
      await office.start({ listen: true });
      const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
      await office.run('settings.update', { officeHarnessId: harness.id });
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const { departments } = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const hire = async (agentTypeId: string, name: string) =>
        valueIn(
          await office.run('staff.hire', {
            floorId: floor.id,
            departmentId: departments[0].id,
            agentTypeId,
            name,
          }),
          created,
        ).id;
      const leadId = await hire('product-owner', 'Grace');
      const colleagueId = await hire('automation-qa', 'Ada');
      const delegate = JSON.stringify({ agentType: 'automation-qa', brief: BRIEF, to: 'Ada' });

      // Act 1: the lead delegates.
      const { task: lead } = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: `fake: call colleagues_delegate ${delegate}`,
          target: { kind: 'person', staffId: leadId },
          finishOnItsOwn: false,
        }),
        started,
      );
      const delegated = await agentReply(lead.id, 'Delegated');
      const subTask = (await office.snapshot())?.tasks.find(
        (task) => task.parentTaskId === lead.id,
      );

      // Act 2: the colleague finishes; act 3: the report reaches the lead; act 4: the lead's turn carries on.
      const finished = await agentReply(subTask?.id ?? '', 'turn 1 ');
      const continued = await agentReply(lead.id, 'turn 2 ');
      await vi.waitFor(
        async () => {
          const task = (await office.snapshot())?.tasks.find((each) => each.id === lead.id);
          expect(task?.status).toBe('idle');
        },
        { timeout: 15_000, interval: 100 },
      );
      const after = await office.snapshot();
      const leadPrompts = await texts(lead.id, 'user');
      const report = leadPrompts.find((text) => text.includes('finished the sub-task'));

      // Assert
      expect(delegated).toMatch(/^Delegated/);
      expect(subTask?.staffId).toBe(colleagueId);
      expect(finished).toContain('Write a failing test for the slow cart total');
      expect(report).toContain('Cover the cart total');
      expect(report).toContain('Write a failing test');
      expect(continued).toContain('finished the sub-task');
      expect({
        lead: after?.tasks.find((task) => task.id === lead.id)?.status,
        leadFailure: after?.tasks.find((task) => task.id === lead.id)?.failure,
        subTask: after?.tasks.find((task) => task.id === subTask?.id)?.status,
      }).toEqual({ lead: 'idle', leadFailure: undefined, subTask: 'closed' });
    });
  });
});
