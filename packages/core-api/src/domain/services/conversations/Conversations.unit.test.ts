import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { FloorChatNotFoundFailure } from '../../models/FloorChatNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { WorkshopNotFoundFailure } from '../../models/WorkshopNotFoundFailure';
import type { FloorChats } from '../floor-chats/FloorChats';
import type { TasksService } from '../tasks-service/TasksService';
import type { Workshops } from '../workshops/Workshops';
import { Conversations } from './Conversations';

const SAID: TranscriptEntry[] = [
  { kind: 'agent', id: 'e1', text: 'Hello', at: '2026-12-11T10:00:00.000Z' },
];

type Read<F extends StorageFailure | TaskNotFoundFailure | FloorChatNotFoundFailure> = Result<
  readonly TranscriptEntry[],
  F
>;

function conversations(
  task: Read<TaskNotFoundFailure | StorageFailure>,
  chat: Read<FloorChatNotFoundFailure | StorageFailure>,
) {
  return new Conversations(
    mock<TasksService>({ transcript: async () => task }),
    mock<FloorChats>({ transcript: async () => chat }),
    mock<Workshops>({ transcript: async () => Fail(new WorkshopNotFoundFailure('x')) }),
  );
}

describe('Conversations', () => {
  it.each<
    [
      string,
      Read<TaskNotFoundFailure | StorageFailure>,
      Read<FloorChatNotFoundFailure | StorageFailure>,
      unknown,
    ]
  >([
    ['a task’s conversation', Ok(SAID), Fail(new FloorChatNotFoundFailure('x')), Ok(SAID)],
    [
      'a task’s that cannot be read',
      Fail(new StorageFailure('disk')),
      Ok([]),
      Fail(new StorageFailure('disk')),
    ],
    ['a floor chat’s', Fail(new TaskNotFoundFailure('x')), Ok(SAID), Ok(SAID)],
    [
      'a floor chat’s that cannot be read',
      Fail(new TaskNotFoundFailure('x')),
      Fail(new StorageFailure('disk')),
      Fail(new StorageFailure('disk')),
    ],
    [
      'neither',
      Fail(new TaskNotFoundFailure('x')),
      Fail(new FloorChatNotFoundFailure('x')),
      Fail(new TaskNotFoundFailure('x')),
    ],
  ])('reads %s', async (_, task, chat, expected) => {
    // Arrange
    const reader = conversations(task, chat);

    // Act
    const result = await reader.transcript('x');

    // Assert
    expect(result).toEqual(expected);
  });

  it('reads a workshop’s conversation, and says when there is none of any kind', async () => {
    // Arrange
    const notTask: Read<TaskNotFoundFailure | StorageFailure> = Fail(new TaskNotFoundFailure('x'));
    const notChat: Read<FloorChatNotFoundFailure | StorageFailure> = Fail(
      new FloorChatNotFoundFailure('x'),
    );
    const read = (
      workshop: Result<readonly TranscriptEntry[], WorkshopNotFoundFailure | StorageFailure>,
    ) =>
      new Conversations(
        mock<TasksService>({ transcript: async () => notTask }),
        mock<FloorChats>({ transcript: async () => notChat }),
        mock<Workshops>({ transcript: async () => workshop }),
      ).transcript('x');

    // Act
    const results = [
      await read(Ok(SAID)),
      await read(Fail(new StorageFailure('disk'))),
      await read(Fail(new WorkshopNotFoundFailure('x'))),
    ];

    // Assert
    expect(results).toEqual([Ok(SAID), Fail(new StorageFailure('disk')), notTask]);
  });
});
