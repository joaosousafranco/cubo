import { testOffice } from '../../../test/TestOffice';
import { InvalidSettingsFailure } from '../../models/office/failures/InvalidSettingsFailure';
import { DEFAULT_SETTINGS } from '../../models/office/OfficeSettings';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';

const STORAGE = new StorageFailure('disk full');

describe('SettingsService', () => {
  describe('happy path', () => {
    it('starts from the defaults', async () => {
      const office = testOffice();

      const [settings] = await office.settingsService.load();

      expect(settings).toEqual(DEFAULT_SETTINGS);
      expect(office.settingsService.current()).toEqual(DEFAULT_SETTINGS);
    });

    it('loads stored settings over the defaults', async () => {
      const office = testOffice();
      office.settingsStore.stored = { ...DEFAULT_SETTINGS, maxWorking: 8 };

      await office.settingsService.load();

      expect(office.settingsService.current().maxWorking).toBe(8);
    });

    it('saves valid changes and announces them', async () => {
      const office = testOffice();

      const [settings] = await office.settingsService.update({ autoHire: false });

      expect(settings).toEqual({ ...DEFAULT_SETTINGS, autoHire: false });
      expect(office.settingsStore.stored).toEqual(settings);
      expect(office.events.ofType('office.changed')).toHaveLength(1);
    });
  });

  describe('preferences', () => {
    it('keeps and forgets the person’s preferences quietly', async () => {
      // Arrange
      const office = testOffice();

      // Act
      await office.settingsService.keepPreference('theme', 'dark');
      await office.settingsService.keepPreference('lastFloor', 'floor-1');
      await office.settingsService.keepPreference('theme', null);

      // Assert
      expect({
        kept: office.settingsService.current().preferences,
        stored: office.settingsStore.stored?.preferences,
        told: office.events.ofType('office.changed').length,
      }).toEqual({ kept: { lastFloor: 'floor-1' }, stored: { lastFloor: 'floor-1' }, told: 0 });
    });

    it('reports a preference it cannot store, and keeps what it had', async () => {
      // Arrange
      const office = testOffice();
      office.settingsStore.failure = STORAGE;

      // Act
      const [, failure] = await office.settingsService.keepPreference('theme', 'dark');

      // Assert
      expect({ failure, kept: office.settingsService.current().preferences }).toEqual({
        failure: STORAGE,
        kept: undefined,
      });
    });
  });

  describe('error handling', () => {
    it('refuses invalid changes', async () => {
      const office = testOffice();

      const [, failure] = await office.settingsService.update({ maxWorking: 0 });

      expect(failure).toEqual(new InvalidSettingsFailure('People working at once is between 1 and 20.'));
    });

    it('reports storage failures and keeps the current settings', async () => {
      const office = testOffice();
      office.settingsStore.failure = STORAGE;

      const [, loadFailure] = await office.settingsService.load();
      const [, saveFailure] = await office.settingsService.update({ autoHire: false });

      expect(loadFailure).toEqual(STORAGE);
      expect(saveFailure).toEqual(STORAGE);
      expect(office.settingsService.current()).toEqual(DEFAULT_SETTINGS);
    });
  });
});
