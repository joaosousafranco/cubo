import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { FilesService } from '../../../domain/services/files-service/FilesService';
import { FilesController } from './files.controller';

describe('FilesController', () => {
  let app: INestApplication;
  let files: FilesService;

  beforeEach(async () => {
    files = mock<FilesService>({
      open: answering(),
      create: answering(),
      write: answering(),
      move: answering(),
      remove: answering(),
    });
    app = await communicationTestingApp({
      controllers: [FilesController],
      providers: [{ provide: FilesService, useValue: files }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const at = { floorId: 'floor-1', workspaceId: 'floor', path: 'a.md' };

  describePassThroughCommands(
    () => app,
    [
      ['files.open', at, () => files.open, ['floor-1', 'floor', 'a.md']],
      [
        'files.create',
        { ...at, kind: 'file' },
        () => files.create,
        ['floor-1', 'floor', 'a.md', 'file'],
      ],
      [
        'files.write',
        { ...at, text: '# A' },
        () => files.write,
        ['floor-1', 'floor', 'a.md', '# A'],
      ],
      [
        'files.rename',
        { ...at, to: 'b.md' },
        () => files.move,
        ['floor-1', 'floor', 'a.md', 'b.md'],
      ],
      ['files.remove', at, () => files.remove, ['floor-1', 'floor', 'a.md']],
    ],
  );
});
