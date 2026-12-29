import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { AppFolderFailure } from '../../../domain/models/AppFolderFailure';
import { AppNotFoundFailure } from '../../../domain/models/AppNotFoundFailure';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { AppsService } from '../../../domain/services/apps-service/AppsService';
import { AppsController } from './apps.controller';

describe('AppsController', () => {
  let app: INestApplication;
  let apps: AppsService;

  beforeEach(async () => {
    apps = mock<AppsService>({
      create: answering(),
      change: answering(),
      inspect: vi.fn().mockResolvedValue(Ok({ name: 'notes', pageHtml: '<p>hi</p>' })),
      install: vi.fn().mockResolvedValue(Ok({ id: 'app-1' })),
      reinstall: answering(),
      grant: answering(),
      remove: answering(),
      setGlobal: answering(),
      setOnWall: answering(),
      copy: vi.fn().mockResolvedValue(Ok({ id: 'app-2' })),
      run: answering(),
      ask: answering(),
      page: answering(),
      state: answering(),
    });
    app = await communicationTestingApp({
      controllers: [AppsController],
      providers: [{ provide: AppsService, useValue: apps }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const grants = {
    page: true,
    lead: true,
    tools: false,
    automations: false,
    commands: ['refresh'],
  };

  describePassThroughCommands(
    () => app,
    [
      [
        'apps.create',
        { floorId: 'floor-1', request: 'Notes', global: true },
        () => apps.create,
        ['floor-1', 'Notes', true],
      ],
      [
        'apps.change',
        { appId: 'app-1', request: 'Shorter' },
        () => apps.change,
        ['app-1', 'Shorter'],
      ],
      [
        'apps.install',
        { floorId: 'floor-1', folder: '/apps/notes', grants },
        () => apps.install,
        ['floor-1', '/apps/notes', grants, undefined],
        { id: 'app-1' },
      ],
      ['apps.reinstall', { appId: 'app-1' }, () => apps.reinstall, ['app-1'], null],
      ['apps.grant', { appId: 'app-1', grants }, () => apps.grant, ['app-1', grants], null],
      ['apps.remove', { appId: 'app-1' }, () => apps.remove, ['app-1']],
      [
        'apps.setGlobal',
        { appId: 'app-1', global: true },
        () => apps.setGlobal,
        ['app-1', true],
        null,
      ],
      [
        'apps.setOnWall',
        { appId: 'app-1', floorId: 'floor-1', onWall: true },
        () => apps.setOnWall,
        ['app-1', 'floor-1', true],
        null,
      ],
      [
        'apps.copy',
        { appId: 'app-1', floorId: 'floor-2' },
        () => apps.copy,
        ['app-1', 'floor-2'],
        { id: 'app-2' },
      ],
      [
        'apps.run',
        { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
        () => apps.run,
        ['app-1', 'refresh', 'you', 'floor-1', undefined],
      ],
      [
        'apps.run',
        { appId: 'app-1', command: 'start', floorId: 'floor-1', input: '$(touch pwned)' },
        () => apps.run,
        ['app-1', 'start', 'page', 'floor-1', '$(touch pwned)'],
      ],
      [
        'apps.ask',
        { appId: 'app-1', request: 'Write them' },
        () => apps.ask,
        ['app-1', 'Write them', undefined],
      ],
      ['apps.page', { appId: 'app-1' }, () => apps.page, ['app-1']],
      [
        'apps.state',
        { appId: 'app-1', floorId: 'floor-1' },
        () => apps.state,
        ['app-1', 'floor-1'],
      ],
    ],
  );

  describe('#apps.inspect', () => {
    describe('happy path', () => {
      it('answers with what installing the folder would add, without its page', async () => {
        // Act
        const result = await runCommand(app, 'apps.inspect', { folder: '/apps/notes' });

        // Assert
        expect({ result, calls: vi.mocked(apps.inspect).mock.calls }).toEqual({
          result: { ok: true, value: { name: 'notes' } },
          calls: [['/apps/notes']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the folder holds no app', async () => {
        // Arrange
        vi.mocked(apps.inspect).mockResolvedValue(Fail(new AppFolderFailure('No APP.md.')));

        // Act
        const result = await runCommand(app, 'apps.inspect', { folder: '/apps/none' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'AppFolderFailure', message: 'No APP.md.' },
        });
      });
    });
  });

  describe('#apps.install', () => {
    describe('error handling', () => {
      it('answers why the app could not be installed', async () => {
        // Arrange
        vi.mocked(apps.install).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'apps.install', {
          floorId: 'nope',
          folder: '/apps/notes',
          grants,
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });

  describe('#apps.run', () => {
    describe('happy path', () => {
      it.each([undefined, 'someone-else', 'Person', ''])(
        'takes a run marked %j as not the person’s',
        async (mark) => {
          // Act
          await runCommand(app, 'apps.run', { appId: 'app-1', command: 'refresh', mark });

          // Assert
          expect(vi.mocked(apps.run).mock.calls.at(-1)?.[2]).toBe('page');
        },
      );
    });

    describe('error handling', () => {
      it('refuses an input over 200 characters without running the command', async () => {
        // Act
        const result = await runCommand(app, 'apps.run', {
          appId: 'app-1',
          command: 'start',
          input: 'x'.repeat(201),
        });

        // Assert
        expect({ result, ran: vi.mocked(apps.run).mock.calls.length }).toEqual({
          result: expect.objectContaining({ ok: false }),
          ran: 0,
        });
      });
    });
  });

  describe('#apps.copy', () => {
    describe('error handling', () => {
      it('answers why the app could not be copied', async () => {
        // Arrange
        vi.mocked(apps.copy).mockResolvedValue(Fail(new AppNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'apps.copy', { appId: 'nope', floorId: 'floor-2' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'AppNotFoundFailure', appId: 'nope' },
        });
      });
    });
  });
});
