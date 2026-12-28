import { NodeHostPlatform } from './NodeHostPlatform';

describe('NodeHostPlatform', () => {
  it('says whether this process runs on Windows', () => {
    // Arrange
    const platform = new NodeHostPlatform();

    // Act
    const windows = platform.isWindows();

    // Assert
    expect(windows).toBe(process.platform === 'win32');
  });

  it('says whether this process runs on macOS', () => {
    // Arrange
    const platform = new NodeHostPlatform();

    // Act
    const mac = platform.isMac();

    // Assert
    expect(mac).toBe(process.platform === 'darwin');
  });
});
