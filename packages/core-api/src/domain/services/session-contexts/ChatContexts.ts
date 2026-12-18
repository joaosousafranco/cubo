import { Injectable } from '@nestjs/common';

import { SessionContexts } from './SessionContexts';

/** The context of the floor chats' sessions, by chat id. */
@Injectable()
export class ChatContexts extends SessionContexts {}
