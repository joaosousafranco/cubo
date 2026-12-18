import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';

export type DepartmentFitChoice = {
  readonly id: string;
  readonly name: string;
  /** What the people in it do: their agent types' descriptions. */
  readonly work: readonly string[];
};

/** Asks the office which existing department fits a new agent type, and reads its answer. */
@Injectable()
export class DepartmentFit {
  constructor(private readonly oracleText: OracleText) {}

  /** Asks which department a type's first person would sit in, numbered so the answer is one number, or 0 for none. */
  departmentFitInstruction(
    type: { readonly title: string; readonly description: string },
    name: string,
    departments: readonly DepartmentFitChoice[],
  ): string {
    const list = departments
      .map(
        (d, i) =>
          `${i + 1}. ${d.name}${d.work.length === 0 ? '' : ` — ${d.work.map((w) => this.oracleText.clip(w, 200)).join('; ')}`}`,
      )
      .join('\n');
    return (
      `An office is hiring its first person of the agent type "${type.title}" (${name}), who does this work: ${this.oracleText.clip(type.description, 600)}\n\n` +
      `The office floor has these departments, each with the work of the people in it:\n${list}\n\n` +
      'Should this person join one of these departments, because their work is the same kind of work or closely part of it ' +
      '(for example, someone who monitors and reviews pull requests joins a code review department; someone who implements ' +
      'changes in one product joins engineering)? Or is their work different enough to need a department of its own? ' +
      'Reply with the number of the department to join, or 0 for a department of its own, and nothing else.'
    );
  }

  /** The department the answer's number names; nothing for 0, or for anything that is not one of the numbers. */
  parseDepartmentFit(
    answer: string,
    departments: readonly DepartmentFitChoice[],
  ): string | undefined {
    const number = Number(/\d+/.exec(answer)?.[0] ?? 0);
    return number >= 1 && number <= departments.length ? departments[number - 1]!.id : undefined;
  }
}
