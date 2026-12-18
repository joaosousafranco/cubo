import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { OracleFailure } from '../../models/OracleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type AdvisedType, SkillAdvice } from '../../models/SkillAdvice';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

/** Suggests which of the library's skills fit an agent type; nothing is saved until the user saves the type. */
@Injectable()
export class SkillAdvisor {
  constructor(
    private readonly oracle: OfficeOracle,
    private readonly library: SkillLibrary,
    private readonly skillAdvice: SkillAdvice,
  ) {}

  async suggest(type: AdvisedType): Promise<Result<readonly string[], OracleFailure>> {
    const skills = this.library.list();
    if (skills.length === 0) return Ok([]);
    const [answer, failure] = await this.oracle.ask({
      kind: 'skills',
      instruction: this.skillAdvice.skillAdviceInstruction(type, skills),
    });
    if (failure) return Fail(failure);
    return Ok(this.skillAdvice.parseSkillAdvice(answer, skills));
  }
}
