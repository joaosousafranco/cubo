import { buttonOf, keyInput, modifiersOf, pointOn } from './BrowserInputs';

const NONE = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

describe('BrowserInputs', () => {
  it.each([
    [NONE, 0],
    [{ ...NONE, altKey: true }, 1],
    [{ ...NONE, ctrlKey: true, shiftKey: true }, 10],
    [{ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true }, 15],
  ])('counts the keys held as %j', (keys, modifiers) => {
    // Act
    const counted = modifiersOf(keys);

    // Assert
    expect(counted).toBe(modifiers);
  });

  it.each([
    [0, 'left'],
    [1, 'middle'],
    [2, 'right'],
    [3, 'none'],
  ])('names mouse button %i', (button, name) => {
    // Act
    const named = buttonOf(button);

    // Assert
    expect(named).toBe(name);
  });

  it.each([
    [
      'a picture the size of the page',
      { left: 10, top: 20, width: 800, height: 600 },
      [410, 320],
      { x: 400, y: 300 },
    ],
    [
      'a picture half the size, centred',
      { left: 0, top: 0, width: 400, height: 400 },
      [200, 200],
      { x: 400, y: 300 },
    ],
    [
      'a picture with no size yet',
      { left: 0, top: 0, width: 0, height: 0 },
      [5, 6],
      { x: 405, y: 306 },
    ],
  ])('finds the page point on %s', (_name, rect, [x, y], point) => {
    // Act
    const found = pointOn(rect, { width: 800, height: 600 }, x ?? 0, y ?? 0);

    // Assert
    expect(found).toEqual(point);
  });

  it.each([
    [{ ...NONE, key: 'a', code: 'KeyA', keyCode: 65 }, 'keyDown', { text: 'a', modifiers: 0 }],
    [
      { ...NONE, shiftKey: true, key: 'A', code: 'KeyA', keyCode: 65 },
      'keyDown',
      { text: 'A', modifiers: 8 },
    ],
    [{ ...NONE, ctrlKey: true, key: 'c', code: 'KeyC', keyCode: 67 }, 'keyDown', { modifiers: 2 }],
    [{ ...NONE, metaKey: true, key: 'v', code: 'KeyV', keyCode: 86 }, 'keyUp', { modifiers: 4 }],
    [{ ...NONE, key: 'Enter', code: 'Enter', keyCode: 13 }, 'keyDown', { modifiers: 0 }],
  ] as const)('passes on %j', (event, type, expected) => {
    // Act
    const input = keyInput(event, type);

    // Assert
    expect(input).toEqual({
      kind: 'key',
      type,
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      ...expected,
    });
  });
});
