import type { BrowserTab } from '../../ports/BrowserTab';

/** What the tab does about the build the office serves. */
export type BuildChange = 'current' | 'reloading' | 'offer';

/**
 * Keeps the tab on the console build the office serves. The first build the tab sees is the one it loaded; when the
 * office later serves another (it was updated), the tab reloads itself, unless the person is writing in a box: then it
 * offers to reload instead. A reloaded tab takes the build it then sees as its own, so it reloads once per update.
 */
export class BuildWatch {
  private loaded?: string;

  constructor(private readonly tab: BrowserTab) {}

  see(buildId: string | undefined): BuildChange {
    if (!buildId) return 'current';
    this.loaded ??= buildId;
    if (buildId === this.loaded) return 'current';
    if (this.tab.typing()) return 'offer';
    this.tab.reload();
    return 'reloading';
  }

  reload(): void {
    this.tab.reload();
  }
}
