import type { ChildProcessByStdio } from 'node:child_process';
import { type Readable, Writable } from 'node:stream';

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

type AgentChild = ChildProcessByStdio<Writable, Readable, Readable>;

/**
 * The agent's output as the web stream the ACP SDK reads. `Readable.toWeb` returns the `node:stream/web` type, which
 * does not match the global `ReadableStream` once the server program also sees the DOM library (the page scripts the
 * web tools send to the browser need it), so the stream is built from the global constructor: it pulls one chunk at a
 * time, so the child's output keeps its back-pressure, and cancelling it stops reading.
 */
function bytesFrom(output: Readable): ReadableStream<Uint8Array> {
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

export class AgentProcess {
  readonly stream: acp.Stream;
  readonly exited: Promise<ProcessExit>;
  private stderr = '';

  private constructor(private readonly child: AgentChild) {
    this.stream = acp.ndJsonStream(Writable.toWeb(child.stdin), bytesFrom(child.stdout));
    child.stderr.on('data', (chunk: Buffer) => {
      this.stderr = `${this.stderr}${chunk.toString()}`.slice(-STDERR_TAIL);
    });
    // 'close', not 'exit': the process may have exited while its last output is still in the pipes.
    this.exited = new Promise((resolve) => {
      child.once('error', (error) => resolve({ code: null, error: error.message, stderr: this.stderr }));
      child.once('close', (code) => resolve({ code, stderr: this.stderr }));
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
}

export function describeExit(exit: ProcessExit): string {
  const detail = exit.stderr.trim().split('\n').slice(-5).join('\n');
  const reason = exit.error ?? `The agent stopped (exit code ${exit.code}).`;
  return detail ? `${reason}\n${detail}` : reason;
}
