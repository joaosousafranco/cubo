import { ACTION_KINDS, Autonomy, type AutonomyLevels, PRESET_LEVELS } from './Autonomy';
import { RUN_MODES } from './RunMode';

describe('Autonomy', () => {
  const autonomy = new Autonomy();
  describe('presetOfRunMode and runModeOfPreset', () => {
    it('names a preset for each run mode, and a run mode for each preset', () => {
      // Arrange
      const presets = RUN_MODES.map((runMode) => autonomy.presetOfRunMode(runMode));

      // Act
      const modes = [
        autonomy.runModeOfPreset('careful', false),
        autonomy.runModeOfPreset('balanced', false),
        autonomy.runModeOfPreset('autopilot', false),
        autonomy.runModeOfPreset('custom', false),
        autonomy.runModeOfPreset('balanced', true),
      ];

      // Assert
      expect({ presets, modes }).toEqual({
        presets: ['careful', 'careful', 'balanced', 'autopilot'],
        modes: ['manual', 'streamlined', 'yolo', 'manual', 'plan'],
      });
    });
  });

  describe('presetOf', () => {
    it('knows which preset a set of levels matches', () => {
      // Arrange
      const custom: AutonomyLevels = { ...PRESET_LEVELS.balanced, network: 'go' };

      // Act
      const found = [
        autonomy.presetOf(PRESET_LEVELS.careful),
        autonomy.presetOf(PRESET_LEVELS.autopilot),
        autonomy.presetOf(custom),
      ];

      // Assert
      expect(found).toEqual(['careful', 'autopilot', 'custom']);
    });
  });

  describe('autonomyOfRunMode', () => {
    it('gives a floor without a dial the office default, with plan first for the plan mode', () => {
      // Arrange
      const runMode = 'plan';

      // Act
      const dial = autonomy.autonomyOfRunMode(runMode);

      // Assert
      expect(dial).toEqual({ preset: 'careful', levels: PRESET_LEVELS.careful, planFirst: true });
    });
  });

  describe('PRESET_LEVELS', () => {
    it('never lets a preset change a type, skill or rule without asking', () => {
      // Arrange
      const presets = Object.values(PRESET_LEVELS);

      // Act
      const shaping = presets.map((levels) => levels.shape);

      // Assert
      expect({ shaping, rows: ACTION_KINDS.length }).toEqual({
        shaping: ['ask', 'ask', 'ask'],
        rows: 10,
      });
    });
  });
});
