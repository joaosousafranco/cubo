import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { VisitorsService } from '../../../domain/services/visitors-service/VisitorsService';
import { VisitorsController } from './visitors.controller';

describe('VisitorsController', () => {
  let app: INestApplication;
  let visitors: VisitorsService;

  beforeEach(async () => {
    visitors = mock<VisitorsService>({ look: answering(), moveIn: answering() });
    app = await communicationTestingApp({
      controllers: [VisitorsController],
      providers: [{ provide: VisitorsService, useValue: visitors }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'visitors.look',
        { floorId: 'floor-1', again: true },
        () => visitors.look,
        ['floor-1', true],
      ],
      [
        'visitors.moveIn',
        { floorId: 'floor-1', sessionId: 'session-1', agentTypeId: 'tester' },
        () => visitors.moveIn,
        ['floor-1', 'session-1', 'tester'],
      ],
    ],
  );
});
