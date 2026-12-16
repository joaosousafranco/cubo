import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  type CompactionLimit,
  type CompactionSettings,
  DEFAULT_COMPACTION,
  MIN_COMPACTION_TOKENS,
} from '#shared/kernel/Compaction';
import type { Preferences } from '#shared/kernel/Preferences';
import type { RunMode } from '#shared/kernel/RunMode';
import type { TeamworkMode } from '#shared/kernel/Teamwork';

import { CLAUDE_CODE_HARNESS_ID } from '../harness/BuiltInHarnesses';
import { InvalidSettingsFailure } from './failures/InvalidSettingsFailure';

export type OfficeSettings = {
  readonly maxWorking: number;
  readonly autoHire: boolean;
  readonly defaultRunMode: RunMode;
  /** The harness the office asks its own questions through: which agent type fits a task, a task's short name. */
  readonly officeHarnessId: string;
  /** How people share their tasks with colleagues. */
  readonly teamwork: TeamworkMode;
  /**
   * Whether a new task finishes on its own: once its person is done, asks nothing and the checks pass, the office
   * accepts the work without asking the user. Each task can change it as it starts and later.
   */
  readonly finishOnItsOwn: boolean;
  /** At what context size the office compacts a session, between turns and mid-turn. */
  readonly compaction: CompactionSettings;
  /** What the person chose in the app, so another browser opens the same way. */
  readonly preferences?: Preferences;
};

export const DEFAULT_SETTINGS: OfficeSettings = {
  maxWorking: 4,
  autoHire: true,
  defaultRunMode: 'manual',
  officeHarnessId: CLAUDE_CODE_HARNESS_ID,
  teamwork: 'share',
  finishOnItsOwn: true,
  compaction: DEFAULT_COMPACTION,
};

export const MAX_WORKING_LIMIT = 20;

export function updateSettings(
  settings: OfficeSettings,
  changes: Partial<OfficeSettings>,
): Result<OfficeSettings, InvalidSettingsFailure> {
  const next = { ...settings, ...changes };
  if (!Number.isInteger(next.maxWorking) || next.maxWorking < 1 || next.maxWorking > MAX_WORKING_LIMIT) {
    return Fail(new InvalidSettingsFailure(`People working at once is between 1 and ${MAX_WORKING_LIMIT}.`));
  }
  if (next.officeHarnessId.trim().length === 0) {
    return Fail(new InvalidSettingsFailure('The office needs a harness to ask its own questions through.'));
  }
  return compactionProblem(next.compaction) ?? Ok(next);
}

const validLimit = (limit: CompactionLimit) => Number.isInteger(limit.tokens) && limit.tokens >= MIN_COMPACTION_TOKENS;

function compactionProblem({
  betweenTurns,
  midTurn,
}: CompactionSettings): Result<never, InvalidSettingsFailure> | undefined {
  if (!validLimit(betweenTurns) || !validLimit(midTurn)) {
    return Fail(new InvalidSettingsFailure('A compaction limit is a whole number of at least 10,000 tokens.'));
  }
  if (betweenTurns.enabled && midTurn.enabled && midTurn.tokens < betweenTurns.tokens) {
    return Fail(new InvalidSettingsFailure('The mid-turn limit is at least the between-turns limit.'));
  }
  return undefined;
}
