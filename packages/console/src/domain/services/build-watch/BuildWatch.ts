import type { BrowserTab } from '../../ports/BrowserTab';

/** What the tab does about the build the office serves. */
export type BuildChange = 'current' | 'reloading' | 'offer';

/**
 * Keeps the tab on the console build the office serves. The page names the build it came from; when the office serves
 * another (it was updated), the tab reloads itself, unless the person is writing in a box or has a dialog open: then it
 * offers to reload instead. The reloaded page names the new build, so the tab reloads once per update.
 */
export class BuildWatch {
  constructor(private readonly tab: BrowserTab) {}

  see(buildId: string | undefined): BuildChange {
    const loaded = this.tab.loadedBuild();
    if (!buildId || !loaded || buildId === loaded) return 'current';
    if (this.tab.typing() || this.tab.dialogOpen()) return 'offer';
    this.tab.reload();
    return 'reloading';
  }

  reload(): void {
    this.tab.reload();
  }
}
