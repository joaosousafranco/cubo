import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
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
    ],
  );

  describe('#staff.fireLounge', () => {
    describe('happy path', () => {
      it('still answers an earlier console, firing nobody and keeping everyone it named once', async () => {
        // Act
        const result = await runCommand(app, 'staff.fireLounge', {
          floorId: 'floor-1',
          staffIds: ['staff-1', 'staff-2', 'staff-1'],
        });

        // Assert
        expect({ result, fired: vi.mocked(staff.fire).mock.calls }).toEqual({
          result: { ok: true, value: { fired: [], kept: ['staff-1', 'staff-2'] } },
          fired: [],
        });
      });
    });
  });
});
