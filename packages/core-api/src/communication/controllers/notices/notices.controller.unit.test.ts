import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { NoticeBoard } from '../../../domain/services/notice-board/NoticeBoard';
import { NoticesController } from './notices.controller';

describe('NoticesController', () => {
  let app: INestApplication;
  let notices: NoticeBoard;

  beforeEach(async () => {
    notices = mock<NoticeBoard>({ markRead: vi.fn(), markAllRead: vi.fn(), clearRead: vi.fn() });
    app = await communicationTestingApp({
      controllers: [NoticesController],
      providers: [{ provide: NoticeBoard, useValue: notices }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      ['notices.markRead', { ids: ['notice-1'] }, () => notices.markRead, [['notice-1']], null],
      ['notices.markAllRead', {}, () => notices.markAllRead, [], null],
      ['notices.clearRead', {}, () => notices.clearRead, [], null],
    ],
  );
});
