import {
  appHeight,
  chosenAppHeight,
  fittedHeight,
  maxAppHeight,
  readAppHeights,
  withAppHeight,
} from './AppHeights';

describe('AppHeights', () => {
  it('keeps a height per app and place, and forgets one set back to the default', () => {
    // Arrange
    const heights = withAppHeight(withAppHeight({}, 'app-1', 'dialog', 600), 'app-1', 'dock', 700);

    // Act
    const kept = readAppHeights(JSON.stringify(withAppHeight(heights, 'app-2', 'dialog', 500)));
    const reset = withAppHeight(kept, 'app-1', 'dock', undefined);

    // Assert
    expect({
      kept,
      reset,
      dialog: chosenAppHeight(kept, 'app-1', 'dialog'),
      dock: chosenAppHeight(kept, 'app-1', 'dock'),
      other: chosenAppHeight(kept, 'app-3', 'dock'),
    }).toEqual({
      kept: { 'dialog:app-1': 600, 'dock:app-1': 700, 'dialog:app-2': 500 },
      reset: { 'dialog:app-1': 600, 'dialog:app-2': 500 },
      dialog: 600,
      dock: 700,
      other: undefined,
    });
  });

  it('fits a height into the window when nothing is measured, and else into the room beside the commands', () => {
    // Act
    const fitted = [
      fittedHeight(undefined, 'dock', 900, undefined),
      fittedHeight(700, 'dock', 650, undefined),
      fittedHeight(undefined, 'dialog', 800, { free: 560, rem: 16 }),
      fittedHeight(600, 'dialog', 800, { free: 560, rem: 16 }),
      fittedHeight(600, 'dialog', 300, { free: 100, rem: 16 }),
      fittedHeight(undefined, 'dialog', 800, { free: 50, rem: 16 }),
    ];

    // Assert
    expect(fitted).toEqual([
      { height: 448, min: 384, max: 900 },
      { height: 650, min: 384, max: 650 },
      { height: 368, min: 368, max: 448 },
      { height: 448, min: 368, max: 448 },
      // A short window leaves the commands its share of it rather than their rows.
      { height: 10, min: 10, max: 10 },
      { height: 0, min: 0, max: 0 },
    ]);
  });

  it('keeps a height between the least and the window, never under the least in a short window', () => {
    // Act
    const heights = [
      appHeight(100, 900),
      appHeight(500.4, 900),
      appHeight(2000, 900),
      appHeight(2000, 200),
    ];

    // Assert
    expect({ heights, max: [maxAppHeight(900), maxAppHeight(200)] }).toEqual({
      heights: [384, 500, 900, 384],
      max: [900, 384],
    });
  });

  it('reads nothing kept, or nothing sensible, as no heights', () => {
    // Act
    const heights = [null, 'not json', '3', '{"dialog:app-1":"tall","dock:app-1":500}'].map(
      readAppHeights,
    );

    // Assert
    expect(heights).toEqual([{}, {}, {}, { 'dock:app-1': 500 }]);
  });
});
