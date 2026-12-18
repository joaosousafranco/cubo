import type { Connector } from '../../domain/models/Connector';
import { Repository } from '../../domain/ports/Repository';

/** The connectors to outside services. */
export abstract class ConnectorsRepository extends Repository<Connector> {}
