import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { SOURCE_ID } from '../../../../test/EventTesting';
import { flush, testOffice } from '../../../../test/TestOffice';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidEventSourceFailure } from '../../models/InvalidEventSourceFailure';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import type { TaskRepeats } from '../task-repeats/TaskRepeats';
import { Automations } from './Automations';

async function office() {
  const built = testOffice();
  await built.tasksService.recover();
  return {
    ...built,
    automations: new Automations(built.tasksService, built.repeats, built.eventSources),
  };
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
      built.eventSources,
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

  describe('an event trigger', () => {
    const onEvent = { sourceId: SOURCE_ID, types: ['issue.opened'] };

    async function withSource() {
      const built = await office();
      await built.eventSourceRecords.save({
        id: SOURCE_ID,
        connectorId: 'connector-1',
        name: 'Tracker',
        createdAt: '2026-12-11T10:00:00.000Z',
      });
      return built;
    }

    it('names a source that exists when it is made', async () => {
      // Arrange
      const built = await withSource();

      // Act
      const [task, failure] = await built.automations.create({
        floorId: 'floor-1',
        target: { kind: 'person', staffId: 'staff-1' },
        repeat: { instruction: 'Triage', everySeconds: 3600, onEvent },
      });
      await flush();

      // Assert
      expect([failure, built.journal.get(task!.id)?.repeat?.onEvent]).toEqual([undefined, onEvent]);
    });

    it('starts nothing when its source does not exist', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.automations.create({
        floorId: 'floor-1',
        target: { kind: 'person', staffId: 'staff-1' },
        repeat: { instruction: 'Triage', everySeconds: 3600, onEvent },
      });

      // Assert
      expect({ failure, tasks: built.journal.all() }).toEqual({
        failure: new InvalidEventSourceFailure('Choose an event source that exists.'),
        tasks: [],
      });
    });

    it('is checked again when the automation is changed', async () => {
      // Arrange
      const built = await withSource();
      const [task] = await built.automations.create({
        floorId: 'floor-1',
        target: { kind: 'person', staffId: 'staff-1' },
        repeat: { instruction: 'Triage', everySeconds: 3600 },
      });
      await flush();

      // Act
      const [, unknown] = await built.automations.update(task!.id, {
        instruction: 'Triage',
        everySeconds: 3600,
        onEvent: { sourceId: 'f'.repeat(32), types: ['a'] },
      });
      const [changed, failure] = await built.automations.update(task!.id, {
        instruction: 'Triage',
        everySeconds: 3600,
        onEvent,
      });

      // Assert
      expect({
        unknown,
        failure,
        onEvent: changed?.repeat?.onEvent,
      }).toEqual({
        unknown: new InvalidEventSourceFailure('Choose an event source that exists.'),
        failure: undefined,
        onEvent,
      });
    });

    it('changes an automation that has no event trigger without asking for a source', async () => {
      // Arrange
      const built = await office();
      const [task] = await built.automations.create({
        floorId: 'floor-1',
        target: { kind: 'person', staffId: 'staff-1' },
        repeat: { instruction: 'Look', everySeconds: 3600 },
      });
      await flush();

      // Act
      const [changed] = await built.automations.update(task!.id, {
        instruction: 'Look again',
        everySeconds: 7200,
      });

      // Assert
      expect(changed?.repeat?.instruction).toBe('Look again');
    });
  });
});
