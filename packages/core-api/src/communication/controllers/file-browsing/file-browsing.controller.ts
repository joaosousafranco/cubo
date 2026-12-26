import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { SafeParams, SafeQuery } from '@jsfsi-core/ts-nestjs';
import { Controller, Get, Res, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { FileNotReadableFailure } from '../../../domain/models/FileNotReadableFailure';
import type {
  FileChange,
  FileContent,
  FileDiff,
  Listing,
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
  filesException,
  INLINE_RAW,
  RAW_SANDBOX,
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
   */
  @Get('raw/:token/:floorId/:workspaceId/{*path}')
  async raw(
    @SafeParams(RawFileParams) { token, floorId, workspaceId, path }: RawFileParams,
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
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (WEB_PAGE.test(file.path)) response.setHeader('Content-Security-Policy', WEB_PAGE_POLICY);
    else if (!UNSANDBOXED_RAW.test(file.path))
      response.setHeader('Content-Security-Policy', RAW_SANDBOX);
    if (!INLINE_RAW.test(file.path)) response.attachment(basename(file.path));
    if (WEB_PAGE.test(file.path)) {
      const page = await readFile(join(file.root, file.path));
      response.type('text/html; charset=utf-8').send(withStorageFallback(page));
      return;
    }
    response.sendFile(
      file.path,
      { root: file.root, dotfiles: 'allow', cacheControl: false },
      (error) => {
        if (error && !response.headersSent) response.status(404).json({ name: 'NotFoundFailure' });
      },
    );
  }
}
