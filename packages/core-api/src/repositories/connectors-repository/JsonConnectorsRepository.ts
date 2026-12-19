import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Connector } from '../../domain/models/Connector';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { ConnectorsRepository } from './ConnectorsRepository';

/** The connectors to outside services. */
@Injectable()
export class JsonConnectorsRepository
  extends JsonFileRepository<Connector>
  implements ConnectorsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('connectors.json'));
  }
}
