import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import type { Connector } from '../../../domain/models/Connector';
import { ConnectorCallFailure } from '../../../domain/models/ConnectorCallFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { ConnectorsService } from '../../../domain/services/connectors-service/ConnectorsService';
import { ConnectorTools } from './ConnectorTools';

const TRACKER: Connector = {
  id: 'c-1',
  name: 'Tracker',
  kind: 'openapi',
  address: 'https://tracker.example.com/openapi.json',
  signIn: { kind: 'bearer' },
  writes: 'off',
  operations: [
    { name: 'listIssues', description: 'Lists issues', write: false },
    { name: 'createIssue', description: '', write: true },
  ],
  createdAt: '2026-12-12T10:00:00.000Z',
};

function tools(service: Partial<ConnectorsService>) {
  const [list, call] = new ConnectorTools(mock<ConnectorsService>(service)).tools();
  return { list: list!, call: call! };
}

describe('ConnectorTools', () => {
  it('lists the connections a person may use, with what each can do', async () => {
    // Arrange
    const { list } = tools({
      usable: async () =>
        Ok([
          TRACKER,
          { ...TRACKER, name: 'Notes', kind: 'mcpStdio', writes: 'ask', operations: [] },
        ]),
      call: async () => Ok(''),
    });

    // Act
    const reply = await list.call({ taskId: 'task-1' }, {});

    // Assert
    expect(reply).toEqual({
      text: [
        '## Tracker (REST API; changes refused)',
        '- listIssues (reads): Lists issues',
        '- createIssue (changes something)',
        '',
        '## Notes (MCP server; changes wait for the user’s OK)',
        '- nothing found yet',
      ].join('\n'),
      isError: false,
    });
  });

  it('says when there is nothing to use, or the connections cannot be read', async () => {
    // Arrange
    const none = tools({ usable: async () => Ok([]), call: async () => Ok('') });
    const broken = tools({
      usable: async () => Fail(new StorageFailure('disk')),
      call: async () => Ok(''),
    });

    // Act
    const replies = [
      await none.list.call({ taskId: 'task-1' }, {}),
      await broken.list.call({ taskId: 'task-1' }, {}),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'There are no connections you may use.', isError: false },
      { text: 'The office could not read its connections.', isError: true },
    ]);
  });

  it('calls an operation for the person, and says why when it could not', async () => {
    // Arrange
    const seen: unknown[] = [];
    const answering = tools({
      usable: async () => Ok([]),
      call: async (taskId, connection, operation, input) => {
        seen.push({ taskId, connection, operation, input });
        return Ok('[]');
      },
    });
    const refusing = tools({
      usable: async () => Ok([]),
      call: async () => Fail(new ConnectorCallFailure('Writes are off.')),
    });
    const broken = tools({
      usable: async () => Ok([]),
      call: async () => Fail(new StorageFailure('disk')),
    });

    // Act
    const replies = [
      await answering.call.call(
        { taskId: 'task-1' },
        { connection: 'Tracker', operation: 'listIssues' },
      ),
      await answering.call.call(
        { taskId: 'task-1' },
        { connection: 'Tracker', operation: 'listIssues', input: { query: { a: 1 } } },
      ),
      await refusing.call.call(
        { taskId: 'task-1' },
        { connection: 'Tracker', operation: 'createIssue' },
      ),
      await broken.call.call(
        { taskId: 'task-1' },
        { connection: 'Tracker', operation: 'createIssue' },
      ),
    ];

    // Assert
    expect({ replies, seen }).toEqual({
      replies: [
        { text: '[]', isError: false },
        { text: '[]', isError: false },
        { text: 'Writes are off.', isError: true },
        { text: 'The office could not read its connections.', isError: true },
      ],
      seen: [
        { taskId: 'task-1', connection: 'Tracker', operation: 'listIssues', input: {} },
        {
          taskId: 'task-1',
          connection: 'Tracker',
          operation: 'listIssues',
          input: { query: { a: 1 } },
        },
      ],
    });
  });
});
