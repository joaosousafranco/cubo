import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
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
      commit: answering(),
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
      [
        'files.commit',
        { floorId: 'floor-1', workspaceId: 'floor', paths: ['a.md', 'b.md'], message: 'Add notes' },
        () => files.commit,
        ['floor-1', 'floor', ['a.md', 'b.md'], 'Add notes'],
      ],
    ],
  );

  describe('error handling', () => {
    it('refuses a commit with an empty message or no paths, without running it', async () => {
      // Arrange
      const base = { floorId: 'floor-1', workspaceId: 'floor' };

      // Act
      const noMessage = await runCommand(app, 'files.commit', {
        ...base,
        paths: ['a.md'],
        message: '  ',
      });
      const noPaths = await runCommand(app, 'files.commit', { ...base, paths: [], message: 'Add' });

      // Assert
      expect({ noMessage, noPaths, calls: vi.mocked(files.commit).mock.calls }).toEqual({
        noMessage: { ok: false, failure: expect.objectContaining({ name: expect.any(String) }) },
        noPaths: { ok: false, failure: expect.objectContaining({ name: expect.any(String) }) },
        calls: [],
      });
    });
  });
});
