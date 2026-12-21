import { anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';

const skill = (id: string) => `---\nname: ${id}\ndescription: Does ${id}\n---\nDo it.`;

async function office(options: Parameters<typeof testOffice>[0] = {}) {
  const made = testOffice(options);
  made.skills.add(skill('review'));
  made.skills.add(skill('plan'));
  return made;
}

describe('TemporaryStaff', () => {
  it('writes a type for a task that uses only the skills picked, on the office’s harness', async () => {
    // Arrange
    const made = await office();

    // Act
    const [type] = await made.temporaryStaff.typeFor(['review', 'plan', 'review']);

    // Assert
    expect({
      stored: (await made.agentTypes.get(type!.id))[0],
      published: made.events.ofType('office.changed').length > 0,
    }).toEqual({
      stored: expect.objectContaining({
        id: 'task-tmp1',
        skills: ['review', 'plan'],
        harnessId: 'harness-1',
        temporary: true,
      }),
      published: true,
    });
  });

  it('refuses no skills, too many, or one the library lacks, and passes on a storage failure', async () => {
    // Arrange
    const made = await office();
    const many = Array.from({ length: 11 }, (_, index) => `s${index}`);

    // Act
    const [, none] = await made.temporaryStaff.typeFor([]);
    const [, tooMany] = await made.temporaryStaff.typeFor(many);
    const [, missing] = await made.temporaryStaff.typeFor(['review', 'gone']);
    made.agentTypes.failOn('save', new StorageFailure('disk'));
    const [, broken] = await made.temporaryStaff.typeFor(['review']);

    // Assert
    expect({ none, tooMany, missing, broken }).toEqual({
      none: new InvalidSkillFailure('Pick 1 to 10 skills for the task.'),
      tooMany: new InvalidSkillFailure('Pick 1 to 10 skills for the task.'),
      missing: new SkillNotFoundFailure('gone'),
      broken: new StorageFailure('disk'),
    });
  });

  it('takes away a one-task type and its person once its task closed, and keeps one still in use', async () => {
    // Arrange
    const made = await office({
      staff: [aStaffMember(), aStaffMember({ id: 'temp', agentTypeId: 'task-done' })],
      tasks: [aTask({ id: 'busy', agentTypeId: 'task-busy', staffId: 'staff-1', status: 'idle' })],
    });
    await made.tasksService.recover();
    await made.agentTypes.save(anAgentType({ id: 'task-done', temporary: true }));
    await made.agentTypes.save(anAgentType({ id: 'task-busy', temporary: true }));

    // Act
    const [, failure] = await made.temporaryStaff.sweep();

    // Assert
    expect({
      failure,
      types: made.agentTypes.all().map((type) => type.id),
      staff: made.staff.all().map((member) => member.id),
    }).toEqual({
      failure: undefined,
      types: ['software-engineer', 'task-busy'],
      staff: ['staff-1'],
    });
  });

  it('does nothing when there is nothing to take away', async () => {
    // Arrange
    const made = await office();
    const before = made.events.ofType('office.changed').length;

    // Act
    const [, failure] = await made.temporaryStaff.sweep();

    // Assert
    expect({ failure, changed: made.events.ofType('office.changed').length - before }).toEqual({
      failure: undefined,
      changed: 0,
    });
  });

  describe('a type on its way to its task', () => {
    it('keeps the type it wrote through a sweep until it is released', async () => {
      // Arrange
      const made = await office();
      const [type] = await made.temporaryStaff.typeFor(['review']);

      // Act
      await made.temporaryStaff.sweep();
      const held = made.agentTypes.all().some((one) => one.id === type!.id);
      made.temporaryStaff.release(type!.id);
      await made.temporaryStaff.sweep();

      // Assert
      expect({ held, after: made.agentTypes.all().some((one) => one.id === type!.id) }).toEqual({
        held: true,
        after: false,
      });
    });

    it('keeps a type whose person is reserved for a task, and the person', async () => {
      // Arrange
      const made = await office({
        staff: [aStaffMember(), aStaffMember({ id: 'temp', agentTypeId: 'task-new' })],
      });
      await made.agentTypes.save(anAgentType({ id: 'task-new', temporary: true }));
      made.reservations.reserve('temp');

      // Act
      const [, failure] = await made.temporaryStaff.sweep();

      // Assert
      expect({
        failure,
        types: made.agentTypes.all().map((type) => type.id),
        staff: made.staff.all().map((member) => member.id),
      }).toEqual({
        failure: undefined,
        types: ['software-engineer', 'task-new'],
        staff: ['staff-1', 'temp'],
      });
    });

    it('keeps the person, the type and the task when a sweep runs while the task is created', async () => {
      // Arrange
      const made = await office({ staff: [] });
      const [type] = await made.temporaryStaff.typeFor(['review']);
      const get = made.floors.get.bind(made.floors);
      const swept = { beforeHire: false, afterHire: false };
      let sweeping = false;
      // Other turns end and sweep while the task is created: before anyone is hired for the type, and after.
      vi.spyOn(made.floors, 'get').mockImplementation(async (id) => {
        if (!sweeping) {
          sweeping = true;
          const hired = made.staff.all().some((member) => member.agentTypeId === type!.id);
          swept[hired ? 'afterHire' : 'beforeHire'] = true;
          await made.temporaryStaff.sweep();
          sweeping = false;
        }
        return get(id);
      });

      // Act
      const [start, failure] = await made.tasksService.create({
        floorId: 'floor-1',
        prompt: 'Review the change',
        target: { kind: 'agentType', agentTypeId: type!.id },
      });
      made.temporaryStaff.release(type!.id);
      await made.temporaryStaff.sweep();

      // Assert
      const person = made.staff.all().find((member) => member.agentTypeId === type!.id);
      expect({
        swept,
        failure,
        type: made.agentTypes.all().some((one) => one.id === type!.id),
        person: person !== undefined,
        task: made.journal.get(start?.task.id ?? '')?.staffId,
      }).toEqual({
        swept: { beforeHire: true, afterHire: true },
        failure: undefined,
        type: true,
        person: true,
        task: person?.id,
      });
    });
  });

  it.each([
    ['agentTypes', 'list'],
    ['staff', 'list'],
    ['agentTypes', 'remove'],
  ] as const)('stops on a storage failure from %s.%s', async (repository, operation) => {
    // Arrange
    const made = await office();
    await made.agentTypes.save(anAgentType({ id: 'task-done', temporary: true }));
    made[repository].failOn(operation, new StorageFailure('disk'));

    // Act
    const [, failure] = await made.temporaryStaff.sweep();

    // Assert
    expect(failure).toEqual(new StorageFailure('disk'));
  });
});
