/** The system the office runs on. */
export abstract class HostPlatform {
  /** Whether it is Windows, where a colon in a file name reaches an NTFS data stream. */
  abstract isWindows(): boolean;
  /** Whether it is macOS, where, as on Windows, a folder is the same folder in another case. */
  abstract isMac(): boolean;
}
