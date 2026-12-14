import {
  ACTION_KINDS,
  type AutonomyLevels,
  autonomyOfRunMode,
  PRESET_LEVELS,
  presetOf,
  presetOfRunMode,
  runModeOfPreset,
} from './Autonomy';
import { RUN_MODES } from './RunMode';

describe('Autonomy', () => {
  it('names a preset for each run mode, and a run mode for each preset', () => {
    // Arrange
    const presets = RUN_MODES.map(presetOfRunMode);

    // Act
    const modes = [
      runModeOfPreset('careful', false),
      runModeOfPreset('balanced', false),
      runModeOfPreset('autopilot', false),
      runModeOfPreset('custom', false),
      runModeOfPreset('balanced', true),
    ];

    // Assert
    expect({ presets, modes }).toEqual({
      presets: ['careful', 'careful', 'balanced', 'autopilot'],
      modes: ['manual', 'streamlined', 'yolo', 'manual', 'plan'],
    });
  });

  it('knows which preset a set of levels matches', () => {
    // Arrange
    const custom: AutonomyLevels = { ...PRESET_LEVELS.balanced, network: 'go' };

    // Act
    const found = [presetOf(PRESET_LEVELS.careful), presetOf(PRESET_LEVELS.autopilot), presetOf(custom)];

    // Assert
    expect(found).toEqual(['careful', 'autopilot', 'custom']);
  });

  it('gives a floor without a dial the office default, with plan first for the plan mode', () => {
    // Arrange
    const runMode = 'plan';

    // Act
    const dial = autonomyOfRunMode(runMode);

    // Assert
    expect(dial).toEqual({ preset: 'careful', levels: PRESET_LEVELS.careful, planFirst: true });
  });

  it('never lets a preset change a type, skill or rule without asking', () => {
    // Arrange
    const presets = Object.values(PRESET_LEVELS);

    // Act
    const shaping = presets.map((levels) => levels.shape);

    // Assert
    expect({ shaping, rows: ACTION_KINDS.length }).toEqual({ shaping: ['ask', 'ask', 'ask'], rows: 10 });
  });
});
