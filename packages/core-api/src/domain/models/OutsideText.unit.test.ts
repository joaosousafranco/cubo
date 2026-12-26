import { OutsideText } from './OutsideText';

const outside = new OutsideText();

describe('OutsideText', () => {
  it('strips control, format, private-use and separator characters, and keeps line breaks and tabs', () => {
    // Arrange & Act
    const text = outside.clean('a\u0007​‮\u{E0041} ️­b\n\tc');

    // Assert
    expect(text).toBe('ab\n\tc');
  });

  it('cuts by code point, never between the halves of a surrogate pair', () => {
    // Arrange & Act
    const text = outside.clean('😀'.repeat(10), 3);

    // Assert
    expect(text).toBe('😀😀😀');
  });

  it('cuts to a thousand code points unless told otherwise', () => {
    // Arrange & Act
    const text = outside.clean('x'.repeat(1500));

    // Assert
    expect(text).toHaveLength(1000);
  });
});
