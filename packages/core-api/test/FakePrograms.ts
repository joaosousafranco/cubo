import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { ProgramFailure } from '../src/domain/models/ProgramFailure';
import type { ProgramLimits, ProgramOutput } from '../src/domain/ports/ProgramRunner';
import { ProgramRunner } from '../src/domain/ports/ProgramRunner';

/** What a fake program answers: its output, or that it is not there, took too long or printed more than was kept. */
export type Answer = Partial<ProgramOutput> | 'missing' | 'timeout' | 'too-long';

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

  constructor(private readonly answers: Readonly<Record<string, Answer>>) {
    super();
  }

  async runTool(): Promise<Result<ProgramOutput, ProgramFailure>> {
    return Fail(new ProgramFailure('not-allowed', 'a tool'));
  }

  async runSystem(
    program: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    this.runs.push({ program, args, limits });
    const answer = this.answers[[program, ...args].join(' ')] ?? 'missing';
    if (answer === 'missing') return Fail(new ProgramFailure('not-allowed', program));
    if (answer === 'timeout') return Fail(new ProgramFailure('timeout', program));
    if (answer === 'too-long') {
      return Ok({ stdout: 'x', stderr: '', code: 0, truncated: true as const });
    }
    return Ok({ stdout: '', stderr: '', code: 0, ...answer });
  }
}
