import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { LibraryProposalsService } from '../../../domain/services/library-proposals-service/LibraryProposalsService';
import { LibraryProposalsController } from './library-proposals.controller';

describe('LibraryProposalsController', () => {
  let app: INestApplication;
  let proposals: LibraryProposalsService;

  beforeEach(async () => {
    proposals = mock<LibraryProposalsService>({ keep: answering(), drop: answering() });
    app = await communicationTestingApp({
      controllers: [LibraryProposalsController],
      providers: [{ provide: LibraryProposalsService, useValue: proposals }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'libraryProposals.keep',
        { kind: 'skill', id: 'post' },
        () => proposals.keep,
        ['skill', 'post'],
        null,
      ],
      [
        'libraryProposals.drop',
        { kind: 'agentType', id: 'type-1' },
        () => proposals.drop,
        ['agentType', 'type-1'],
        null,
      ],
    ],
  );
});
