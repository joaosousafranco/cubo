import { TestModels } from '../../../test/TestModels';
import { MAX_INSTALL_DETAIL } from './InstallerOutput';

const { installerOutput } = new TestModels();

const PERSON = { home: '/Users/ada', user: 'ada' };

describe('InstallerOutput', () => {
  it('takes out terminal sequences, control and direction characters, and keeps the lines', () => {
    // Arrange
    const raw =
      '\u001b[31mError\u001b[0m\u001b]0;title\u0007: no\u202e bottle\u200b\u0000\r\nfetch 10%\rfetch 100%';

    // Act
    const clean = installerOutput.clean(raw, PERSON, []);

    // Assert
    expect(clean).toBe('Error: no bottle\nfetch 10%\nfetch 100%');
  });

  it('hides secrets, also one a colour code split, the office’s own and a URL’s password', () => {
    // Arrange
    const raw = [
      'got ghp_0123456789\u001b[1m0123456789abcd',
      'office-own-value',
      'https://someone:hunter2@example.com/repo',
    ].join('\n');

    // Act
    const clean = installerOutput.clean(raw, PERSON, ['office-own-value']);

    // Assert
    expect(clean).toBe('got [hidden]\n[hidden]\nhttps://[hidden]@example.com/repo');
  });

  it.each([
    ['a slash in the password', 'https://bob:pa/ss@example.com/repo'],
    ['an @ in the password', 'https://bob:p@ss@example.com/repo'],
    ['digits and a slash that read as a port', 'https://bob:123/pa@example.com/repo'],
  ])('hides a URL’s whole login, with %s', (_name, url) => {
    // Act
    const clean = installerOutput.clean(`from ${url} failed`, PERSON, []);

    // Assert
    expect(clean).toBe('from https://[hidden]@example.com/repo failed');
  });

  it('leaves a URL with a port and no login as it is', () => {
    // Act
    const clean = installerOutput.clean('from https://example.com:8080/a now', PERSON, []);

    // Assert
    expect(clean).toBe('from https://example.com:8080/a now');
  });

  it('writes the home folder as ~ and hides the user name as a word, not inside another', () => {
    // Arrange
    const raw = 'cannot write /Users/ada/Library (owner ada, ADA_HOME) in Canada';

    // Act
    const clean = installerOutput.clean(raw, PERSON, []);

    // Assert
    expect(clean).toBe('cannot write ~/Library (owner [user], [user]_HOME) in Canada');
  });

  it('leaves the text alone when the account has no name or home to hide', () => {
    // Act
    const clean = installerOutput.clean('no formula / here', { home: '/', user: '' }, []);

    // Assert
    expect(clean).toBe('no formula / here');
  });

  it('keeps the last 500 characters, cut after hiding and never through a character', () => {
    // Arrange
    const tail = `~/bin ${'😀'.repeat(MAX_INSTALL_DETAIL - 6)}`;
    const raw = `${'x'.repeat(600)} ${tail.replace('~', '/Users/ada')}`;

    // Act
    const clean = installerOutput.clean(raw, PERSON, []);

    // Assert
    expect(clean).toBe(tail);
  });
});
