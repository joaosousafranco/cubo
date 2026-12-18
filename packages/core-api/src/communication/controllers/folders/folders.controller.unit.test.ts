import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { FolderExistsFailure } from '../../../domain/models/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../../domain/models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../../domain/models/FolderNotReadableFailure';
import { FolderNotWritableFailure } from '../../../domain/models/FolderNotWritableFailure';
import { InvalidFolderNameFailure } from '../../../domain/models/InvalidFolderNameFailure';
import { FolderBrowser } from '../../../domain/ports/FolderBrowser';
import { FoldersController } from './folders.controller';

describe('FoldersController', () => {
  let app: INestApplication;
  let folders: FolderBrowser;
  const listing = { path: '/home/rita', parent: '/home', roots: ['/'], folders: [] };

  beforeEach(async () => {
    folders = mock<FolderBrowser>({
      list: vi.fn().mockResolvedValue(Ok(listing)),
      create: vi.fn().mockResolvedValue(Ok(listing)),
    });
    app = await communicationTestingApp({
      controllers: [FoldersController],
      providers: [{ provide: FolderBrowser, useValue: folders }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#list', () => {
    describe('happy path', () => {
      it('lists the home folder when no path is given', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/folders');

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(folders.list).mock.calls,
        }).toEqual({
          status: 200,
          body: listing,
          calls: [[undefined]],
        });
      });

      it('lists the folder asked for', async () => {
        // Act
        await request(app.getHttpServer()).get('/api/folders?path=%2Fwork');

        // Assert
        expect(vi.mocked(folders.list).mock.calls).toEqual([['/work']]);
      });
    });

    describe('error handling', () => {
      it.each([
        [new FolderNotFoundFailure('/missing'), 'FolderNotFoundFailure'],
        [new FolderNotReadableFailure('/missing', 'linux'), 'FolderNotReadableFailure'],
      ])('answers not found for a folder it cannot list: %s', async (failure, name) => {
        // Arrange
        vi.mocked(folders.list).mockResolvedValue(Fail(failure));

        // Act
        const response = await request(app.getHttpServer()).get('/api/folders?path=%2Fmissing');

        // Assert
        expect({
          status: response.status,
          name: response.body.name,
          path: response.body.path,
        }).toEqual({
          status: 404,
          name,
          path: '/missing',
        });
      });
    });
  });

  describe('#create', () => {
    describe('happy path', () => {
      it('makes a new folder and lists it', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .post('/api/folders')
          .send({ path: '/work', name: 'billing' });

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(folders.create).mock.calls,
        }).toEqual({
          status: 200,
          body: listing,
          calls: [['/work', 'billing']],
        });
      });
    });

    describe('error handling', () => {
      it.each([
        [
          new InvalidFolderNameFailure('..'),
          400,
          { name: 'InvalidFolderNameFailure', folderName: '..' },
        ],
        [
          new FolderExistsFailure('/work/taken'),
          409,
          { name: 'FolderExistsFailure', path: '/work/taken' },
        ],
        [
          new FolderNotFoundFailure('/missing'),
          404,
          { name: 'FolderNotFoundFailure', path: '/missing' },
        ],
        [
          new FolderNotWritableFailure('/work'),
          400,
          { name: 'FolderNotWritableFailure', path: '/work' },
        ],
      ])('answers why a new folder cannot be made: %s', async (failure, status, body) => {
        // Arrange
        vi.mocked(folders.create).mockResolvedValue(Fail(failure));

        // Act
        const response = await request(app.getHttpServer())
          .post('/api/folders')
          .send({ path: '/work', name: 'x' });

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({ status, body });
      });

      it('answers 400 for a folder it may not open', async () => {
        // Arrange
        vi.mocked(folders.create).mockResolvedValue(
          Fail(new FolderNotReadableFailure('/work', 'linux')),
        );

        // Act
        const response = await request(app.getHttpServer())
          .post('/api/folders')
          .send({ path: '/work', name: 'x' });

        // Assert
        expect({ status: response.status, name: response.body.name }).toEqual({
          status: 400,
          name: 'FolderNotReadableFailure',
        });
      });

      it('answers InvalidRequestFailure for a body that is not a folder to make', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .post('/api/folders')
          .send({ name: 'billing' });

        // Assert
        expect({
          status: response.status,
          body: response.body,
          made: vi.mocked(folders.create).mock.calls,
        }).toEqual({
          status: 400,
          body: { name: 'InvalidRequestFailure' },
          made: [],
        });
      });
    });
  });
});
