import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { FileNotFoundFailure } from '../../../domain/models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../../domain/models/FileNotReadableFailure';
import type { RawFile } from '../../../domain/models/Files';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidPathFailure } from '../../../domain/models/InvalidPathFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import { WorkspaceFailure } from '../../../domain/models/WorkspaceFailure';
import { WorkspaceNotFoundFailure } from '../../../domain/models/WorkspaceNotFoundFailure';
import { RawToken } from '../../../domain/ports/RawToken';
import { FilesService } from '../../../domain/services/files-service/FilesService';
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { FileBrowsingController } from './file-browsing.controller';
import {
  MAX_PAGE_BYTES,
  RAW_SANDBOX,
  STORAGE_FALLBACK,
  WEB_PAGE_POLICY,
} from './file-browsing.mappers';

/** Tokens that name their workspace, and the one `token` that opens every file. */
class FakeRawToken extends RawToken {
  tokenFor(floorId: string, workspaceId: string): string {
    return `raw-${floorId}-${workspaceId}`;
  }

  accepts(token: string, floorId: string, workspaceId: string): boolean {
    return token === 'token' || token === this.tokenFor(floorId, workspaceId);
  }
}

describe('FileBrowsingController', () => {
  let app: INestApplication;
  let files: FilesService;
  let review: ReviewDesk;
  let folder: string;
  let closed: string[];

  /** What the files service hands over: the file as it is in the folder, opened once, in memory. */
  const opened = async (path: string): Promise<Result<RawFile, FileNotFoundFailure>> => {
    const bytes = await readFile(join(folder, path)).catch(() => undefined);
    if (!bytes) return Fail(new FileNotFoundFailure(path));
    return Ok({
      path,
      size: bytes.length,
      modifiedAt: new Date('2026-01-02T03:04:05.000Z'),
      read: (start, end) => Readable.from([bytes.subarray(start, end + 1)]),
      close: () => {
        closed.push(path);
        return Promise.resolve();
      },
    });
  };

  const get = (url: string) => request(app.getHttpServer()).get(url);

  beforeEach(async () => {
    closed = [];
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
      raw: vi.fn((_floorId: string, _workspaceId: string, path: string) => opened(path)),
    });
    review = mock<ReviewDesk>({
      taskFiles: vi.fn().mockResolvedValue(Ok({ workspaceId: 'floor' })),
    });
    app = await communicationTestingApp({
      controllers: [FileBrowsingController],
      providers: [
        { provide: FilesService, useValue: files },
        { provide: ReviewDesk, useValue: review },
        {
          provide: RawToken,
          useValue: new FakeRawToken(),
        },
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

  describe('#rawToken', () => {
    describe('happy path', () => {
      it('tells the console the token raw files carry in their address', async () => {
        // Act
        const response = await get('/api/raw-token?floorId=floor-1&workspaceId=floor');

        // Assert
        expect([response.status, response.body]).toEqual([200, { token: 'raw-floor-1-floor' }]);
      });
    });

    describe('unhappy path', () => {
      it.each([
        [
          'a workspace the floor does not have',
          '/api/raw-token?floorId=floor-1&workspaceId=nope',
          404,
        ],
        ['no workspace', '/api/raw-token?floorId=floor-1', 400],
        ['no floor', '/api/raw-token?workspaceId=floor', 400],
      ])('gives no token for %s', async (_name, url, status) => {
        // Act
        const response = await get(url);

        // Assert
        expect([response.status, response.body.token]).toEqual([status, undefined]);
      });

      it('gives no token for a floor that is not there', async () => {
        // Arrange
        vi.mocked(files.workspaces).mockResolvedValue(Fail(new FloorNotFoundFailure('floor-9')));

        // Act
        const response = await get('/api/raw-token?floorId=floor-9&workspaceId=floor');

        // Assert
        expect([response.status, response.body.token]).toEqual([404, undefined]);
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

      it('sends the web page policy exactly: the sandbox, then nothing from the web but the same office and data', () => {
        // Assert
        expect(WEB_PAGE_POLICY).toBe(
          `${RAW_SANDBOX}; default-src 'none'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self' data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`,
        );
      });

      it.each([
        ['index.html', WEB_PAGE_POLICY],
        ['PAGE.HTML', WEB_PAGE_POLICY],
        ['logo.svg', RAW_SANDBOX],
        ['page.shtml', RAW_SANDBOX],
        ['pic.png', RAW_SANDBOX],
        ['README.md', RAW_SANDBOX],
        ['doc.pdf', undefined],
      ])('sends %s with the policy %s', async (name, policy) => {
        // Act
        const response = await get(`/api/raw/token/floor-1/floor/${name}`);

        // Assert
        expect(response.headers['content-security-policy']).toBe(policy);
      });

      it.each([
        ['a web page', 'index.html', WEB_PAGE_POLICY],
        ['a text file', 'README.md', RAW_SANDBOX],
        ['a PDF', 'doc.pdf', undefined],
      ])('keeps the headers of %s on HEAD', async (_what, name, policy) => {
        // Act
        const response = await request(app.getHttpServer()).head(
          `/api/raw/token/floor-1/floor/${name}`,
        );

        // Assert
        expect({
          status: response.status,
          csp: response.headers['content-security-policy'],
          nosniff: response.headers['x-content-type-options'],
        }).toEqual({ status: 200, csp: policy, nosniff: 'nosniff' });
      });

      it('keeps the headers on a range answer and on a not-modified answer', async () => {
        // Arrange
        const first = await get('/api/raw/token/floor-1/floor/index.html');
        const etag = first.headers.etag;

        // Act
        const part = await get('/api/raw/token/floor-1/floor/pic.png').set('range', 'bytes=0-0');
        const again = await get('/api/raw/token/floor-1/floor/index.html').set(
          'if-none-match',
          etag ?? '',
        );

        // Assert
        expect({
          part: [part.status, part.headers['content-security-policy']],
          again: [again.status, again.headers['content-security-policy']],
        }).toEqual({
          part: [206, RAW_SANDBOX],
          again: [304, WEB_PAGE_POLICY],
        });
      });

      it('sends dotfiles like any other file', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/.env.example');

        // Assert
        expect([response.status, Buffer.from(response.body).toString()]).toEqual([200, 'KEY=']);
      });

      it.each([
        ['bytes=2-7', 'Orders', 'bytes 2-7/9'],
        ['bytes=2-', 'Orders\n', 'bytes 2-8/9'],
        ['bytes=-3', 'rs\n', 'bytes 6-8/9'],
        ['bytes=7-99', 's\n', 'bytes 7-8/9'],
      ])('sends only the bytes %s asks for', async (range, body, contentRange) => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/README.md').set('range', range);

        // Assert
        expect([response.status, response.text, response.headers['content-range']]).toEqual([
          206,
          body,
          contentRange,
        ]);
      });

      it.each(['bytes=0-1,4-5', 'items=1-2', 'bytes=5-2', 'bytes=-'])(
        'sends the whole file when it does not understand %s',
        async (range) => {
          // Act
          const response = await get('/api/raw/token/floor-1/floor/README.md').set('range', range);

          // Assert
          expect([response.status, response.text]).toEqual([200, '# Orders\n']);
        },
      );

      it.each(['bytes=9-', 'bytes=-0'])('says %s is out of the file', async (range) => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/README.md').set('range', range);

        // Assert
        expect([response.status, response.headers['content-range'], response.text]).toEqual([
          416,
          'bytes */9',
          '',
        ]);
      });

      it('keeps a range for the file it was asked of by its date, and sends the whole of one that changed', async () => {
        // Arrange
        const { 'last-modified': modified } = (await get('/api/raw/token/floor-1/floor/README.md'))
          .headers;

        // Act
        const same = await get('/api/raw/token/floor-1/floor/README.md')
          .set('range', 'bytes=2-7')
          .set('if-range', modified ?? '');
        const changed = await get('/api/raw/token/floor-1/floor/README.md')
          .set('range', 'bytes=2-7')
          .set('if-range', 'Thu, 01 Jan 2026 00:00:00 GMT');

        // Assert
        expect([same.status, same.text, changed.status, changed.text]).toEqual([
          206,
          'Orders',
          200,
          '# Orders\n',
        ]);
      });

      it('sends the whole file when If-Range names its weak ETag, which cannot resume a range', async () => {
        // Arrange
        const { etag } = (await get('/api/raw/token/floor-1/floor/README.md')).headers;

        // Act
        const response = await get('/api/raw/token/floor-1/floor/README.md')
          .set('range', 'bytes=2-7')
          .set('if-range', etag ?? '');

        // Assert
        expect([response.status, response.text]).toEqual([200, '# Orders\n']);
      });

      it('sends a web page over the limit as a download, not as a page held in memory', async () => {
        // Arrange
        await writeFile(join(folder, 'big.html'), '');
        await truncate(join(folder, 'big.html'), MAX_PAGE_BYTES + 1);

        // Act
        const response = await get('/api/raw/token/floor-1/floor/big.html').set(
          'range',
          'bytes=0-3',
        );

        // Assert
        expect({
          status: response.status,
          csp: response.headers['content-security-policy'],
          disposition: response.headers['content-disposition'],
        }).toEqual({
          status: 206,
          csp: RAW_SANDBOX,
          disposition: 'attachment; filename=big.html',
        });
      });

      it('answers HEAD with the headers of the file and no body', async () => {
        // Act
        const response = await request(app.getHttpServer()).head(
          '/api/raw/token/floor-1/floor/README.md',
        );

        // Assert
        expect({
          status: response.status,
          length: response.headers['content-length'],
          ranges: response.headers['accept-ranges'],
          modified: response.headers['last-modified'],
          type: response.headers['content-type'],
          body: response.text,
        }).toEqual({
          status: 200,
          length: '9',
          ranges: 'bytes',
          modified: 'Fri, 02 Jan 2026 03:04:05 GMT',
          type: 'text/markdown; charset=utf-8',
          body: undefined,
        });
      });

      it('sends an empty file, and a page with nothing in it, with nothing to read', async () => {
        // Arrange
        await writeFile(join(folder, 'empty.txt'), '');
        await writeFile(join(folder, 'empty.html'), '');

        // Act
        const whole = await get('/api/raw/token/floor-1/floor/empty.txt');
        const part = await get('/api/raw/token/floor-1/floor/empty.txt').set('range', 'bytes=0-');
        const page = await get('/api/raw/token/floor-1/floor/empty.html');

        // Assert
        expect([whole.status, whole.text, part.status, page.status, page.text]).toEqual([
          200,
          '',
          416,
          200,
          STORAGE_FALLBACK,
        ]);
      });

      it.each([
        ['a whole file', 'README.md', {}],
        ['a part', 'README.md', { range: 'bytes=0-1' }],
        ['a web page', 'index.html', {}],
        ['a file the browser already has', 'README.md', { 'if-none-match': '*' }],
        ['a range out of the file', 'README.md', { range: 'bytes=99-' }],
      ])('closes the file it opened after sending %s', async (_what, name, headers) => {
        // Act
        await get(`/api/raw/token/floor-1/floor/${name}`).set(headers);

        // Assert
        expect(closed).toEqual([name]);
      });

      it('ends the answer where it is, and closes the file, when the file fails to read', async () => {
        // Arrange
        vi.mocked(files.raw).mockResolvedValue(
          Ok({
            path: 'README.md',
            size: 9,
            modifiedAt: new Date('2026-01-02T03:04:05.000Z'),
            // biome-ignore lint/correctness/useYield: a file that fails before it gives a byte
            read: async function* () {
              throw new Error('disk gone');
            },
            close: () => {
              closed.push('README.md');
              return Promise.resolve();
            },
          }),
        );

        // Act
        const response = await get('/api/raw/token/floor-1/floor/README.md').then(
          (answer) => answer.status,
          () => 'ended',
        );

        // Assert
        expect([response, closed]).toEqual(['ended', ['README.md']]);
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
          csp: WEB_PAGE_POLICY,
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
        }).toEqual({ csp: WEB_PAGE_POLICY, disposition: undefined, body: `${STORAGE_FALLBACK}x` });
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

      it('refuses a file whose token is not the one of the floor and workspace in its path', async () => {
        // Act
        const response = await get('/api/raw/raw-floor-2-floor/floor-1/floor/README.md');

        // Assert
        expect([response.status, vi.mocked(files.raw).mock.calls.length]).toEqual([401, 0]);
      });

      it.each([
        '.git/config',
        '.GIT/config',
        'site/.Git/HEAD',
        'a/b/.git',
        '.git%5Cconfig',
        '.git./config',
        '.git%20/config',
        'a/.GIT.%20/x',
        'a/.git%2Fconfig',
      ])('refuses %s, a repository’s own folder', async (path) => {
        // Act
        const response = await get(`/api/raw/token/floor-1/floor/${path}`);

        // Assert
        expect([response.status, vi.mocked(files.raw).mock.calls.length]).toEqual([403, 0]);
      });

      it('still sends a file whose name only starts like the repository’s folder', async () => {
        // Act
        const response = await get('/api/raw/token/floor-1/floor/.env.example');

        // Assert
        expect(response.status).toBe(200);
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
