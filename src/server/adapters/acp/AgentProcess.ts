import type { ChildProcess } from 'node:child_process';
import { Readable, Writable } from 'node:stream';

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

export class AgentProcess {
  readonly stream: acp.Stream;
  readonly exited: Promise<ProcessExit>;
  private stderr = '';

  private constructor(private readonly child: ChildProcess) {
    this.stream = acp.ndJsonStream(Writable.toWeb(child.stdin!), Readable.toWeb(child.stdout!));
    child.stderr!.on('data', (chunk: Buffer) => {
      this.stderr = `${this.stderr}${chunk.toString()}`.slice(-STDERR_TAIL);
    });
    this.exited = new Promise((resolve) => {
      child.once('error', (error) => resolve({ code: null, error: error.message, stderr: this.stderr }));
      child.once('exit', (code) => resolve({ code, stderr: this.stderr }));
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
