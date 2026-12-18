import type { FolderListing } from '@cubo/contract/contract/Folders';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { SafeQuery } from '@jsfsi-core/ts-nestjs';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
} from '@nestjs/common';

import { FolderExistsFailure } from '../../../domain/models/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../../domain/models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../../domain/models/FolderNotReadableFailure';
import { FolderNotWritableFailure } from '../../../domain/models/FolderNotWritableFailure';
import { InvalidFolderNameFailure } from '../../../domain/models/InvalidFolderNameFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderBrowser } from '../../../domain/ports/FolderBrowser';
import { failureView } from '../commands/commands.mappers';
import { FolderQuery } from './models/folder-query.model';
import { NewFolderRequest } from './models/new-folder-request.model';

/** The folder picker: the person's own folders, to open a floor in or make a new one for it. */
@Controller('api/folders')
export class FoldersController {
  constructor(private readonly folders: FolderBrowser) {}

  @Get()
  async list(@SafeQuery(FolderQuery) { path }: FolderQuery): Promise<FolderListing> {
    const [listing, failure] = await this.folders.list(path);
    if (isFailure(FolderNotFoundFailure)(failure))
      throw new NotFoundException(failureView(failure));
    if (isFailure(FolderNotReadableFailure)(failure))
      throw new NotFoundException(failureView(failure));
    return listing;
  }

  /**
   * The body is checked here rather than with `SafeBody`: the console reads a wrong one as `InvalidRequestFailure`, and
   * `SafeBody`'s 400 carries another body.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  async create(@Body() body: unknown): Promise<FolderListing> {
    const parsed = NewFolderRequest.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ name: 'InvalidRequestFailure' });
    const [listing, failure] = await this.folders.create(parsed.data.path, parsed.data.name);
    if (isFailure(FolderNotFoundFailure)(failure))
      throw new NotFoundException(failureView(failure));
    if (isFailure(FolderExistsFailure)(failure)) throw new ConflictException(failureView(failure));
    if (isFailure(FolderNotReadableFailure)(failure))
      throw new BadRequestException(failureView(failure));
    if (isFailure(FolderNotWritableFailure)(failure))
      throw new BadRequestException(failureView(failure));
    if (isFailure(InvalidFolderNameFailure)(failure))
      throw new BadRequestException(failureView(failure));
    return listing;
  }
}
