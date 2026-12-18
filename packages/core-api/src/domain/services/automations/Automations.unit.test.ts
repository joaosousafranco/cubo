import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { flush, testOffice } from '../../../../test/TestOffice';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import type { TaskRepeats } from '../task-repeats/TaskRepeats';
import { Automations } from './Automations';

async function office() {
  const built = testOffice();
  await built.tasksService.recover();
  return { ...built, automations: new Automations(built.tasksService, built.repeats) };
}

describe('Automations', () => {
  it('starts a task with the instruction as its brief, never split, and repeats it from its first turn', async () => {
    // Arrange
    const built = await office();

    // Act
    const [task] = await built.automations.create({
      floorId: 'floor-1',
      target: { kind: 'person', staffId: 'staff-1' },
      runMode: 'plan',
      repeat: {
        instruction: '  Look at the open issues  ',
        everySeconds: 3600,
        trigger: { kind: 'files', paths: ['src'] },
      },
    });
    await flush();

    // Assert
    const saved = built.journal.get(task!.id)!;
    expect({
      prompt: saved.prompt,
      runMode: saved.runMode,
      repeat: [saved.repeat?.instruction, saved.repeat?.everySeconds, saved.repeat?.trigger],
    }).toEqual({
      prompt: 'Look at the open issues',
      runMode: 'plan',
      repeat: ['Look at the open issues', 3600, { kind: 'files', paths: ['src'] }],
    });
  });

  it('starts nothing when the automation cannot be kept, or its task cannot start', async () => {
    // Arrange
    const built = await office();

    // Act
    const failures = [
      await built.automations.create({
        floorId: 'floor-1',
        target: { kind: 'auto' },
        repeat: { instruction: ' ', everySeconds: 3600 },
      }),
      await built.automations.create({
        floorId: 'gone',
        target: { kind: 'auto' },
        repeat: { instruction: 'Look', everySeconds: 3600 },
      }),
    ].map(([, failure]) => failure);

    // Assert
    expect({ failures, tasks: built.journal.all() }).toEqual({
      failures: [
        new InvalidRepeatFailure('Say what to do at each run.'),
        new FloorNotFoundFailure('gone'),
      ],
      tasks: [],
    });
  });

  it('says so when the started task cannot repeat', async () => {
    // Arrange
    const built = await office();
    const refused = new InvalidRepeatFailure('A closed task cannot repeat.');
    const automations = new Automations(
      built.tasksService,
      mock<TaskRepeats>({ validate: () => Ok(undefined), schedule: () => Fail(refused) }),
    );

    // Act
    const [, failure] = await automations.create({
      floorId: 'floor-1',
      target: { kind: 'person', staffId: 'staff-1' },
      repeat: { instruction: 'Look', everySeconds: 3600 },
    });

    // Assert
    expect(failure).toBe(refused);
  });
});
