import type { FloorChat } from '../../domain/models/FloorChat';
import { Repository } from '../../domain/ports/Repository';

/** The read-only chats about a floor. */
export abstract class FloorChatsRepository extends Repository<FloorChat> {}
