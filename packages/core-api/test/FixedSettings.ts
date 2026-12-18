import { DEFAULT_SETTINGS, type OfficeSettings } from '../src/domain/models/OfficeSettings';
import { SettingsService } from '../src/domain/services/settings-service/SettingsService';
import { InMemorySettingsStore } from './InMemorySettingsStore';
import { TestModels } from './TestModels';
import { RecordingEvents } from './TestSystem';

const models = new TestModels();

/** The office's settings as a test sets them: whatever `value` holds now, without loading or saving. */
export class FixedSettings extends SettingsService {
  constructor(public value: OfficeSettings = DEFAULT_SETTINGS) {
    super(new InMemorySettingsStore(), new RecordingEvents(), models.settingsRules);
  }

  override current(): OfficeSettings {
    return this.value;
  }
}
