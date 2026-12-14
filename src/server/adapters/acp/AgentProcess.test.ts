import { PassThrough } from 'node:stream';

import { toWebReadable } from './AgentProcess';

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    text = `${text}${decoder.decode(chunk.value, { stream: true })}`;
  }
  return `${text}${decoder.decode()}`;
}

describe('toWebReadable', () => {
  it('passes every byte the process writes on to the web stream as Uint8Array chunks', async () => {
    // Arrange
    const source = new PassThrough();
    const stream = toWebReadable(source);

    // Act
    source.write('{"jsonrpc":"2.0",');
    source.end(Buffer.from('"id":1}\n'));
    const text = await readAll(stream);

    // Assert
    expect(text).toBe('{"jsonrpc":"2.0","id":1}\n');
  });

  it('errors the web stream when the process stream fails', async () => {
    // Arrange
    const source = new PassThrough();
    const reader = toWebReadable(source).getReader();

    // Act
    source.destroy(new Error('pipe broke'));
    const read = reader.read();

    // Assert
    await expect(read).rejects.toThrow('pipe broke');
  });

  it('passes string chunks on as their UTF-8 bytes when the process stream has an encoding', async () => {
    // Arrange
    const source = new PassThrough();
    source.setEncoding('utf8');
    const stream = toWebReadable(source);

    // Act
    source.end('{"text":"olá"}\n');
    const text = await readAll(stream);

    // Assert
    expect(text).toBe('{"text":"olá"}\n');
  });

  it('errors the web stream with a premature close when the process stream is destroyed before it ends', async () => {
    // Arrange
    const source = new PassThrough();
    const reader = toWebReadable(source).getReader();

    // Act
    source.destroy();
    const read = reader.read();

    // Assert
    await expect(read).rejects.toMatchObject({ code: 'ERR_STREAM_PREMATURE_CLOSE' });
  });

  it('releases the process stream when the reader cancels', async () => {
    // Arrange
    const source = new PassThrough();
    const reader = toWebReadable(source).getReader();

    // Act
    await reader.cancel();

    // Assert
    expect(source.destroyed).toBe(true);
  });
});
