import { AgentProcess, describeExit } from './AgentProcess';

function nodeRunning(script: string): AgentProcess {
  return AgentProcess.start({ command: process.execPath, args: ['-e', script], env: {} }, process.cwd());
}

describe('AgentProcess', () => {
  it("reads the agent's messages from its output until it ends", async () => {
    // Arrange
    const agent = nodeRunning(
      `process.stdout.write('{"jsonrpc":"2.0","method":"a"}\\n'); process.stdout.write('{"jsonrpc":"2.0","method":"b"}\\n');`,
    );
    const messages: unknown[] = [];

    // Act
    for await (const message of agent.stream.readable) {
      messages.push(message);
    }

    // Assert
    expect(messages).toEqual([
      { jsonrpc: '2.0', method: 'a' },
      { jsonrpc: '2.0', method: 'b' },
    ]);
    expect(await agent.exited).toEqual({ code: 0, stderr: '' });
  });

  it("stops reading the agent's output when the reader cancels", async () => {
    // Arrange
    // The agent ignores a broken output pipe: left to itself it would die of EPIPE (exit code 1) as soon as the
    // reader cancels, racing the kill signal. Ignoring it leaves stop() as the only thing that ends the process.
    const agent = nodeRunning(
      `process.stdout.on('error', () => {}); setInterval(() => process.stdout.write('{"jsonrpc":"2.0","method":"tick"}\\n'), 5);`,
    );
    const reader = agent.stream.readable.getReader();
    await reader.read();

    // Act
    await reader.cancel();
    agent.stop();

    // Assert
    expect(await reader.read()).toEqual({ done: true, value: undefined });
    expect((await agent.exited).code).toBeNull();
  });

  it('keeps the tail of what the agent wrote to its error output', async () => {
    // Arrange
    const agent = nodeRunning(`process.stderr.write('boom'); process.exit(3);`);

    // Act
    const exit = await agent.exited;

    // Assert
    expect(exit).toEqual({ code: 3, stderr: 'boom' });
    expect(describeExit(exit)).toBe('The agent stopped (exit code 3).\nboom');
  });

  it('keeps the whole tail of the error output when the agent writes a lot just before it exits', async () => {
    // Arrange: more than one pipe buffer, still being read when the process has already exited.
    const agent = nodeRunning(`process.stderr.write('x'.repeat(200000) + 'the end', () => process.exit(3));`);

    // Act
    const exit = await agent.exited;

    // Assert
    expect({ code: exit.code, length: exit.stderr.length, end: exit.stderr.endsWith('the end') }).toEqual({
      code: 3,
      length: 4000,
      end: true,
    });
  });
});
