import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { TerminalFailure } from '../domain/models/terminal/failures/TerminalFailure';
import type { PseudoTerminal, PseudoTerminals, TerminalCommand } from '../domain/ports/PseudoTerminals';

type SpawnOptions = {
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
  readonly command?: TerminalCommand;
};

/** A shell that only remembers what it was told; the test prints for it and ends it. */
export class FakePseudoTerminal implements PseudoTerminal {
  readonly written: string[] = [];
  readonly sizes: (readonly [number, number])[] = [];
  killed = false;
  private readonly dataListeners: ((data: string) => void)[] = [];
  private readonly exitListeners: ((exitCode: number) => void)[] = [];

  constructor(readonly options: SpawnOptions) {}

  write(data: string): void {
    this.written.push(data);
  }

  resize(cols: number, rows: number): void {
    this.sizes.push([cols, rows]);
  }

  kill(): void {
    this.killed = true;
  }

  onData(listener: (data: string) => void): void {
    this.dataListeners.push(listener);
  }

  onExit(listener: (exitCode: number) => void): void {
    this.exitListeners.push(listener);
  }

  print(data: string): void {
    for (const listener of this.dataListeners) listener(data);
  }

  exit(exitCode: number): void {
    for (const listener of this.exitListeners) listener(exitCode);
  }
}

export class FakePseudoTerminals implements PseudoTerminals {
  readonly spawned: FakePseudoTerminal[] = [];
  failing: string | undefined;

  spawn(options: SpawnOptions): Result<PseudoTerminal, TerminalFailure> {
    if (this.failing) return Fail(new TerminalFailure(this.failing));
    const pty = new FakePseudoTerminal(options);
    this.spawned.push(pty);
    return Ok(pty);
  }

  /** The newest shell started. */
  get last(): FakePseudoTerminal {
    const pty = this.spawned.at(-1);
    if (!pty) throw new Error('No shell started');
    return pty;
  }
}
