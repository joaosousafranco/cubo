import { describe, expect, it } from 'vitest';

import { ADDRESS_LOGIN } from './AddressLogin';

describe('ADDRESS_LOGIN', () => {
  it.each<[string, string]>([
    ['ssh://ada:secret@example.com/x', 'ssh://example.com/x'],
    ['FTP://ada:secret@example.com/x', 'FTP://example.com/x'],
    ['postgres://ada:p@ss@db.example.com:5432/x', 'postgres://db.example.com:5432/x'],
    ['HtTpS://ada@example.com', 'HtTpS://example.com'],
    ['database://ada:secret@example.com', 'database://example.com'],
    ['view-source:https://ada:secret@example.com/x', 'view-source:https://example.com/x'],
    [
      'View-Source:view-source:http://ada@example.com',
      'View-Source:view-source:http://example.com',
    ],
  ])('takes the login before the host out of %s', (address, shown) => {
    // Act
    const answer = address.replace(ADDRESS_LOGIN, '$1');

    // Assert
    expect(answer).toBe(shown);
  });

  it.each([
    'javascript://%0aalert(1)//@x',
    'JavaScript://a@b%0Aalert(1)',
    'data://a@b,text',
    'https://example.com/?to=x://ada:secret@host',
    'https://example.com/a@b',
    'https://example.com#x://a@b',
    'https://evil.example\\@good.example',
    'mailto:ada@example.com',
    'see ssh://ada@example.com',
    'view-source:javascript://a@b%0Aalert(1)',
    'view-source:view-source:data://a@b,text',
  ])('leaves %s as it is', (address) => {
    // Act
    const answer = address.replace(ADDRESS_LOGIN, '$1');

    // Assert
    expect(answer).toBe(address);
  });
});
