import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  runCommand,
  SERVICE_VALUE,
} from '../../../../test/CommunicationTesting';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { SettingsService } from '../../../domain/services/settings-service/SettingsService';
import { TaskRunner } from '../../../domain/services/task-runner/TaskRunner';
import { SettingsController } from './settings.controller';

describe('SettingsController', () => {
  let app: INestApplication;
  let settings: SettingsService;
  let runner: TaskRunner;

  beforeEach(async () => {
    settings = mock<SettingsService>({ update: answering() });
    runner = mock<TaskRunner>({ pump: vi.fn() });
    app = await communicationTestingApp({
      controllers: [SettingsController],
      providers: [
        { provide: SettingsService, useValue: settings },
        { provide: TaskRunner, useValue: runner },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#settings.update', () => {
    describe('happy path', () => {
      it('saves the settings and lets the runner start what the new limits allow', async () => {
        // Act
        const result = await runCommand(app, 'settings.update', { maxWorking: 3 });

        // Assert
        expect({
          result,
          calls: vi.mocked(settings.update).mock.calls,
          pumped: vi.mocked(runner.pump).mock.calls.length,
        }).toEqual({
          result: { ok: true, value: SERVICE_VALUE },
          calls: [[{ maxWorking: 3 }]],
          pumped: 1,
        });
      });
    });

    describe('error handling', () => {
      it('answers why the settings could not be saved, and starts nothing', async () => {
        // Arrange
        vi.mocked(settings.update).mockResolvedValue(Fail(new StorageFailure('disk')));

        // Act
        const result = await runCommand(app, 'settings.update', { maxWorking: 3 });

        // Assert
        expect({ result, pumped: vi.mocked(runner.pump).mock.calls.length }).toEqual({
          result: { ok: false, failure: { name: 'StorageFailure', message: 'disk' } },
          pumped: 0,
        });
      });
    });
  });
});
