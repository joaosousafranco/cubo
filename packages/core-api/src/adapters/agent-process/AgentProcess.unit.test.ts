import {
  AGENT_EXIT_WAIT_MS,
  AGENT_STDERR_WAIT_MS,
  AgentProcess,
  type ProcessExit,
} from './AgentProcess';

function nodeRunning(script: string): AgentProcess {
  return AgentProcess.start(
    { command: process.execPath, args: ['-e', script], env: {} },
    process.cwd(),
  );
}

describe('AgentProcess', () => {
  it('can end an agent within the time the desktop app gives the office to stop', () => {
    // Arrange
    // STOP_TIMEOUT_MS of packages/desktop's DesktopShell.
    const desktopStopTimeout = 5_000;

    // Act
    const longestEnd = 2 * AGENT_EXIT_WAIT_MS;

    // Assert
    expect(longestEnd).toBeLessThan(desktopStopTimeout);
  });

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
  });

  it('reads the error output that is still arriving when the agent has exited', async () => {
    // Arrange
    // A child of the agent shares its error output and writes after the agent is gone.
    const agent = nodeRunning(
      `require('node:child_process').spawn(process.execPath, ['-e', "process.stderr.write('late')"], { stdio: ['ignore', 'ignore', 'inherit'] }); process.exit(3);`,
    );

    // Act
    const exit = await agent.exited;

    // Assert
    expect(exit).toEqual({ code: 3, stderr: 'late' });
  });

  it('stops waiting for an error output that something else holds open', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const agent = nodeRunning(
      `const held = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'ignore', 'inherit'] }); process.stderr.write(String(held.pid), () => process.exit(3));`,
    );
    let exit: ProcessExit | undefined;
    void agent.exited.then((ended) => {
      exit = ended;
    });

    // Act
    // The wait starts only once the real process has exited, so time is moved until it has been sat out.
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(AGENT_STDERR_WAIT_MS);
      expect(exit).toBeDefined();
    });

    // Assert
    process.kill(Number(exit?.stderr));
    vi.useRealTimers();
    expect(exit?.code).toBe(3);
  });
});
