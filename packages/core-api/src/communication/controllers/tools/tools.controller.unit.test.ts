import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import {
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { ToolsService } from '../../../domain/services/tools-service/ToolsService';
import { ToolsController } from './tools.controller';

describe('ToolsController', () => {
  let app: INestApplication;
  let tools: ToolsService;

  beforeEach(async () => {
    tools = mock<ToolsService>({ check: vi.fn().mockResolvedValue(undefined) });
    app = await communicationTestingApp({
      controllers: [ToolsController],
      providers: [{ provide: ToolsService, useValue: tools }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(() => app, [['tools.check', {}, () => tools.check, [], null]]);
});
