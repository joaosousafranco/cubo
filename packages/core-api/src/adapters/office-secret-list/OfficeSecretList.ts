import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { OfficeSecrets } from '../../domain/ports/OfficeSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProposalKey } from '../../domain/ports/ProposalKey';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorSecretsRepository } from '../../repositories/connector-secrets-repository/ConnectorSecretsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../access-token-file/AccessTokenFile';

/** The office's own secrets: its access token, the key of its tool proposals and what its connections are signed in with. */
@Injectable()
export class OfficeSecretList implements OfficeSecrets {
  constructor(
    private readonly tokenFile: AccessTokenFile,
    private readonly connectorSecrets: ConnectorSecretsRepository,
    private readonly proposalKey: ProposalKey,
  ) {}

  async list(): Promise<Result<readonly string[], StorageFailure>> {
    const [signIns, failure] = await this.connectorSecrets.list();
    if (failure) return Fail(failure);
    // No key means no plan was sealed with one, so there is none to hide: the other secrets are still listed.
    const [key] = this.proposalKey.key();
    return Ok([
      await this.tokenFile.token(),
      ...(key === undefined ? [] : [key]),
      ...signIns.map((signIn) => signIn.value),
    ]);
  }
}
