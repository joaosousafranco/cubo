import { DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import { TestModels } from '../../../test/TestModels';

import { InvalidSettingsFailure } from './InvalidSettingsFailure';
import { DEFAULT_SETTINGS } from './OfficeSettings';

const models = new TestModels();

describe('SettingsRules', () => {
  it('applies valid changes', () => {
    const [settings] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, {
      maxWorking: 8,
      autoHire: false,
    });

    expect(settings).toEqual({ ...DEFAULT_SETTINGS, maxWorking: 8, autoHire: false });
  });

  it.each([0, 21, 2.5])('refuses %s people working at once', (maxWorking) => {
    const [, failure] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, { maxWorking });

    expect(failure).toEqual(
      new InvalidSettingsFailure('People working at once is between 1 and 20.'),
    );
  });

  it('refuses a blank office harness', () => {
    const [, failure] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, {
      officeHarnessId: ' ',
    });

    expect(failure).toEqual(
      new InvalidSettingsFailure('The office needs a harness to ask its own questions through.'),
    );
  });

  it('refuses a mid-turn limit below the between-turns limit while both are on', () => {
    // Act
    const [, failure] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, {
      compaction: {
        betweenTurns: { enabled: true, tokens: 200_000 },
        midTurn: { enabled: true, tokens: 150_000 },
      },
    });

    // Assert
    expect(failure).toEqual(
      new InvalidSettingsFailure('The mid-turn limit is at least the between-turns limit.'),
    );
  });

  it.each([9_999, 150_000.5])('refuses a compaction limit of %s tokens', (tokens) => {
    // Act
    const [, failure] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, {
      compaction: { ...DEFAULT_COMPACTION, betweenTurns: { enabled: true, tokens } },
    });

    // Assert
    expect(failure).toEqual(
      new InvalidSettingsFailure('A compaction limit is a whole number of at least 10,000 tokens.'),
    );
  });

  it('accepts a mid-turn limit below the between-turns limit when one is off', () => {
    // Arrange
    const compaction = {
      betweenTurns: { enabled: false, tokens: 200_000 },
      midTurn: { enabled: true, tokens: 150_000 },
    };

    // Act
    const [settings] = models.settingsRules.updateSettings(DEFAULT_SETTINGS, { compaction });

    // Assert
    expect(settings?.compaction).toEqual(compaction);
  });

  it('compacts at 150k between turns and 200k mid-turn by default', () => {
    // Assert
    expect(DEFAULT_SETTINGS.compaction).toEqual(DEFAULT_COMPACTION);
  });
});
