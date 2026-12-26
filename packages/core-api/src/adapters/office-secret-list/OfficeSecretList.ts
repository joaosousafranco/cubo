import { Injectable } from '@nestjs/common';
import type { OfficeSecrets } from '../../domain/ports/OfficeSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorSecretsRepository } from '../../repositories/connector-secrets-repository/ConnectorSecretsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../access-token-file/AccessTokenFile';

/** The office's own secrets: its access token and what its connections are signed in with. */
@Injectable()
export class OfficeSecretList implements OfficeSecrets {
  constructor(
    private readonly tokenFile: AccessTokenFile,
    private readonly connectorSecrets: ConnectorSecretsRepository,
  ) {}

  async list(): Promise<readonly string[]> {
    const [signIns] = await this.connectorSecrets.list();
    return [await this.tokenFile.token(), ...(signIns ?? []).map((signIn) => signIn.value)];
  }
}
