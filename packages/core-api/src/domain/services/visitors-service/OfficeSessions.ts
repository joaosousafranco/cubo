import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** The sessions the office started: its tasks' and its chats'. */
@Injectable()
export class OfficeSessions {
  constructor(
    private readonly tasks: TaskJournal,
    private readonly chats: FloorChats,
  ) {}

  owned(): ReadonlySet<string> {
    return new Set(
      [...this.tasks.all(), ...this.chats.list()].flatMap((each) =>
        each.sessionId ? [each.sessionId] : [],
      ),
    );
  }
}
