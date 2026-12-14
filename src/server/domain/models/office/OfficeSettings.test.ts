import { InvalidSettingsFailure } from './failures/InvalidSettingsFailure';
import { DEFAULT_SETTINGS, updateSettings } from './OfficeSettings';

describe('OfficeSettings', () => {
  it('applies valid changes', () => {
    const [settings] = updateSettings(DEFAULT_SETTINGS, { maxWorking: 8, autoHire: false });

    expect(settings).toEqual({ ...DEFAULT_SETTINGS, maxWorking: 8, autoHire: false });
  });

  it.each([0, 21, 2.5])('refuses %s people working at once', (maxWorking) => {
    const [, failure] = updateSettings(DEFAULT_SETTINGS, { maxWorking });

    expect(failure).toEqual(new InvalidSettingsFailure('People working at once is between 1 and 20.'));
  });

  it('refuses a blank office harness', () => {
    const [, failure] = updateSettings(DEFAULT_SETTINGS, { officeHarnessId: ' ' });

    expect(failure).toEqual(new InvalidSettingsFailure('The office needs a harness to ask its own questions through.'));
  });
});
