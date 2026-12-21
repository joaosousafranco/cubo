import type { BrowserTab } from '../../ports/BrowserTab';
import { BuildWatch } from './BuildWatch';

function aTab(typing = false) {
  const tab = { typing: vi.fn(() => typing), reload: vi.fn() } satisfies BrowserTab;
  return { tab, watch: new BuildWatch(tab) };
}

describe('BuildWatch', () => {
  it('takes the first build it sees as the one the tab loaded, and stays while the office serves it', () => {
    // Arrange
    const { tab, watch } = aTab();

    // Act
    const seen = [watch.see(undefined), watch.see('build-1'), watch.see('build-1')];

    // Assert
    expect({ seen, reloads: tab.reload.mock.calls.length }).toEqual({
      seen: ['current', 'current', 'current'],
      reloads: 0,
    });
  });

  it('reloads the tab once the office serves another build', () => {
    // Arrange
    const { tab, watch } = aTab();
    watch.see('build-1');

    // Act
    const change = watch.see('build-2');

    // Assert
    expect({ change, reloads: tab.reload.mock.calls.length }).toEqual({
      change: 'reloading',
      reloads: 1,
    });
  });

  it('offers to reload instead while the person writes in a box, and reloads when they ask', () => {
    // Arrange
    const { tab, watch } = aTab(true);
    watch.see('build-1');

    // Act
    const change = watch.see('build-2');
    const before = tab.reload.mock.calls.length;
    watch.reload();

    // Assert
    expect({ change, before, after: tab.reload.mock.calls.length }).toEqual({
      change: 'offer',
      before: 0,
      after: 1,
    });
  });

  it('never reloads an office that serves no build, as in dev', () => {
    // Arrange
    const { tab, watch } = aTab();

    // Act
    const seen = [watch.see(undefined), watch.see(undefined)];

    // Assert
    expect({ seen, reloads: tab.reload.mock.calls.length }).toEqual({
      seen: ['current', 'current'],
      reloads: 0,
    });
  });
});
