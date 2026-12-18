import { Repository } from '../../domain/ports/Repository';
import type { ConnectorSecret } from '../../domain/services/connectors-service/ConnectorsService';

/** The connectors' sign-ins, kept apart from the connectors. */
export abstract class ConnectorSecretsRepository extends Repository<ConnectorSecret> {}
