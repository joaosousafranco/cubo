import type { BrowserTab } from '../../ports/BrowserTab';
import { BuildWatch } from './BuildWatch';

/** A tab whose page names `build-1`, or the build given (none, with an empty name). */
function aTab({ loaded = 'build-1', typing = false, dialogOpen = false } = {}) {
  const tab = {
    loadedBuild: () => loaded || undefined,
    typing: () => typing,
    dialogOpen: () => dialogOpen,
    reload: vi.fn(),
  } satisfies BrowserTab;
  return { tab, watch: new BuildWatch(tab) };
}

describe('BuildWatch', () => {
  it('stays while the office serves the build the page names, whatever snapshot came first', () => {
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

  it('reloads the tab when the office serves another build than the page names, also on the first snapshot', () => {
    // Arrange
    const { tab, watch } = aTab();

    // Act
    const change = watch.see('build-2');

    // Assert
    expect({ change, reloads: tab.reload.mock.calls.length }).toEqual({
      change: 'reloading',
      reloads: 1,
    });
  });

  it.each([
    ['writes in a box', { typing: true }],
    ['has a dialog open', { dialogOpen: true }],
  ])('offers to reload instead while the person %s, and reloads when they ask', (_, busy) => {
    // Arrange
    const { tab, watch } = aTab(busy);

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

  it('never reloads a page that names no build, as in dev', () => {
    // Arrange
    const { tab, watch } = aTab({ loaded: '' });

    // Act
    const seen = [watch.see(undefined), watch.see('build-2')];

    // Assert
    expect({ seen, reloads: tab.reload.mock.calls.length }).toEqual({
      seen: ['current', 'current'],
      reloads: 0,
    });
  });
});
