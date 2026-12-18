import { anAgentType, aStaffMember } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';

describe('the floor director, end to end', () => {
  it('is hired, then hears at its desk that a lead whose task failed looks blocked, and helps it', async () => {
    // Arrange
    const office = testOffice({
      staff: [aStaffMember()],
      agentTypes: [anAgentType(), anAgentType({ id: 'unit-director', title: 'Unit Director' })],
    });
    const [director] = await office.lead.hire('floor-1', 'unit-director');
    const [started] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Fix the bug',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    await vi.waitFor(() => expect(office.runtime.sessions).toHaveLength(1));
    office.runtime.lastSession.failTurn('The agent went away.');
    await vi.waitFor(() => expect(office.journal.get(started!.task.id)?.status).toBe('failed'));

    // Act
    await office.director.watch();
    await vi.waitFor(() => expect(office.runtime.sessions).toHaveLength(2));
    const desk = office.journal.all().find((task) => task.staffId === director?.id)!;
    const [, restartFailure] = await office.director.restart(desk.id, started!.task.id);
    await office.director.watch();
    await flush();

    // Assert
    expect({
      told: office.runtime.sessions[1]?.prompts.join('\n'),
      restartFailure,
      sessions: office.runtime.sessions.length,
      log: office.lead.list().map((entry) => entry.kind),
    }).toEqual({
      told: expect.stringContaining(
        `[Office] Rita's task "Fix the bug" (${started!.task.id}) looks blocked: the task failed (The agent went away.).`,
      ),
      restartFailure: undefined,
      sessions: 3,
      log: ['restarted', 'helped', 'seated'],
    });
  });
});
