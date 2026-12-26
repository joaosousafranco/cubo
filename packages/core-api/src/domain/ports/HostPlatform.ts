/** The system the office runs on. */
export abstract class HostPlatform {
  /** Whether it is Windows, where a colon in a file name reaches an NTFS data stream. */
  abstract isWindows(): boolean;
}
