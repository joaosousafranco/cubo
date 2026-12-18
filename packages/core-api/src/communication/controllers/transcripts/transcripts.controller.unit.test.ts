import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import { TasksService } from '../../../domain/services/tasks-service/TasksService';
import { TranscriptsController } from './transcripts.controller';

describe('TranscriptsController', () => {
  let app: INestApplication;
  let tasks: TasksService;

  beforeEach(async () => {
    tasks = mock<TasksService>({ transcript: vi.fn().mockResolvedValue(Ok([])) });
    app = await communicationTestingApp({
      controllers: [TranscriptsController],
      providers: [{ provide: TasksService, useValue: tasks }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#transcript', () => {
    describe('happy path', () => {
      it('serves the transcript of a task', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/tasks/task-1/transcript');

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(tasks.transcript).mock.calls,
        }).toEqual({ status: 200, body: [], calls: [['task-1']] });
      });
    });

    describe('error handling', () => {
      it.each([
        [new TaskNotFoundFailure('nope'), { name: 'TaskNotFoundFailure', taskId: 'nope' }],
        [new StorageFailure('disk'), { name: 'StorageFailure', message: 'disk' }],
      ])('answers not found when the transcript cannot be had: %s', async (failure, body) => {
        // Arrange
        vi.mocked(tasks.transcript).mockResolvedValue(Fail(failure));

        // Act
        const response = await request(app.getHttpServer()).get('/api/tasks/nope/transcript');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({ status: 404, body });
      });
    });
  });
});
