import { aPerson } from '../../../../test/fixtures';
import { cardPointOf, layoutOffice, project, seatOf } from './OfficeLayout';

const department = (id: string) => ({ id, name: id, color: 'teal' as const });

describe('project', () => {
  it('turns tiles into isometric screen points', () => {
    // Act
    const points = [project(0, 0), project(1, 0), project(0, 1), project(2, 3)];

    // Assert
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 32, y: 16 },
      { x: -32, y: 16 },
      { x: -32, y: 80 },
    ]);
  });
});

describe('layoutOffice', () => {
  it('gives an empty department one desk to hire into', () => {
    // Act
    const layout = layoutOffice([{ department: department('a'), staff: [] }]);

    // Assert
    expect(layout.rooms).toEqual([
      {
        department: department('a'),
        x: 0,
        y: 0,
        width: 3.4,
        depth: 3.6,
        desks: [{ x: 0.5, y: 0.9 }],
      },
    ]);
  });

  it('seats people at benches of three desks with a free desk after them', () => {
    // Arrange
    const staff = ['p1', 'p2', 'p3', 'p4'].map((id) => aPerson({ id }));

    // Act
    const layout = layoutOffice([{ department: department('a'), staff }]);

    // Assert
    expect(layout.rooms[0]).toEqual({
      department: department('a'),
      x: 0,
      y: 0,
      width: 8.2,
      depth: 7,
      desks: [
        { x: 0.5, y: 0.9, person: staff[0] },
        { x: 2.9, y: 0.9, person: staff[1] },
        { x: 5.3, y: 0.9, person: staff[2] },
        { x: 0.5, y: 4.3, person: staff[3] },
        { x: 2.9, y: 4.3 },
      ],
    });
  });

  it('places zones side by side with a walkway between them, three to a row', () => {
    // Act
    const layout = layoutOffice(
      ['a', 'b', 'c', 'd'].map((id) => ({ department: department(id), staff: [] })),
    );

    // Assert
    expect(layout.rooms.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 0, y: 0 },
      { x: 4.6, y: 0 },
      { x: 9.2, y: 0 },
      { x: 0, y: 4.8 },
    ]);
  });

  it('lays one open floor under the zones and the lounge, and frames it with its walls and labels', () => {
    // Act
    const layout = layoutOffice([{ department: department('a'), staff: [] }]);

    // Assert
    expect({ plate: layout.plate, bounds: layout.bounds }).toEqual({
      plate: { x: -0.6, y: -0.6, width: 13.8, depth: 6.2 },
      bounds: { minX: -230, minY: -139, width: 704, height: 488 },
    });
  });

  it('seats a person on the chair behind their desk, and puts their card on the floor in front of it', () => {
    // Act
    const places = [seatOf({ x: 1, y: 1 }), cardPointOf({ x: 1, y: 1 })];

    // Assert
    expect(places).toEqual([
      { x: expect.closeTo(28.8), y: expect.closeTo(27.6) },
      { x: expect.closeTo(0), y: expect.closeTo(62.4) },
    ]);
  });

  it('sends whoever has no work to the lounge, after the departments, and frees their desk', () => {
    // Arrange
    const [ana, rui] = ['ana', 'rui'].map((id) => aPerson({ id, name: id }));

    // Act
    const layout = layoutOffice([{ department: department('a'), staff: [ana!, rui!] }], [rui!]);

    // Assert
    expect({
      desks: layout.rooms[0]!.desks.map((desk) => desk.person?.id),
      lounge: layout.lounge && {
        x: layout.lounge.x,
        y: layout.lounge.y,
        width: layout.lounge.width,
      },
      spots: layout.lounge?.spots.map((spot) => [spot.person.id, spot.activity, spot.x, spot.y]),
    }).toEqual({
      desks: ['ana', undefined],
      lounge: { x: 7, y: 0, width: 8 },
      spots: [['rui', 'sofa', expect.closeTo(8.2), 1.3]],
    });
  });

  it('seats the first people in the lounge apart, then stands the rest two tiles apart in rows at its front, deepening it', () => {
    // Arrange
    const idle = Array.from({ length: 21 }, (_, i) => aPerson({ id: `p${i}` }));

    // Act
    const layout = layoutOffice([{ department: department('a'), staff: idle }], idle);

    // Assert
    const lounge = layout.lounge!;
    expect({
      activities: lounge.spots.slice(0, 9).map((spot) => spot.activity),
      mirrored: lounge.spots.filter((spot) => spot.mirror).map((spot) => spot.person.id),
      chat: lounge.spots.slice(7).map((spot) => [spot.x - lounge.x, spot.y - lounge.y]),
      depth: lounge.depth,
    }).toEqual({
      activities: [
        'sofa',
        'sofa',
        'paddle',
        'paddle',
        'beanbag',
        'beanbag',
        'arcade',
        'chat',
        'chat',
      ],
      mirrored: ['p3'],
      chat: [5.6, 7.6, 9.6, 11.6, 13.6].flatMap((y, row) =>
        [1, 3, 5].slice(0, row === 4 ? 2 : 3).map((x) => [expect.closeTo(x), expect.closeTo(y)]),
      ),
      depth: 15,
    });
  });

  it('gives the lounge a row of its own, as wide as the floor, when the departments fill theirs', () => {
    // Act
    const layout = layoutOffice(
      ['a', 'b', 'c'].map((id) => ({ department: department(id), staff: [] })),
    );

    // Assert
    expect(
      layout.lounge && { x: layout.lounge.x, y: layout.lounge.y, width: layout.lounge.width },
    ).toEqual({
      x: 0,
      y: 4.8,
      width: 12.6,
    });
  });

  it('frames an empty floor', () => {
    // Act
    const layout = layoutOffice([]);

    // Assert
    expect(layout).toEqual({
      rooms: [],
      lounge: null,
      plate: { x: -0.6, y: -0.6, width: 1.2, depth: 1.2 },
      bounds: { minX: -70, minY: -139, width: 140, height: 206 },
    });
  });
});
