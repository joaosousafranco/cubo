import { FolderNotReadableFailure } from './FolderNotReadableFailure';

describe('FolderNotReadableFailure', () => {
  it('carries the command that gives the person the folder back, where their system has one', () => {
    // Arrange
    const fix = `sudo chown -R "$USER" '/srv/notes' && sudo chmod -R u+rwX '/srv/notes'`;

    // Act
    const linux = new FolderNotReadableFailure('/srv/notes', 'linux', fix);
    const windows = new FolderNotReadableFailure('C:\\notes', 'windows');

    // Assert
    expect({ linux: { ...linux }, windows: { ...windows } }).toEqual({
      linux: { name: 'FolderNotReadableFailure', path: '/srv/notes', why: 'linux', fix },
      windows: { name: 'FolderNotReadableFailure', path: 'C:\\notes', why: 'windows' },
    });
  });
});
