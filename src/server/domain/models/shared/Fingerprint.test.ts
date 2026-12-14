import { describe, expect, it } from 'vitest';

import { fingerprint } from './Fingerprint';

describe('fingerprint', () => {
  it('is eight hex digits that follow the text', () => {
    // Arrange
    const text = 'Review a change';

    // Act
    const once = fingerprint(text);
    const again = fingerprint(text);
    const other = fingerprint(`${text}.`);

    // Assert
    expect(once).toMatch(/^[0-9a-f]{8}$/);
    expect(again).toBe(once);
    expect(other).not.toBe(once);
  });

  it('pads a small hash with zeros', () => {
    // Arrange
    const empty = '';

    // Act
    const value = fingerprint(empty);

    // Assert
    expect(value).toBe('811c9dc5');
  });
});
