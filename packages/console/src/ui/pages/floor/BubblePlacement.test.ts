import { BUBBLE_SHIFTS, CARD_SHIFTS, insideOf, placeAll, placeBubbles } from './BubblePlacement';
import { bubbleBox, bubbleLines } from './OfficeScene';

describe('placeBubbles', () => {
  it('leaves apart bubbles where they are, and moves one that would cover another up first', () => {
    // Arrange
    const box = (x: number, y: number) => ({ x, y, width: 100, height: 22 });

    // Act
    const shifts = placeBubbles([box(0, 0), box(300, 0), box(10, 5)]);

    // Assert
    expect(shifts).toEqual([
      [0, 0],
      [0, 0],
      [0, -36],
    ]);
  });

  it('stays put when no shift clears the others', () => {
    // Arrange
    const wall = { x: -500, y: -500, width: 1000, height: 1000 };

    // Act
    const shifts = placeBubbles([wall, { x: 0, y: 0, width: 10, height: 10 }]);

    // Assert
    expect({ shifts, tried: BUBBLE_SHIFTS.length }).toEqual({
      shifts: [
        [0, 0],
        [0, 0],
      ],
      tried: 11,
    });
  });

  it('keeps a bubble clear of the labels that stay put, such as a name card or "+ Hire"', () => {
    // Arrange
    const nameCard = { x: 0, y: 0, width: 100, height: 30 };

    // Act
    const [placed] = placeAll([{ box: { x: 10, y: 10, width: 60, height: 22 } }], [nameCard]);

    // Assert
    expect(placed?.shift).toEqual([0, -36]);
  });

  it('moves a box that runs past an edge of the area back inside it, and leaves one inside where it is', () => {
    // Arrange
    const area = { x: 0, y: 0, width: 400, height: 300 };

    // Act
    const shifts = [
      insideOf({ x: -30, y: 10, width: 100, height: 30 }, area),
      insideOf({ x: 350, y: 285, width: 100, height: 30 }, area),
      insideOf({ x: 50, y: 50, width: 100, height: 30 }, area),
    ];

    // Assert
    expect(shifts).toEqual([
      [34, 0],
      [-54, -19],
      [0, 0],
    ]);
  });

  it('takes no shift that would carry a name card out of the scene, so its whole line shows', () => {
    // Arrange
    const area = { x: 0, y: 0, width: 400, height: 300 };
    const card = { box: { x: 10, y: 100, width: 120, height: 30 } };
    // Something already sits where the card is and just below it, so it moves aside or further down.
    const there = { x: 80, y: 100, width: 80, height: 62 };

    // Act
    const [free] = placeAll([card], [there], CARD_SHIFTS);
    const [kept] = placeAll([card], [there], CARD_SHIFTS, area);

    // Assert
    expect({ free: free?.shift, kept: kept?.shift }).toEqual({ free: [-60, 16], kept: [0, 64] });
  });

  it('falls back to the first shift that clears the others when none keeps the card inside the scene', () => {
    // Arrange
    // A scene narrower than the card: no shift keeps it inside.
    const area = { x: 0, y: 0, width: 100, height: 300 };
    const card = { box: { x: 10, y: 100, width: 120, height: 30 } };
    const there = { x: 80, y: 100, width: 80, height: 62 };

    // Act
    const [placed] = placeAll([card], [there], CARD_SHIFTS, area);

    // Assert
    expect(placed?.shift).toEqual([-60, 16]);
  });
});

describe('bubbleLines', () => {
  it.each([
    ['one short line', 'Ready for review', ['Ready for review']],
    [
      'the detail after the state on a line of its own',
      'Working · with Grace Brewster Hopper +1',
      ['Working ·', 'with Grace Brewster Hopper +1'],
    ],
    [
      'a detail too long for a line, at the last space that fits, the rest cut off',
      'Needs you · approve Run the whole end-to-end suite again today',
      ['Needs you · approve Run the', 'whole end-to-end suite again…'],
    ],
    [
      'a word longer than a line, cut where the line ends',
      'Supercalifragilisticexpialidocious-and-more',
      ['Supercalifragilisticexpialidoc', 'ious-and-more'],
    ],
  ])('lays out %s', (_, text, lines) => {
    // Act
    const laid = bubbleLines(text);

    // Assert
    expect(laid).toEqual(lines);
  });

  it('makes the box of a two-line bubble as tall as the bubble, growing up from where one line would sit', () => {
    // Act
    const one = bubbleBox({ x: 0, y: 100 }, 'Ready for review');
    const two = bubbleBox({ x: 0, y: 100 }, 'Working · with Grace Brewster Hopper +1');

    // Assert
    expect({
      one: [one.y, one.height],
      two: [two.y, two.height],
      bottoms: one.y + one.height === two.y + two.height,
    }).toEqual({ one: [32, 22], two: [18, 36], bottoms: true });
  });
});
