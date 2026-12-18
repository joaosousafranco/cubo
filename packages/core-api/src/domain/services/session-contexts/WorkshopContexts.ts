import { Injectable } from '@nestjs/common';

import { SessionContexts } from './SessionContexts';

/** The context of the workshops' sessions, by workshop id. */
@Injectable()
export class WorkshopContexts extends SessionContexts {}
