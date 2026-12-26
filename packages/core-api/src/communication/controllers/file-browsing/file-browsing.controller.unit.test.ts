import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { FileNotFoundFailure } from '../../../domain/models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../../domain/models/FileNotReadableFailure';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidPathFailure } from '../../../domain/models/InvalidPathFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import { WorkspaceFailure } from '../../../domain/models/WorkspaceFailure';
import { WorkspaceNotFoundFailure } from '../../../domain/models/WorkspaceNotFoundFailure';
import { FilesService } from '../../../domain/services/files-service/FilesService';
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { FileBrowsingController } from './file-browsing.controller';
import { RAW_SANDBOX, STORAGE_FALLBACK } from './file-browsing.mappers';

describe('FileBrowsingController', () => {
  let app: INestApplication;
  let files: FilesService;
  let review: ReviewDesk;
  let folder: string;

  const get = (url: string) => request(app.getHttpServer()).get(url);

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'cubo-files-'));
    await writeFile(join(folder, 'README.md'), '# Orders\n');
    await writeFile(join(folder, 'index.html'), '<h1>Hi</h1>');
    await writeFile(join(folder, 'logo.svg'), '<svg/>');
    for (const name of [
      'page.shtml',
      'page.xht',
      'data.xml',
      'PAGE.HTML',
      'NOEXT',
      'thing.zzz',
      'pic.png',
      'doc.pdf',
      'notes.txt',
    ])
      await writeFile(join(folder, name), 'x');
    await writeFile(join(folder, '.env.example'), 'KEY=');
    files = mock<FilesService>({
      workspaces: vi.fn().mockResolvedValue(Ok([{ id: 'floor' }])),
      find: vi.fn().mockResolvedValue(Ok({ paths: ['index.html'], truncated: false })),
      list: vi.fn().mockResolvedValue(Ok({ entries: [] })),
      read: vi.fn().mockResolvedValue(Ok({ kind: 'text', text: '# Orders\n', size: 9 })),
      changes: vi.fn().mockResolvedValue(Ok([])),
      diff: vi.fn().mockResolvedValue(Ok({ kind: 'none' })),
      taskDiff: vi.fn().mockResolvedValue(Ok({ kind: 'text', before: '', after: '# Orders\n' })),
      raw: vi.fn((_floorId: string, _workspaceId: string, path: string) =>
        Promise.resolve(Ok({ root: folder, path })),
      ),
    });
    review = mock<ReviewDesk>({
      taskFiles: vi.fn().mockResolvedValue(Ok({ workspaceId: 'floor' })),
    });
    app = await communicationTestingApp({
      controllers: [FileBrowsingController],
      providers: [
        { provide: FilesService, useValue: files },
        { provide: ReviewDesk, useValue: review },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  });

  describe.each([
    [
      'workspaces',
      '/api/floors/floor-1/workspaces',
      () => files.workspaces,
      ['floor-1'],
      [{ id: 'floor' }],
    ],
    [
      'find',
      '/api/floors/floor-1/find?q=index',
      () => files.find,
      ['floor-1', 'index'],
      { paths: ['index.html'], truncated: false },
    ],
    [
      'list',
      '/api/floors/floor-1/workspaces/floor/list',
      () => files.list,
      ['floor-1', 'floor', undefined],
      { entries: [] },
    ],
    [
      'read',
      '/api/floors/floor-1/workspaces/floor/read?path=README.md',
      () => files.read,
      ['floor-1', 'floor', 'README.md'],
      { kind: 'text', text: '# Orders\n', size: 9 },
    ],
    [
      'changes',
      '/api/floors/floor-1/workspaces/floor/changes',
      () => files.changes,
      ['floor-1', 'floor'],
      [],
    ],
    [
      'diff',
      '/api/floors/floor-1/workspaces/floor/diff?path=README.md',
      () => files.diff,
      ['floor-1', 'floor', 'README.md'],
      { kind: 'none' },
    ],
    [
      'taskFiles',
      '/api/tasks/task-1/files',
      () => review.taskFiles,
      ['task-1'],
      { workspaceId: 'floor' },
    ],
    [
      'taskDiff',
      '/api/tasks/task-1/diff?path=README.md',
      () => files.taskDiff,
      ['task-1', 'README.md'],
      { kind: 'text', before: '', after: '# Orders\n' },
    ],
  ] as const)('#%s', (name, url, method, args, body) => {
    describe('happy path', () => {
      it('answers with what the files service read', async () => {
        // Act
        const response = await get(url);

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(method()).mock.calls,
        }).toEqual({
          status: 200,
          body,
          calls: [args],
        });
      });
    });

    describe('error handling', () => {
      it.each([
        [new InvalidPathFailure('../x'), 400, { name: 'InvalidPathFailure', path: '../x' }],
        [
          new FileNotReadableFailure('locked'),
          403,
          { name: 'FileNotReadableFailure', path: 'locked' },
        ],
        [new FileNotFoundFailure('nope'), 404, { name: 'FileNotFoundFailure', path: 'nope' }],
        [
          new WorkspaceNotFoundFailure('task-9'),
          404,
          { name: 'WorkspaceNotFoundFailure', workspaceId: 'task-9' },
        ],
        [new FloorNotFoundFailure('nope'), 404, { name: 'FloorNotFoundFailure', floorId: 'nope' }],
        [new TaskNotFoundFailure('nope'), 404, { name: 'TaskNotFoundFailure', taskId: 'nope' }],
        [new StorageFailure('disk'), 500, { name: 'StorageFailure', message: 'disk' }],
        [
          new WorkspaceFailure('git broke'),
          500,
          { name: 'WorkspaceFailure', message: 'git broke' },
        ],
      ])('answers %s with its status and view', async (failure, status, view) => {
        // Arrange: a task's files are read through the review desk, the rest through the files service.
        Object.assign(name === 'taskFiles' ? review : files, {
          [name]: vi.fn().mockResolvedValue(Fail(failure)),
        });

        // Act
        const response = await get(url);

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({ status, body: view });
      });
    });
  });

  describe('#raw', () => {
    describe('happy path', () => {
      it('sends a raw file as it is, never sniffed, part of it when asked', async () => {
        // Act
        const whole = await get('/api/raw/token/floor-1/floor/README.md');
        const part = await get('/api/raw/token/floor-1/floor/README.md').set('range', 'bytes=2-7');

        // Assert
        expect({
          whole: [
            whole.status,
            whole.text,
            whole.headers['x-content-type-options'],
            whole.headers['content-security-policy'],
          ],
          part: [part.status, part.text],
          calls: vi.mocked(files.raw).mock.calls[0],
        }).toEqual({
          whole: [200, '# Orders\n', 'nosniff', RAW_SANDBOX],
          part: [206, 'Orders'],
          calls: ['floor-1', 'floor', 'README.md'],
        });
      });

      it('sends dotfiles like any other file', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/.env.example');

        // Assert
        expect([response.status, Buffer.from(response.body).toString()]).toEqual([200, 'KEY=']);
      });

      it('sends a web page sandboxed, apart from the office, with stores for what the sandbox takes away', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/index.html');

        // Assert
        expect({
          type: response.headers['content-type'],
          csp: response.headers['content-security-policy'],
          nosniff: response.headers['x-content-type-options'],
          body: response.text,
        }).toEqual({
          type: 'text/html; charset=utf-8',
          csp: RAW_SANDBOX,
          nosniff: 'nosniff',
          body: `${STORAGE_FALLBACK}<h1>Hi</h1>`,
        });
      });

      it('sandboxes a file a browser could run scripts in, without touching it, and downloads it', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/logo.svg');

        // Assert
        expect({
          csp: response.headers['content-security-policy'],
          disposition: response.headers['content-disposition'],
          body: response.body.toString(),
        }).toEqual({
          csp: RAW_SANDBOX,
          disposition: 'attachment; filename=logo.svg',
          body: '<svg/>',
        });
      });

      it.each([
        ['page.shtml', 'text/html; charset=utf-8'],
        ['page.xht', 'application/xhtml+xml'],
        ['data.xml', 'application/xml'],
        ['NOEXT', 'application/octet-stream'],
        ['thing.zzz', 'application/octet-stream'],
      ])('sandboxes %s, never sniffed, and sends it as a download', async (name, type) => {
        // Act
        const response = await get(`/api/raw/token/floor-1/floor/${name}`);

        // Assert
        expect({
          type: response.headers['content-type'],
          csp: response.headers['content-security-policy'],
          nosniff: response.headers['x-content-type-options'],
          disposition: response.headers['content-disposition'],
        }).toEqual({
          type,
          csp: RAW_SANDBOX,
          nosniff: 'nosniff',
          disposition: `attachment; filename=${name}`,
        });
      });

      it('sandboxes a web page with an odd-case extension, shown inline', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/PAGE.HTML');

        // Assert
        expect({
          csp: response.headers['content-security-policy'],
          disposition: response.headers['content-disposition'],
          body: response.text,
        }).toEqual({ csp: RAW_SANDBOX, disposition: undefined, body: `${STORAGE_FALLBACK}x` });
      });

      it.each(['pic.png', 'notes.txt', 'README.md'])(
        'shows %s inline, still sandboxed',
        async (name) => {
          // Act
          const response = await get(`/api/raw/token/floor-1/floor/${name}`);

          // Assert
          expect({
            csp: response.headers['content-security-policy'],
            disposition: response.headers['content-disposition'],
          }).toEqual({ csp: RAW_SANDBOX, disposition: undefined });
        },
      );

      it('shows a PDF inline, never sniffed; a browser draws no PDF inside a sandbox', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/doc.pdf');

        // Assert
        expect({
          type: response.headers['content-type'],
          csp: response.headers['content-security-policy'],
          nosniff: response.headers['x-content-type-options'],
          disposition: response.headers['content-disposition'],
        }).toEqual({
          type: 'application/pdf',
          csp: undefined,
          nosniff: 'nosniff',
          disposition: undefined,
        });
      });

      it('reads a file in a folder, its path in many segments', async () => {
        // Act
        await get('/api/raw/token/floor-1/floor/docs/guide/a%20b.md');

        // Assert
        expect(vi.mocked(files.raw).mock.calls[0]).toEqual([
          'floor-1',
          'floor',
          'docs/guide/a b.md',
        ]);
      });
    });

    describe('error handling', () => {
      it('answers why the file cannot be sent', async () => {
        // Arrange
        vi.mocked(files.raw).mockResolvedValue(Fail(new FileNotFoundFailure('nope.md')));

        // Act
        const response = await get('/api/raw/token/floor-1/floor/nope.md');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 404,
          body: { name: 'FileNotFoundFailure', path: 'nope.md' },
        });
      });

      it('answers not found when the file went before it could be sent', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/gone.md');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 404,
          body: { name: 'NotFoundFailure' },
        });
      });

      it('asks for the workspace’s top when the address names no file', async () => {
        // Act
        await get('/api/raw/token/floor-1/floor/');

        // Assert
        expect(vi.mocked(files.raw).mock.calls[0]).toEqual(['floor-1', 'floor', '']);
      });
    });
  });
});
