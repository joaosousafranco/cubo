import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { type AdvisedType, parseSkillAdvice, skillAdviceInstruction } from '../../models/library/SkillAdvice';
import type { OracleFailure } from '../../models/oracle/failures/OracleFailure';
import type { OfficeOracle } from '../oracle/OfficeOracle';
import type { SkillLibrary } from './SkillLibrary';

/** Suggests which of the library's skills fit an agent type; nothing is saved until the user saves the type. */
export class SkillAdvisor {
  constructor(
    private readonly oracle: Pick<OfficeOracle, 'ask'>,
    private readonly library: Pick<SkillLibrary, 'list'>,
  ) {}

  async suggest(type: AdvisedType): Promise<Result<readonly string[], OracleFailure>> {
    const skills = this.library.list();
    if (skills.length === 0) return Ok([]);
    const [answer, failure] = await this.oracle.ask({
      kind: 'skills',
      instruction: skillAdviceInstruction(type, skills),
    });
    if (failure) return Fail(failure);
    return Ok(parseSkillAdvice(answer, skills));
  }
}
