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
import { InvalidNotebookEntryFailure } from '../../../domain/models/InvalidNotebookEntryFailure';
import { NotebookService } from '../../../domain/services/notebook-service/NotebookService';
import { TasksService } from '../../../domain/services/tasks-service/TasksService';
import { NotebookController } from './notebook.controller';

describe('NotebookController', () => {
  let app: INestApplication;
  let notebook: NotebookService;
  let tasks: TasksService;

  beforeEach(async () => {
    notebook = mock<NotebookService>({
      add: answering(),
      update: answering(),
      keep: answering(),
      drop: answering(),
      exportBrief: vi.fn().mockReturnValue(Ok('Keep the tests green.')),
    });
    tasks = mock<TasksService>({
      create: vi
        .fn()
        .mockResolvedValue(
          Ok({ task: aTask({ id: 'brief' }), outcome: 'queued', also: [], notStarted: [] }),
        ),
    });
    app = await communicationTestingApp({
      controllers: [NotebookController],
      providers: [
        { provide: NotebookService, useValue: notebook },
        { provide: TasksService, useValue: tasks },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const entry = { kind: 'convention', text: 'Tests first.' };

  describePassThroughCommands(
    () => app,
    [
      [
        'notebook.add',
        { floorId: 'floor-1', ...entry },
        () => notebook.add,
        ['floor-1', entry],
        null,
      ],
      [
        'notebook.update',
        { entryId: 'e-1', ...entry },
        () => notebook.update,
        ['e-1', entry],
        null,
      ],
      ['notebook.keep', { entryId: 'e-1' }, () => notebook.keep, ['e-1'], null],
      ['notebook.drop', { entryId: 'e-1' }, () => notebook.drop, ['e-1']],
    ],
  );

  describe('#notebook.export', () => {
    describe('happy path', () => {
      it('starts a task with the floor’s brief and answers with its id', async () => {
        // Act
        const result = await runCommand(app, 'notebook.export', { floorId: 'floor-1' });

        // Assert
        expect({ result, calls: vi.mocked(tasks.create).mock.calls }).toEqual({
          result: { ok: true, value: { taskId: 'brief' } },
          calls: [
            [
              {
                floorId: 'floor-1',
                prompt: 'Keep the tests green.',
                target: { kind: 'auto' },
                maySplit: false,
              },
            ],
          ],
        });
      });
    });

    describe('error handling', () => {
      it('answers that a notebook with nothing kept has no brief', async () => {
        // Arrange
        vi.mocked(notebook.exportBrief).mockReturnValue(
          Fail(new InvalidNotebookEntryFailure('Nothing kept.')),
        );

        // Act
        const result = await runCommand(app, 'notebook.export', { floorId: 'floor-1' });

        // Assert
        expect({ result, created: vi.mocked(tasks.create).mock.calls.length }).toEqual({
          result: {
            ok: false,
            failure: { name: 'InvalidNotebookEntryFailure', message: 'Nothing kept.' },
          },
          created: 0,
        });
      });

      it('answers why the task could not start', async () => {
        // Arrange
        vi.mocked(tasks.create).mockResolvedValue(Fail(new FloorNotFoundFailure('floor-1')));

        // Act
        const result = await runCommand(app, 'notebook.export', { floorId: 'floor-1' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'floor-1' },
        });
      });
    });
  });
});
