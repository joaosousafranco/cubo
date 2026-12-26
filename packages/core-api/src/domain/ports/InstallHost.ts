/** What the office needs to know of this system to plan an install, without running anything. */
export abstract class InstallHost {
  /** Whether a graphical session exists, where the system's consent dialog can be shown. */
  abstract hasDesktopSession(): boolean;

  /** Whether the system program is at its fixed place. It is not run. */
  abstract hasProgram(program: string): Promise<boolean>;

  /** The hosts the system's package sources fetch from: the mirrors the person's system already uses. */
  abstract aptMirrorHosts(): Promise<readonly string[]>;

  /** The text of the system's release file; nothing when there is none. */
  abstract osRelease(): Promise<string | undefined>;
}
