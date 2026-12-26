import { basename, extname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { SafeParams, SafeQuery } from '@jsfsi-core/ts-nestjs';
import { Controller, Get, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FileNotReadableFailure } from '../../../domain/models/FileNotReadableFailure';
import type {
  FileChange,
  FileContent,
  FileDiff,
  Listing,
  RawFile,
  TaskArtifacts,
  Workspace,
} from '../../../domain/models/Files';
import { WorkspaceNotFoundFailure } from '../../../domain/models/WorkspaceNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RawToken } from '../../../domain/ports/RawToken';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FilesService, type FoundFiles } from '../../../domain/services/files-service/FilesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { FloorParams, TaskParams, WorkspaceParams } from '../id-params.schema';
import {
  byteRange,
  filesException,
  INLINE_RAW,
  MAX_PAGE_BYTES,
  RAW_SANDBOX,
  rawEtag,
  UNSANDBOXED_RAW,
  WEB_PAGE,
  WEB_PAGE_POLICY,
  withStorageFallback,
} from './file-browsing.mappers';
import { FindQuery } from './models/find-query.model';
import { PathQuery } from './models/path-query.model';
import { RawFileParams } from './models/raw-file-params.model';
import { RawTokenQuery } from './models/raw-token-query.model';

/** What the files pane reads: a floor's workspaces and their files, a task's changes, and raw files to open. */
@Controller('api')
export class FileBrowsingController {
  constructor(
    private readonly files: FilesService,
    private readonly review: ReviewDesk,
    private readonly rawFileToken: RawToken,
  ) {}

  @Get('floors/:floorId/workspaces')
  async workspaces(
    @SafeParams(FloorParams) { floorId }: FloorParams,
  ): Promise<readonly Workspace[]> {
    const [workspaces, failure] = await this.files.workspaces(floorId);
    if (failure) throw filesException(failure);
    return workspaces;
  }

  @Get('floors/:floorId/find')
  async find(
    @SafeParams(FloorParams) { floorId }: FloorParams,
    @SafeQuery(FindQuery) { q }: FindQuery,
  ): Promise<FoundFiles> {
    const [found, failure] = await this.files.find(floorId, q);
    if (failure) throw filesException(failure);
    return found;
  }

  @Get('floors/:floorId/workspaces/:workspaceId/list')
  async list(
    @SafeParams(WorkspaceParams) { floorId, workspaceId }: WorkspaceParams,
    @SafeQuery(PathQuery) { path }: PathQuery,
  ): Promise<Listing> {
    const [listing, failure] = await this.files.list(floorId, workspaceId, path);
    if (failure) throw filesException(failure);
    return listing;
  }

  @Get('floors/:floorId/workspaces/:workspaceId/read')
  async read(
    @SafeParams(WorkspaceParams) { floorId, workspaceId }: WorkspaceParams,
    @SafeQuery(PathQuery) { path }: PathQuery,
  ): Promise<FileContent> {
    const [content, failure] = await this.files.read(floorId, workspaceId, path);
    if (failure) throw filesException(failure);
    return content;
  }

  @Get('floors/:floorId/workspaces/:workspaceId/changes')
  async changes(
    @SafeParams(WorkspaceParams) { floorId, workspaceId }: WorkspaceParams,
  ): Promise<readonly FileChange[]> {
    const [changes, failure] = await this.files.changes(floorId, workspaceId);
    if (failure) throw filesException(failure);
    return changes;
  }

  @Get('floors/:floorId/workspaces/:workspaceId/diff')
  async diff(
    @SafeParams(WorkspaceParams) { floorId, workspaceId }: WorkspaceParams,
    @SafeQuery(PathQuery) { path }: PathQuery,
  ): Promise<FileDiff> {
    const [diff, failure] = await this.files.diff(floorId, workspaceId, path);
    if (failure) throw filesException(failure);
    return diff;
  }

  @Get('tasks/:taskId/files')
  async taskFiles(@SafeParams(TaskParams) { taskId }: TaskParams): Promise<TaskArtifacts> {
    // Review reads a task's files each time it opens: the review desk reads its note of uncommitted files again with them.
    const [artifacts, failure] = await this.review.taskFiles(taskId);
    if (failure) throw filesException(failure);
    return artifacts;
  }

  @Get('tasks/:taskId/diff')
  async taskDiff(
    @SafeParams(TaskParams) { taskId }: TaskParams,
    @SafeQuery(PathQuery) { path }: PathQuery,
  ): Promise<FileDiff> {
    const [diff, failure] = await this.files.taskDiff(taskId, path);
    if (failure) throw filesException(failure);
    return diff;
  }

  /**
   * The token raw files of one workspace carry in their address: only a request with the office's token reads it, and
   * only for a workspace the floor has.
   */
  @Get('raw-token')
  async rawToken(
    @SafeQuery(RawTokenQuery) { floorId, workspaceId }: RawTokenQuery,
  ): Promise<{ token: string }> {
    const [workspaces, failure] = await this.files.workspaces(floorId);
    if (failure) throw filesException(failure);
    if (!workspaces.some((workspace) => workspace.id === workspaceId))
      throw filesException(new WorkspaceNotFoundFailure(workspaceId));
    return { token: this.rawFileToken.tokenFor(floorId, workspaceId) };
  }

  /**
   * A file as it is on disk, never guessed at (`nosniff`). Every file is sandboxed apart from the office (PDFs aside), so
   * nothing in it runs at the office's origin; one that is not a picture, text, PDF, sound, video or web page is sent as a
   * download. Nothing under a `.git` folder is sent. A web page also gets stores for what the sandbox takes away. Dotfiles are files like any other here.
   * The file is opened once and everything sent comes from what was opened, so the path is never looked up a second time.
   */
  @Get('raw/:token/:floorId/:workspaceId/{*path}')
  async raw(
    @SafeParams(RawFileParams) { token, floorId, workspaceId, path }: RawFileParams,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // The request guard has judged the address already; the router's own reading of it is checked again here.
    if (!this.rawFileToken.accepts(token, floorId, workspaceId))
      throw new UnauthorizedException({ name: 'UnauthorizedFailure' });
    // A repository's own folder is not a file to show.
    if (
      path.split(/[/\\]/).some((segment) => segment.replace(/[. ]+$/, '').toLowerCase() === '.git')
    )
      throw filesException(new FileNotReadableFailure(path));
    const [file, failure] = await this.files.raw(floorId, workspaceId, path);
    if (failure) throw filesException(failure);
    try {
      response.setHeader('X-Content-Type-Options', 'nosniff');
      const asPage = WEB_PAGE.test(file.path) && file.size <= MAX_PAGE_BYTES;
      if (asPage) response.setHeader('Content-Security-Policy', WEB_PAGE_POLICY);
      else if (!UNSANDBOXED_RAW.test(file.path))
        response.setHeader('Content-Security-Policy', RAW_SANDBOX);
      // A page too big to hold in memory to add its stores is a download, streamed, and never a page.
      if (!INLINE_RAW.test(file.path) || (WEB_PAGE.test(file.path) && !asPage))
        response.attachment(basename(file.path));
      if (asPage) {
        const page = await this.page(file);
        response.type('text/html; charset=utf-8').send(withStorageFallback(page));
        return;
      }
      await this.send(request, response, file);
    } finally {
      await file.close();
    }
  }

  /** The opened file, whole or the one range asked for, with the validators that let a browser keep and resume it. */
  private async send(request: Request, response: Response, file: RawFile): Promise<void> {
    const etag = rawEtag(file);
    const modified = file.modifiedAt.toUTCString();
    response.type(extname(file.path));
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('ETag', etag);
    response.setHeader('Last-Modified', modified);
    if (request.fresh) {
      response.status(304).end();
      return;
    }
    // A range holds only for the file it was asked of: one that changed since is sent whole. The condition is the date, as
    // a validator that is weak (ours) is never enough to resume a range.
    const condition = request.headers['if-range'];
    const asked =
      condition === undefined || condition === modified
        ? byteRange(request.headers.range, file.size)
        : undefined;
    if (asked === 'unsatisfiable') {
      response.status(416).setHeader('Content-Range', `bytes */${file.size}`);
      response.end();
      return;
    }
    const start = asked?.start ?? 0;
    const end = asked?.end ?? file.size - 1;
    if (asked) {
      response.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${file.size}`);
    }
    response.setHeader('Content-Length', file.size === 0 ? 0 : end - start + 1);
    if (request.method === 'HEAD' || file.size === 0) {
      response.end();
      return;
    }
    // A reader that went away, or a file that fails to read half way, ends the answer where it is.
    await pipeline(Readable.from(file.read(start, end)), response).catch(() => undefined);
  }

  private async page(file: RawFile): Promise<Buffer> {
    const chunks: Uint8Array[] = [];
    if (file.size > 0) for await (const chunk of file.read(0, file.size - 1)) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
}
