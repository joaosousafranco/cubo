import { anAgentType, aStaffMember } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';

describe('the floor director, end to end', () => {
  it('is hired with a desk, then hears there that a lead whose task failed looks blocked, and helps it', async () => {
    // Arrange
    const office = testOffice({
      staff: [aStaffMember()],
      agentTypes: [
        anAgentType(),
        anAgentType({ id: 'floor-director', title: 'Floor Director', hidden: true }),
      ],
    });
    const [director] = await office.director.hire('floor-1');
    await vi.waitFor(() => expect(office.runtime.sessions).toHaveLength(1));
    const atDesk = office.runtime.lastSession;
    atDesk.finishTurn();
    const desk = office.journal.all().find((task) => task.desk)!;
    await vi.waitFor(() => expect(office.journal.get(desk.id)?.status).toBe('idle'));
    const [started] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Fix the bug',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    await vi.waitFor(() => expect(office.runtime.sessions).toHaveLength(2));
    office.runtime.lastSession.failTurn('The agent went away.');
    await vi.waitFor(() => expect(office.journal.get(started!.task.id)?.status).toBe('failed'));

    // Act
    await office.director.watch();
    await vi.waitFor(() => expect(atDesk.prompts).toHaveLength(2));
    const [, restartFailure] = await office.director.restart(desk.id, started!.task.id);
    await office.director.watch();
    await flush();

    // Assert
    expect({
      desk: { staffId: desk.staffId, title: desk.title },
      told: atDesk.prompts[1],
      restartFailure,
      sessions: office.runtime.sessions.length,
      log: office.lead.list().map((entry) => entry.kind),
    }).toEqual({
      desk: { staffId: director?.id, title: 'Watch over the floor' },
      told: expect.stringContaining(
        `[Office] Rita's task "Fix the bug" (${started!.task.id}) looks blocked: the task failed (The agent went away.).`,
      ),
      restartFailure: undefined,
      sessions: 3,
      log: ['restarted', 'helped', 'seated'],
    });
  });
});
