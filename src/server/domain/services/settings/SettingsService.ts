import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { PreferenceKey } from '#shared/kernel/Preferences';

import type { InvalidSettingsFailure } from '../../models/office/failures/InvalidSettingsFailure';
import { DEFAULT_SETTINGS, type OfficeSettings, updateSettings } from '../../models/office/OfficeSettings';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { SettingsStore } from '../../ports/SettingsStore';
import type { SettingsProvider } from '../tasks/TaskRunner';

export class SettingsService implements SettingsProvider {
  private settings: OfficeSettings = DEFAULT_SETTINGS;

  constructor(
    private readonly store: SettingsStore,
    private readonly events: OfficeEvents,
  ) {}

  current(): OfficeSettings {
    return this.settings;
  }

  async load(): Promise<Result<OfficeSettings, StorageFailure>> {
    const [stored, failure] = await this.store.load();
    if (failure) return Fail(failure);
    this.settings = { ...DEFAULT_SETTINGS, ...stored };
    return Ok(this.settings);
  }

  /**
   * Keeps one of the person's preferences, or forgets it. It changes nothing anyone sees now, so nobody is told; the next
   * snapshot carries it.
   */
  async keepPreference(key: PreferenceKey, value: string | null): Promise<Result<void, StorageFailure>> {
    const { [key]: _old, ...others } = this.settings.preferences ?? {};
    const next = { ...this.settings, preferences: value === null ? others : { ...others, [key]: value } };
    const [, failure] = await this.store.save(next);
    if (failure) return Fail(failure);
    this.settings = next;
    return Ok(undefined);
  }

  async update(
    changes: Partial<OfficeSettings>,
  ): Promise<Result<OfficeSettings, InvalidSettingsFailure | StorageFailure>> {
    const [next, invalid] = updateSettings(this.settings, changes);
    if (invalid) return Fail(invalid);
    const [, failure] = await this.store.save(next);
    if (failure) return Fail(failure);
    this.settings = next;
    this.events.publish({ type: 'office.changed' });
    return Ok(next);
  }
}
