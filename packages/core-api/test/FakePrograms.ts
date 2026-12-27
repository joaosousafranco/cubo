import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { ProgramFailure } from '../src/domain/models/ProgramFailure';
import type {
  InstallLimits,
  ProgramLimits,
  ProgramOutput,
} from '../src/domain/ports/ProgramRunner';
import { ProgramRunner } from '../src/domain/ports/ProgramRunner';

/** What a fake program answers: its output, or that it is not there, took too long or printed more than was kept. */
export type Answer =
  | Partial<ProgramOutput>
  | 'missing'
  | 'timeout'
  | 'too-long'
  | 'still-running'
  /** Still running at the time limit, and then ending like this. */
  | { readonly laterEnds: Partial<ProgramOutput> };

/** A run: the program, its arguments and the limits it was started with. */
export type Run = {
  readonly program: string;
  readonly args: readonly string[];
  readonly limits: ProgramLimits;
};

/**
 * A ProgramRunner for the tests of the installers: answers each system program's command line (`program arg arg`) with a
 * canned output and keeps what was asked. A command line it has no answer for is a program that is not there.
 */
export class FakePrograms extends ProgramRunner {
  readonly runs: Run[] = [];
  /** What was run to change the system, apart from the questions. */
  readonly changes: (Run & { readonly limits: InstallLimits })[] = [];

  constructor(private readonly answers: Readonly<Record<string, Answer>>) {
    super();
  }

  async runTool(): Promise<Result<ProgramOutput, ProgramFailure>> {
    return Fail(new ProgramFailure('not-allowed', 'a tool'));
  }

  async runInstall(
    program: string,
    args: readonly string[],
    limits: InstallLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    this.changes.push({ program, args, limits });
    return this.answer(program, args);
  }

  async runSystem(
    program: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    this.runs.push({ program, args, limits });
    return this.answer(program, args);
  }

  private answer(program: string, args: readonly string[]): Result<ProgramOutput, ProgramFailure> {
    const answer = this.answers[[program, ...args].join(' ')] ?? 'missing';
    if (answer === 'missing') return Fail(new ProgramFailure('not-allowed', program));
    if (answer === 'timeout') return Fail(new ProgramFailure('timeout', program));
    if (answer === 'still-running') return Fail(new ProgramFailure('still-running', program));
    if (answer === 'too-long') {
      return Ok({ stdout: 'x', stderr: '', code: 0, truncated: true as const });
    }
    if ('laterEnds' in answer) {
      const ended = Promise.resolve({ stdout: '', stderr: '', code: 0, ...answer.laterEnds });
      return Fail(new ProgramFailure('still-running', program, ended));
    }
    return Ok({ stdout: '', stderr: '', code: 0, ...answer });
  }
}
