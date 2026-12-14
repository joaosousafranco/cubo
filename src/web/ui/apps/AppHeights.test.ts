import {
  APP_HEIGHTS_KEY,
  appHeight,
  keptAppHeight,
  maxAppHeight,
  readAppHeights,
  withAppHeight,
  writeAppHeights,
} from './AppHeights';

describe('AppHeights', () => {
  it('keeps a height per app and place, and forgets one set back to the default', () => {
    // Arrange
    const heights = withAppHeight(withAppHeight({}, 'app-1', 'dialog', 600), 'app-1', 'dock', 700);

    // Act
    writeAppHeights(localStorage, withAppHeight(heights, 'app-2', 'dialog', 500));
    const kept = readAppHeights(localStorage);
    const reset = withAppHeight(kept, 'app-1', 'dock', undefined);

    // Assert
    expect({
      kept,
      reset,
      dialog: keptAppHeight(kept, 'app-1', 'dialog', 900),
      dock: keptAppHeight(kept, 'app-1', 'dock', 900),
      other: keptAppHeight(kept, 'app-3', 'dock', 900),
      shorterWindow: keptAppHeight(kept, 'app-1', 'dock', 650),
    }).toEqual({
      kept: { 'dialog:app-1': 600, 'dock:app-1': 700, 'dialog:app-2': 500 },
      reset: { 'dialog:app-1': 600, 'dialog:app-2': 500 },
      dialog: 600,
      dock: 700,
      other: 448,
      shorterWindow: 650,
    });
  });

  it('keeps a height between the least and the window, never under the least in a short window', () => {
    // Act
    const heights = [appHeight(100, 900), appHeight(500.4, 900), appHeight(2000, 900), appHeight(2000, 200)];

    // Assert
    expect({ heights, max: [maxAppHeight(900), maxAppHeight(200)] }).toEqual({
      heights: [384, 500, 900, 384],
      max: [900, 384],
    });
  });

  it('reads nothing kept, or nothing sensible, as no heights', () => {
    // Arrange
    const read = (kept: string | null) => readAppHeights({ getItem: (key) => (key === APP_HEIGHTS_KEY ? kept : null) });

    // Act
    const heights = [read(null), read('not json'), read('3'), read('{"dialog:app-1":"tall","dock:app-1":500}')];

    // Assert
    expect(heights).toEqual([{}, {}, {}, { 'dock:app-1': 500 }]);
  });
});
