import { PassThrough } from 'node:stream';

import { StdioBridge } from './StdioBridge';

async function bridged(lines: readonly string[], fetcher: typeof fetch, url = 'http://office/mcp') {
  const input = new PassThrough();
  const output = new PassThrough();
  const written: string[] = [];
  output.on('data', (chunk: Buffer) =>
    written.push(...chunk.toString().split('\n').filter(Boolean)),
  );
  const running = new StdioBridge().run({ input, output, url, token: 'key-1', fetch: fetcher });
  for (const line of lines) input.write(`${line}\n`);
  input.end();
  await running;
  return written.map((line) => JSON.parse(line));
}

const call = (id: number) =>
  JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name: 'who_am_i', arguments: {} },
  });

describe('StdioBridge', () => {
  it('carries an agent’s calls to the office’s server with the task’s key, and writes back the answers', async () => {
    // Arrange
    const asked: { url: string; authorization: string | null; body: unknown }[] = [];
    const fetcher: typeof fetch = async (url, init) => {
      asked.push({
        url: String(url),
        authorization: new Headers(init?.headers).get('authorization'),
        body: init?.body,
      });
      return String(init?.body).includes('"id"')
        ? new Response(
            'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"You are task-1."}],"isError":false}}\n\n',
          )
        : new Response('', { status: 202 });
    };
    const notification = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });

    // Act
    const answers = await bridged([call(1), '', notification], fetcher);

    // Assert
    expect({ answers, asked }).toEqual({
      answers: [
        {
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'You are task-1.' }], isError: false },
        },
      ],
      asked: [
        { url: 'http://office/mcp', authorization: 'Bearer key-1', body: call(1) },
        { url: 'http://office/mcp', authorization: 'Bearer key-1', body: notification },
      ],
    });
  });

  it('writes back a JSON answer as it is', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('{"jsonrpc":"2.0","id":3,"result":{}}');

    // Act
    const answers = await bridged([call(3)], fetcher);

    // Assert
    expect(answers).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  });

  it('answers a call the office refuses with an error, and stays quiet about refused notifications', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('nope', { status: 401 });

    // Act
    const answers = await bridged(
      [
        call(4),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        'not json',
        '[1]',
      ],
      fetcher,
    );

    // Assert
    expect(answers).toEqual([
      {
        jsonrpc: '2.0',
        id: 4,
        error: { code: -32603, message: 'The office refused the call (401).' },
      },
    ]);
  });

  it('answers a call with an error when the office cannot be reached', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => {
      throw new Error('connection refused');
    };

    // Act
    const answers = await bridged(
      [JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'tools/list' })],
      fetcher,
    );

    // Assert
    expect(answers).toEqual([
      {
        jsonrpc: '2.0',
        id: 'a',
        error: { code: -32603, message: 'The office is not reachable: Error: connection refused' },
      },
    ]);
  });

  it('ignores a request whose id is neither a string nor a number', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('', { status: 500 });

    // Act
    const answers = await bridged(
      [JSON.stringify({ jsonrpc: '2.0', id: null, method: 'x' })],
      fetcher,
    );

    // Assert
    expect(answers).toEqual([]);
  });
});
