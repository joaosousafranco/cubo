import { OsRelease } from './OsRelease';

describe('OsRelease', () => {
  it.each([
    [
      'Ubuntu',
      'NAME="Ubuntu"\nID=ubuntu\nID_LIKE=debian\nVERSION_ID="24.04"\n',
      'ubuntu',
      'ubuntu',
    ],
    ['Debian', 'ID=debian\nPRETTY_NAME="Debian GNU/Linux 12"\n', 'debian', 'debian'],
    ['Mint, based on both', "ID=linuxmint\nID_LIKE='ubuntu debian'\n", 'linuxmint', 'ubuntu'],
    ['a Debian derivative', 'ID=raspbian\r\nID_LIKE=debian\r\n', 'raspbian', 'debian'],
  ])('reads %s as taking its packages from %s’s archive', (_name, contents, id, archive) => {
    // Act
    const distribution = new OsRelease().parse(contents);

    // Assert
    expect(distribution.id).toBe(id);
    expect(distribution.archive).toBe(archive);
  });

  it.each([
    ['Fedora', 'ID=fedora\nID_LIKE="rhel centos"\n'],
    ['an empty file', ''],
    ['comments and lines without a value', '# ID=debian\nnonsense\nid=debian\n'],
  ])('gives no archive for %s', (_name, contents) => {
    // Act
    const distribution = new OsRelease().parse(contents);

    // Assert
    expect(distribution.archive).toBeUndefined();
  });

  it('reads an id in any case and an unterminated quote as it is', () => {
    // Act
    const distribution = new OsRelease().parse('ID="Ubuntu"\nID_LIKE="debian\n');

    // Assert
    expect(distribution).toEqual({ id: 'ubuntu', idLike: ['"debian'], archive: 'ubuntu' });
  });
});
