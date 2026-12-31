import type { ChildProcessByStdio } from 'node:child_process';
import { type Readable, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

import * as acp from '@agentclientprotocol/sdk';
import { spawn } from 'cross-spawn';

export type LaunchCommand = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
};

export type ProcessExit = {
  readonly code: number | null;
  readonly error?: string;
  readonly stderr: string;
};

const STDERR_TAIL = 4000;

/**
 * How long a process asked to stop has to exit before it is killed, and how long the killing is then waited for. Twice
 * this has to stay under the desktop app's STOP_TIMEOUT_MS (packages/desktop, DesktopShell), after which it kills the
 * office: a shutdown waits for the agents it ends, and still has its last writes to make.
 */
export const AGENT_EXIT_WAIT_MS = 2_000;

/**
 * How long the error output of a process that has exited is still read. A process the agent started can hold that pipe
 * open for good, so the wait ends here; it stays well under AGENT_EXIT_WAIT_MS.
 */
export const AGENT_STDERR_WAIT_MS = 500;

type AgentChild = ChildProcessByStdio<Writable, Readable, Readable>;

export class AgentProcess {
  readonly stream: acp.Stream;
  readonly exited: Promise<ProcessExit>;
  private stderr = '';

  private constructor(private readonly child: AgentChild) {
    this.stream = acp.ndJsonStream(Writable.toWeb(child.stdin), this.bytesFrom(child.stdout));
    child.stderr.on('data', (chunk: Buffer) => {
      this.stderr = `${this.stderr}${chunk.toString()}`.slice(-STDERR_TAIL);
    });
    this.exited = new Promise((resolve) => {
      child.once('error', (error) =>
        resolve({ code: null, error: error.message, stderr: this.stderr }),
      );
      // 'exit' can come before the last of the error output has been read.
      child.once('exit', (code) => {
        void this.errorOutputRead().then(() => resolve({ code, stderr: this.stderr }));
      });
    });
  }

  static start(launch: LaunchCommand, cwd: string): AgentProcess {
    const child = spawn(launch.command, [...launch.args], {
      cwd,
      env: { ...process.env, ...launch.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    return new AgentProcess(child);
  }

  stop(): void {
    this.child.kill();
  }

  /** Stops the process and waits for it to exit, killing one that does not; never longer than twice the wait. */
  async end(): Promise<void> {
    this.stop();
    if (await this.exitsInTime()) return;
    this.child.kill('SIGKILL');
    await this.exitsInTime();
  }

  private errorOutputRead(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, AGENT_STDERR_WAIT_MS);
      const read = () => {
        clearTimeout(timer);
        resolve();
      };
      void finished(this.child.stderr).then(read, read);
    });
  }

  private exitsInTime(): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), AGENT_EXIT_WAIT_MS);
      void this.exited.then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  /**
   * The agent's output as the web stream the ACP SDK reads. `Readable.toWeb` returns the `node:stream/web` type, which
   * does not match the global `ReadableStream` once the server program also sees the DOM library (the page scripts the
   * web tools send to the browser need it), so the stream is built from the global constructor: it pulls one chunk at a
   * time, so the child's output keeps its back-pressure, and cancelling it stops reading.
   */
  private bytesFrom(output: Readable): ReadableStream<Uint8Array> {
    const chunks: AsyncIterator<Uint8Array> = output[Symbol.asyncIterator]();
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await chunks.next();
        if (next.done) {
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      },
      cancel() {
        output.destroy();
      },
    });
  }
}
