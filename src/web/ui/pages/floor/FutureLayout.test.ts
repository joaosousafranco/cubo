import { aPerson } from '../../../test/fixtures';
import {
  buildingParts,
  buildingTop,
  groundHex,
  layoutFuture,
  padPoints,
  pointList,
  prism,
  scaled,
} from './FutureLayout';

const department = (id: string) => ({ id, name: id, color: 'violet' as const });

const people = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, index) => aPerson({ id: `${prefix}-${index}`, name: `${prefix} ${index}` }));

describe('FutureLayout', () => {
  it('cuts a pad’s corners, less on a narrow pad', () => {
    // Act
    const wide = padPoints({ x: 0, y: 0, width: 100, height: 50 }, 20);
    const narrow = padPoints({ x: 0, y: 0, width: 40, height: 50 });

    // Assert
    expect({ wide, narrow }).toEqual({
      wide: '20,0 80,0 100,13.44 100,36.56 80,50 20,50 0,36.56 0,13.44',
      narrow: '10,0 30,0 40,6.72 40,43.28 30,50 10,50 0,43.28 0,6.72',
    });
  });

  it('lays a hexagon flat on the ground and lifts it', () => {
    // Act
    const flat = pointList(groundHex({ x: 0, y: 0 }, 10));
    const lifted = groundHex({ x: 0, y: 0 }, 10, 4)[0];

    // Assert
    expect({ flat, lifted }).toEqual({
      flat: '10,0 5,3.64 -5,3.64 -10,0 -5,-3.64 5,-3.64',
      lifted: { x: 10, y: -4 },
    });
  });

  it('stands a prism on the ground, its faces turned to the camera and its top', () => {
    // Act
    const { sides, top } = prism({ x: 0, y: 0 }, 10, 30);

    // Assert
    expect({ sides: sides.length, front: sides[1], top: top[0] }).toEqual({
      sides: 3,
      front: [
        { x: 5, y: 3.64 },
        { x: -5, y: 3.64 },
        { x: -5, y: -26.36 },
        { x: 5, y: -26.36 },
      ],
      top: { x: 10, y: -30 },
    });
  });

  it.each([
    [0, 1, 12],
    [1, 2, 12],
    [2, 3, 2],
    [3, 1, 12],
  ])('builds shape %i from %i prisms, its top at %i', (shape, parts, top) => {
    // Act
    const built = { parts: buildingParts({ x: 0, y: 100 }, shape).length, top: buildingTop({ x: 0, y: 100 }, shape) };

    // Assert
    expect(built).toEqual({ parts, top: { x: 0, y: top } });
  });

  it('puts a department’s people in a row in front of its building, a spot to hire after them, and the lounge beside', () => {
    // Arrange
    const [ada, grace, linus] = people(3, 'p');

    // Act
    const layout = layoutFuture([{ department: department('eng'), staff: [ada!, grace!, linus!] }], [linus!]);

    // Assert
    expect(layout).toEqual({
      scale: 1,
      zones: [
        {
          kind: 'department',
          department: department('eng'),
          box: { x: 338, y: 339, width: 416, height: 222 },
          building: { x: 546, y: 401 },
          shape: 0,
          units: [
            { person: ada, at: { x: 422, y: 499 }, order: 0 },
            { person: grace, at: { x: 546, y: 499 }, order: 1 },
          ],
          hire: { x: 670, y: 499 },
        },
        {
          kind: 'lounge',
          box: { x: 810, y: 339, width: 292, height: 182 },
          building: { x: 956, y: 371 },
          units: [{ person: linus, at: { x: 894, y: 459 }, order: 2 }],
        },
      ],
    });
  });

  it('starts a new row behind when a row is full, each row centred', () => {
    // Arrange
    const groups = ['a', 'b', 'c', 'd'].map((id) => ({ department: department(id), staff: people(2, id) }));

    // Act
    const { zones } = layoutFuture(groups, []);

    // Assert
    expect({
      first: zones.slice(0, 3).map((zone) => zone.box.y),
      second: zones.slice(3).map((zone) => zone.box.y),
      behind: zones[3]!.box.y > zones[0]!.box.y,
      left: zones[3]!.box.x,
      shapes: zones.slice(0, 4).map((zone) => (zone.kind === 'department' ? zone.shape : undefined)),
    }).toEqual({
      first: [zones[0]!.box.y, zones[0]!.box.y, zones[0]!.box.y],
      second: [zones[3]!.box.y, zones[3]!.box.y],
      behind: true,
      left: 338,
      shapes: [0, 1, 2, 3],
    });
  });

  it('leaves a department with nobody two spots wide, the first one to hire into', () => {
    // Act
    const [zone] = layoutFuture([{ department: department('eng'), staff: [] }], []).zones;

    // Assert
    expect({
      width: zone!.box.width,
      units: zone!.units.length,
      hire: zone!.kind === 'department' && zone!.hire,
    }).toEqual({ width: 292, units: 0, hire: { x: zone!.box.x + 84, y: zone!.box.y + 160 } });
  });

  it('puts up to four people a row in the lounge, its rows closer together', () => {
    // Act
    const [, lounge] = layoutFuture([{ department: department('eng'), staff: [] }], people(9, 'l')).zones;

    // Assert
    expect({
      width: lounge!.box.width,
      height: lounge!.box.height,
      last: lounge!.units[8]!.at.y - lounge!.box.y,
    }).toEqual({ width: 540, height: 398, last: 336 });
  });

  it('draws a base too big for the drawing smaller, and finds where its points end up', () => {
    // Act
    const { scale } = layoutFuture([{ department: department('eng'), staff: people(40, 'e') }], []);

    // Assert
    expect({ scale, point: scaled({ x: 820, y: 550 }, 0.5) }).toEqual({ scale: 0.39, point: { x: 770, y: 500 } });
  });
});
