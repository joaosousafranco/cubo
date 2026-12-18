import {
  type CompactionLimit,
  type CompactionSettings,
  MIN_COMPACTION_TOKENS,
} from '@cubo/contract/kernel/Compaction';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidSettingsFailure } from './InvalidSettingsFailure';
import { MAX_WORKING_LIMIT, type OfficeSettings } from './OfficeSettings';

/** Changes the office's settings, checked. */
@Injectable()
export class SettingsRules {
  updateSettings(
    settings: OfficeSettings,
    changes: Partial<OfficeSettings>,
  ): Result<OfficeSettings, InvalidSettingsFailure> {
    const next = { ...settings, ...changes };
    if (
      !Number.isInteger(next.maxWorking) ||
      next.maxWorking < 1 ||
      next.maxWorking > MAX_WORKING_LIMIT
    ) {
      return Fail(
        new InvalidSettingsFailure(`People working at once is between 1 and ${MAX_WORKING_LIMIT}.`),
      );
    }
    if (next.officeHarnessId.trim().length === 0) {
      return Fail(
        new InvalidSettingsFailure('The office needs a harness to ask its own questions through.'),
      );
    }
    return this.compactionProblem(next.compaction) ?? Ok(next);
  }

  private validLimit(limit: CompactionLimit) {
    return Number.isInteger(limit.tokens) && limit.tokens >= MIN_COMPACTION_TOKENS;
  }

  private compactionProblem({
    betweenTurns,
    midTurn,
  }: CompactionSettings): Result<never, InvalidSettingsFailure> | undefined {
    if (!this.validLimit(betweenTurns) || !this.validLimit(midTurn)) {
      return Fail(
        new InvalidSettingsFailure(
          'A compaction limit is a whole number of at least 10,000 tokens.',
        ),
      );
    }
    if (betweenTurns.enabled && midTurn.enabled && midTurn.tokens < betweenTurns.tokens) {
      return Fail(
        new InvalidSettingsFailure('The mid-turn limit is at least the between-turns limit.'),
      );
    }
    return undefined;
  }
}
