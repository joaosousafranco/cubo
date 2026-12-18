import { BUBBLE_SHIFTS, placeAll, placeBubbles } from './BubblePlacement';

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
});
