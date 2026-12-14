import { tierChoice, tierOf } from './Models';

describe('Models', () => {
  it('writes a tier as a choice and reads it back', () => {
    // Act
    const read = { pro: tierOf(tierChoice('pro')), lite: tierOf(tierChoice('lite')), model: tierOf('opus') };

    // Assert
    expect(read).toEqual({ pro: 'pro', lite: 'lite', model: undefined });
  });
});
