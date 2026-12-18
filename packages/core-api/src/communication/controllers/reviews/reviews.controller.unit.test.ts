import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { ReviewsController } from './reviews.controller';

describe('ReviewsController', () => {
  let app: INestApplication;
  let review: ReviewDesk;

  beforeEach(async () => {
    review = mock<ReviewDesk>({ follow: vi.fn().mockResolvedValue({ merged: 1 }) });
    app = await communicationTestingApp({
      controllers: [ReviewsController],
      providers: [{ provide: ReviewDesk, useValue: review }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [['reviews.follow', {}, () => review.follow, [], { merged: 1 }]],
  );
});
