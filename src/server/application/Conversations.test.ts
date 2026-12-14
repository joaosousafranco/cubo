import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { FloorChatNotFoundFailure } from '../domain/models/floor/failures/FloorChatNotFoundFailure';
import { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import { TaskNotFoundFailure } from '../domain/models/task/failures/TaskNotFoundFailure';
import { WorkshopNotFoundFailure } from '../domain/models/workshop/failures/WorkshopNotFoundFailure';
import { Conversations } from './Conversations';

const SAID: TranscriptEntry[] = [{ kind: 'agent', id: 'e1', text: 'Hello', at: '2026-12-11T10:00:00.000Z' }];

type Read<F extends StorageFailure | TaskNotFoundFailure | FloorChatNotFoundFailure> = Result<
  readonly TranscriptEntry[],
  F
>;

function conversations(
  task: Read<TaskNotFoundFailure | StorageFailure>,
  chat: Read<FloorChatNotFoundFailure | StorageFailure>,
) {
  return new Conversations({ transcript: async () => task }, { transcript: async () => chat });
}

describe('Conversations', () => {
  it.each<
    [string, Read<TaskNotFoundFailure | StorageFailure>, Read<FloorChatNotFoundFailure | StorageFailure>, unknown]
  >([
    ['a task’s conversation', Ok(SAID), Fail(new FloorChatNotFoundFailure('x')), Ok(SAID)],
    ['a task’s that cannot be read', Fail(new StorageFailure('disk')), Ok([]), Fail(new StorageFailure('disk'))],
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
    const notChat: Read<FloorChatNotFoundFailure | StorageFailure> = Fail(new FloorChatNotFoundFailure('x'));
    const read = (workshop: Result<readonly TranscriptEntry[], WorkshopNotFoundFailure | StorageFailure>) =>
      new Conversations(
        { transcript: async () => notTask },
        { transcript: async () => notChat },
        { transcript: async () => workshop },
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
