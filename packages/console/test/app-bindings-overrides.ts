import { type BindingType, createBindingsOverrides } from '@jsfsi-core/ts-react';
import { LocalStore } from '../src/adapters/local-store/LocalStore';
import { OfficeStateChanges } from '../src/domain/models/OfficeStateChanges';
import { SnapshotSharing } from '../src/domain/models/SnapshotSharing';
import { OfficeStore } from '../src/domain/services/office-store/OfficeStore';
import { PreferencesService } from '../src/domain/services/preferences-service/PreferencesService';
import { AppBindings } from '../src/ui/app/AppBindings';
import { FakeBrowserStreams } from './FakeBrowserStreams';
import { FakeFramePainter } from './FakeFramePainter';
import { FakeOfficeClient } from './FakeOfficeClient';

const overridesOf = createBindingsOverrides(AppBindings);

// Unless a test binds its own, the office and the preferences talk to a fake office that answers every command
// with nothing, so no test reaches the network.
const QUIET_OFFICE: BindingType<unknown> = {
  type: OfficeStore,
  dynamicValue: () =>
    new OfficeStore(
      new FakeOfficeClient(),
      new OfficeStateChanges(new SnapshotSharing()),
      new FakeBrowserStreams(),
      new FakeFramePainter(),
    ),
};

const QUIET_PREFERENCES: BindingType<unknown> = {
  type: PreferencesService,
  dynamicValue: () => new PreferencesService(new LocalStore(localStorage), new FakeOfficeClient()),
};

export const AppBindingsOverrides = ({
  overrides,
}: {
  overrides: readonly BindingType<unknown>[];
}): BindingType<unknown>[] =>
  overridesOf({ overrides: [...overrides, QUIET_OFFICE, QUIET_PREFERENCES] });
