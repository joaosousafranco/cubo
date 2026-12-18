import type { PreferenceKey } from '@cubo/contract/kernel/Preferences';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { InvalidSettingsFailure } from '../../models/InvalidSettingsFailure';
import { DEFAULT_SETTINGS, type OfficeSettings } from '../../models/OfficeSettings';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsRules } from '../../models/SettingsRules';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsStore } from '../../ports/SettingsStore';

/** The office's settings: kept, changed by the user, and read by every service as they are now. */
@Injectable()
export class SettingsService {
  private settings: OfficeSettings = DEFAULT_SETTINGS;

  constructor(
    private readonly store: SettingsStore,
    private readonly events: OfficeEvents,
    private readonly settingsRules: SettingsRules,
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
  async keepPreference(
    key: PreferenceKey,
    value: string | null,
  ): Promise<Result<void, StorageFailure>> {
    const { [key]: _old, ...others } = this.settings.preferences ?? {};
    const next = {
      ...this.settings,
      preferences: value === null ? others : { ...others, [key]: value },
    };
    const [, failure] = await this.store.save(next);
    if (failure) return Fail(failure);
    this.settings = next;
    return Ok(undefined);
  }

  async update(
    changes: Partial<OfficeSettings>,
  ): Promise<Result<OfficeSettings, InvalidSettingsFailure | StorageFailure>> {
    const [next, invalid] = this.settingsRules.updateSettings(this.settings, changes);
    if (invalid) return Fail(invalid);
    const [, failure] = await this.store.save(next);
    if (failure) return Fail(failure);
    this.settings = next;
    this.events.publish({ type: 'office.changed' });
    return Ok(next);
  }
}
