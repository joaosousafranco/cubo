import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ConnectorSecret } from '../../domain/services/connectors-service/ConnectorsService';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { ConnectorSecretsRepository } from './ConnectorSecretsRepository';

/** The connectors' sign-ins, kept apart from the connectors. */
@Injectable()
export class JsonConnectorSecretsRepository
  extends JsonFileRepository<ConnectorSecret>
  implements ConnectorSecretsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('connector-secrets.json'));
  }
}
