import { SUGGESTED } from './SuggestedStyle';

/*
 * A suggested place can sit in a row that clips what overflows it (the side pane's sections are as tall as their row,
 * which scrolls), so its ring is drawn inside it, never around it. Its pulse (.suggest-pulse in global.css) stays inside
 * the same way; the test setup gives CSS files no content, so the browser check covers that one.
 */
describe('SUGGESTED', () => {
  it('draws its still ring inside the place, so a row that clips does not cut it', () => {
    // Arrange
    const classes = SUGGESTED.split(' ');

    // Act
    const ring = classes.filter((name) => name.startsWith('ring'));

    // Assert
    expect(ring).toEqual(['ring-2', 'ring-inset', 'ring-primary/50']);
  });
});
