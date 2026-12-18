import type { RunMode } from './RunMode';

/** The kinds of action the autonomy dial sets, one row each. */
export const ACTION_KINDS = [
  'read',
  'edit',
  'run',
  'network',
  'commit',
  'pullRequest',
  'outside',
  'delete',
  'schedule',
  'shape',
] as const;

export type ActionKind = (typeof ACTION_KINDS)[number];

/** Rows that exist only on a git floor. */
export const GIT_ACTION_KINDS: readonly ActionKind[] = ['commit', 'pullRequest'];

/** Ask waits for you; tell goes ahead and lists it in Updates; go just does it. */
export const AUTONOMY_LEVELS = ['ask', 'tell', 'go'] as const;

export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

export const AUTONOMY_PRESETS = ['careful', 'balanced', 'autopilot'] as const;

export type AutonomyPreset = (typeof AUTONOMY_PRESETS)[number];

export type AutonomyLevels = Readonly<Record<ActionKind, AutonomyLevel>>;

export const PRESET_LEVELS: Readonly<Record<AutonomyPreset, AutonomyLevels>> = {
  careful: {
    read: 'go',
    edit: 'ask',
    run: 'ask',
    network: 'ask',
    commit: 'ask',
    pullRequest: 'ask',
    outside: 'ask',
    delete: 'ask',
    schedule: 'ask',
    shape: 'ask',
  },
  balanced: {
    read: 'go',
    edit: 'go',
    run: 'go',
    network: 'ask',
    commit: 'tell',
    pullRequest: 'ask',
    outside: 'tell',
    delete: 'ask',
    schedule: 'ask',
    shape: 'ask',
  },
  autopilot: {
    read: 'go',
    edit: 'go',
    run: 'go',
    network: 'tell',
    commit: 'go',
    pullRequest: 'tell',
    outside: 'tell',
    delete: 'tell',
    schedule: 'tell',
    shape: 'ask',
  },
};

/** Done under your name, outside the office: logged on its task and listed in "Acting as you". */
export const AS_YOU_KINDS: readonly ActionKind[] = ['commit', 'pullRequest', 'outside'];

/** A floor's dial: a preset, or levels of your own; and whether people show their plan before starting. */
export type FloorAutonomy = {
  readonly preset: AutonomyPreset | 'custom';
  readonly levels: AutonomyLevels;
  readonly planFirst: boolean;
};

/** How a floor's dial reads: its preset, the run mode that names it, and the levels it sets. */
export class Autonomy {
  /** The preset each run mode names: run modes stay as names for the presets. */
  presetOfRunMode(runMode: RunMode): AutonomyPreset {
    if (runMode === 'yolo') return 'autopilot';
    if (runMode === 'streamlined') return 'balanced';
    return 'careful';
  }

  /** The run mode that names a preset; plan first is the plan run mode. */
  runModeOfPreset(preset: AutonomyPreset | 'custom', planFirst: boolean): RunMode {
    if (planFirst) return 'plan';
    if (preset === 'autopilot') return 'yolo';
    if (preset === 'balanced') return 'streamlined';
    return 'manual';
  }

  /** The preset a set of levels matches, or custom. */
  presetOf(levels: AutonomyLevels): AutonomyPreset | 'custom' {
    return (
      AUTONOMY_PRESETS.find((preset) =>
        ACTION_KINDS.every((kind) => PRESET_LEVELS[preset][kind] === levels[kind]),
      ) ?? 'custom'
    );
  }

  /** A floor's dial when it has none of its own: the office's default run mode. */
  autonomyOfRunMode(runMode: RunMode): FloorAutonomy {
    const preset = this.presetOfRunMode(runMode);
    return { preset, levels: PRESET_LEVELS[preset], planFirst: runMode === 'plan' };
  }
}
