import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { StaffService } from '../../../domain/services/staff-service/StaffService';
import { StaffController } from './staff.controller';

describe('StaffController', () => {
  let app: INestApplication;
  let staff: StaffService;

  beforeEach(async () => {
    staff = mock<StaffService>({
      hire: answering(),
      update: answering(),
      fire: answering(),
      fireLounge: answering(),
    });
    app = await communicationTestingApp({
      controllers: [StaffController],
      providers: [{ provide: StaffService, useValue: staff }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const hire = { floorId: 'floor-1', departmentId: 'dept-1', agentTypeId: 'tester', name: 'Rita' };

  describePassThroughCommands(
    () => app,
    [
      ['staff.hire', hire, () => staff.hire, [hire]],
      [
        'staff.update',
        { staffId: 'staff-1', name: 'Ana' },
        () => staff.update,
        ['staff-1', { name: 'Ana' }],
      ],
      ['staff.fire', { staffId: 'staff-1' }, () => staff.fire, ['staff-1']],
      [
        'staff.fireLounge',
        { floorId: 'floor-1', staffIds: ['staff-1'] },
        () => staff.fireLounge,
        ['floor-1', ['staff-1']],
      ],
    ],
  );
});
