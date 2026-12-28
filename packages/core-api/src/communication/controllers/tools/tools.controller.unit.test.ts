import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import {
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { ToolProposalsService } from '../../../domain/services/tool-proposals-service/ToolProposalsService';
import { ToolsService } from '../../../domain/services/tools-service/ToolsService';
import { ToolsController } from './tools.controller';

describe('ToolsController', () => {
  let app: INestApplication;
  let tools: ToolsService;
  let proposals: ToolProposalsService;
  const digest = 'a'.repeat(64);

  beforeEach(async () => {
    tools = mock<ToolsService>({ check: vi.fn().mockResolvedValue(undefined) });
    proposals = mock<ToolProposalsService>({
      approve: vi.fn().mockResolvedValue(Ok('approved')),
      skip: vi.fn().mockResolvedValue(Ok('skipped')),
      decline: vi.fn().mockResolvedValue(Ok('declined')),
      allowAgain: vi.fn().mockResolvedValue(Ok(undefined)),
    });
    app = await communicationTestingApp({
      controllers: [ToolsController],
      providers: [
        { provide: ToolsService, useValue: tools },
        { provide: ToolProposalsService, useValue: proposals },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      ['tools.check', {}, () => tools.check, [], null],
      [
        'toolProposals.approve',
        { proposalId: 'p1', digest, approvedAt: '2026-12-01T10:00:00.000Z' },
        () => proposals.approve,
        ['p1', digest, '2026-12-01T10:00:00.000Z'],
        null,
      ],
      ['toolProposals.skip', { proposalId: 'p1' }, () => proposals.skip, ['p1'], null],
      ['toolProposals.decline', { proposalId: 'p1' }, () => proposals.decline, ['p1'], null],
      [
        'tools.allowAgain',
        { floorId: 'f1', tool: 'jq' },
        () => proposals.allowAgain,
        ['f1', 'jq'],
        null,
      ],
    ],
  );
});
