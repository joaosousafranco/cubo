import { WebKeys } from './WebKeys';

const keys = new WebKeys();
const keyStrokes = (combination: string) => keys.keyStrokes(combination);

describe('WebKeys', () => {
  it('presses a named key, which types what it types', () => {
    // Act
    const strokes = keyStrokes('Enter');

    // Assert
    expect(strokes).toEqual([
      {
        kind: 'key',
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        modifiers: 0,
        text: '\r',
      },
      { kind: 'key', type: 'keyUp', key: 'Enter', code: 'Enter', keyCode: 13, modifiers: 0 },
    ]);
    expect(keys.enter).toEqual(strokes);
  });

  it('presses keys that type nothing, a space and the function keys', () => {
    // Act
    const pressed = ['Backspace', 'Space', 'F12', 'Shift+Tab'].map((key) => keyStrokes(key)?.[0]);

    // Assert
    expect(pressed).toEqual([
      {
        kind: 'key',
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        keyCode: 8,
        modifiers: 0,
      },
      {
        kind: 'key',
        type: 'keyDown',
        key: ' ',
        code: 'Space',
        keyCode: 32,
        modifiers: 0,
        text: ' ',
      },
      { kind: 'key', type: 'keyDown', key: 'F12', code: 'F12', keyCode: 123, modifiers: 0 },
      { kind: 'key', type: 'keyDown', key: 'Tab', code: 'Tab', keyCode: 9, modifiers: 8 },
    ]);
    expect(keys.backspace[0]).toEqual(pressed[0]);
  });

  it('types letters, capitals with Shift, digits and other characters', () => {
    // Act
    const pressed = ['a', 'Shift+a', '7', '+', 'é'].map((key) => keyStrokes(key)?.[0]);

    // Assert
    expect(pressed).toEqual([
      {
        kind: 'key',
        type: 'keyDown',
        key: 'a',
        code: 'KeyA',
        keyCode: 65,
        modifiers: 0,
        text: 'a',
      },
      {
        kind: 'key',
        type: 'keyDown',
        key: 'A',
        code: 'KeyA',
        keyCode: 65,
        modifiers: 8,
        text: 'A',
      },
      {
        kind: 'key',
        type: 'keyDown',
        key: '7',
        code: 'Digit7',
        keyCode: 55,
        modifiers: 0,
        text: '7',
      },
      { kind: 'key', type: 'keyDown', key: '+', code: '', keyCode: 0, modifiers: 0, text: '+' },
      { kind: 'key', type: 'keyDown', key: 'é', code: '', keyCode: 0, modifiers: 0, text: 'é' },
    ]);
  });

  it('types nothing for a shortcut', () => {
    // Act
    const pressed = ['Control+a', 'Meta+Shift+z', 'Alt+Control++'].map(
      (key) => keyStrokes(key)?.[0],
    );

    // Assert
    expect(pressed).toEqual([
      { kind: 'key', type: 'keyDown', key: 'a', code: 'KeyA', keyCode: 65, modifiers: 2 },
      { kind: 'key', type: 'keyDown', key: 'Z', code: 'KeyZ', keyCode: 90, modifiers: 12 },
      { kind: 'key', type: 'keyDown', key: '+', code: '', keyCode: 0, modifiers: 3 },
    ]);
  });

  it('knows nothing of keys it does not know, nor of other modifiers', () => {
    // Act
    const unknown = ['Hyper', 'Super+a', ''].map((key) => keyStrokes(key));

    // Assert
    expect(unknown).toEqual([undefined, undefined, undefined]);
  });
});
