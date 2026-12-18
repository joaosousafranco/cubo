import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { aTask } from '../../../../test/builders';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { Automations } from '../../../domain/services/automations/Automations';
import { TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
import { AutomationsController } from './automations.controller';

describe('AutomationsController', () => {
  let app: INestApplication;
  let automations: Automations;
  let repeats: TaskRepeats;

  beforeEach(async () => {
    automations = mock<Automations>({
      create: vi.fn().mockResolvedValue(Ok(aTask({ id: 'every-hour' }))),
    });
    repeats = mock<TaskRepeats>({ edit: answering() });
    app = await communicationTestingApp({
      controllers: [AutomationsController],
      providers: [
        { provide: Automations, useValue: automations },
        { provide: TaskRepeats, useValue: repeats },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const repeat = { instruction: 'Run the tests', everySeconds: 3600 };

  describePassThroughCommands(
    () => app,
    [
      [
        'automations.update',
        { taskId: 'task-1', ...repeat },
        () => repeats.edit,
        ['task-1', repeat],
        null,
      ],
      [
        'automations.create',
        { floorId: 'floor-1', target: { kind: 'auto' }, runMode: 'plan', ...repeat },
        () => automations.create,
        [{ floorId: 'floor-1', target: { kind: 'auto' }, runMode: 'plan', repeat }],
        { taskId: 'every-hour' },
      ],
      [
        'automations.create',
        { floorId: 'floor-1', target: { kind: 'auto' }, ...repeat },
        () => automations.create,
        [{ floorId: 'floor-1', target: { kind: 'auto' }, repeat }],
        { taskId: 'every-hour' },
      ],
    ],
  );

  describe('#automations.create', () => {
    describe('error handling', () => {
      it('answers why the automation could not be made', async () => {
        // Arrange
        vi.mocked(automations.create).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'automations.create', {
          floorId: 'nope',
          target: { kind: 'auto' },
          ...repeat,
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });
});
