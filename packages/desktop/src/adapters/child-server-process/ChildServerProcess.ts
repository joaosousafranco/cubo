import { type ChildProcess, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';

import type { ServerListener, ServerProcess } from '../../domain/ports/ServerProcess';

export type ServerCommand = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
};

/** How long, after the server exits, its outputs may take to be read before the exit is reported anyway. */
const OUTPUT_GRACE_MS = 1000;

/** What the app asks the server over their channel, and what the server answers with. */
const OPEN_CONSOLE = 'open-console';
const CONSOLE_LINK = 'console-link';

/**
 * The office's server as a child process. It is told to stop by closing the channel between the two, which the server
 * hears on every OS (a signal would end it on Windows without letting it stop its agents), and also when the app dies.
 */
export class ChildServerProcess implements ServerProcess {
  private child: ChildProcess | undefined;

  constructor(
    private readonly launch: ServerCommand,
    private readonly outputGraceMs = OUTPUT_GRACE_MS,
  ) {}

  start(listener: ServerListener): void {
    const { command, args, env, cwd } = this.launch;
    const child = spawn(command, [...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    this.child = child;
    // 'close' never comes once the channel is closed, so the end is the process's exit plus both its outputs read. A
    // process the server left behind may hold its outputs open, so after the exit they get a short grace, no more.
    let exitCode: number | null = null;
    let waitingFor = 3;
    let reported = false;
    let grace: NodeJS.Timeout | undefined;
    const report = () => {
      clearTimeout(grace);
      if (reported) return;
      reported = true;
      listener.exited(exitCode);
    };
    const ended = () => {
      waitingFor -= 1;
      if (waitingFor === 0) report();
    };
    this.readLines(child.stdout, listener.output, ended);
    this.readLines(child.stderr, listener.error, ended);
    child.on('error', (error) => listener.error(error.message));
    child.on('message', (message) => {
      if (this.isConsoleLink(message)) listener.consoleLink(message.url);
    });
    // A process that could not be started has no id, and never exits.
    if (child.pid === undefined) ended();
    else
      child.on('exit', (code) => {
        exitCode = code;
        grace = setTimeout(report, this.outputGraceMs);
        ended();
      });
  }

  requestConsoleLink(): void {
    if (this.child?.connected) this.child.send({ kind: OPEN_CONSOLE });
  }

  stop(): void {
    if (this.child?.connected) this.child.disconnect();
  }

  kill(): void {
    this.child?.kill('SIGKILL');
  }

  private isConsoleLink(message: unknown): message is { kind: string; url: string } {
    return (
      typeof message === 'object' &&
      message !== null &&
      'kind' in message &&
      message.kind === CONSOLE_LINK &&
      'url' in message &&
      typeof message.url === 'string'
    );
  }

  /** Hands on each line of a child's output, then says when it has all been read; at once when there is none. */
  protected readLines(
    stream: Readable | null,
    heard: (line: string) => void,
    done: () => void,
  ): void {
    if (!stream) {
      done();
      return;
    }
    createInterface({ input: stream }).on('line', heard).on('close', done);
  }
}
