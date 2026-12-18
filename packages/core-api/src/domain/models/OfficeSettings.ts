import { type CompactionSettings, DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import type { Preferences } from '@cubo/contract/kernel/Preferences';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import type { TeamworkMode } from '@cubo/contract/kernel/Teamwork';

import { CLAUDE_CODE_HARNESS_ID } from './BuiltInHarnesses';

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
