import { join } from 'node:path';

import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../office-configuration.service';

/** The folder the office keeps everything in, and the paths of what it keeps there. */
@Injectable()
export class OfficeDataFolder {
  readonly root: string;

  constructor(configService: ConfigService) {
    this.root = configService.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!.CUBO_DATA_DIR;
  }

  path(...segments: string[]): string {
    return join(this.root, ...segments);
  }

  /** Where a floor's own things are kept: everything of one floor under `floors/<floorId>`. */
  floorPath(floorId: string, ...segments: string[]): string {
    return this.path('floors', floorId, ...segments);
  }

  /** Where the things of every floor are kept, under `global`. */
  globalPath(...segments: string[]): string {
    return this.path('global', ...segments);
  }
}
