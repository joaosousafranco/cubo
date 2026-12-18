import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { FloorsService } from '../../../domain/services/floors-service/FloorsService';
import { DepartmentsController } from './departments.controller';

describe('DepartmentsController', () => {
  let app: INestApplication;
  let floors: FloorsService;

  beforeEach(async () => {
    floors = mock<FloorsService>({
      addDepartment: answering(),
      updateDepartment: answering(),
      removeDepartment: answering(),
    });
    app = await communicationTestingApp({
      controllers: [DepartmentsController],
      providers: [{ provide: FloorsService, useValue: floors }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'departments.add',
        { floorId: 'floor-1', name: 'QA', color: 'teal' },
        () => floors.addDepartment,
        ['floor-1', { name: 'QA', color: 'teal' }],
      ],
      [
        'departments.update',
        { floorId: 'floor-1', departmentId: 'dept-1', name: 'Quality' },
        () => floors.updateDepartment,
        ['floor-1', 'dept-1', { name: 'Quality' }],
      ],
      [
        'departments.remove',
        { floorId: 'floor-1', departmentId: 'dept-1', moveTo: 'dept-2' },
        () => floors.removeDepartment,
        ['floor-1', 'dept-1', 'dept-2'],
      ],
    ],
  );
});
