import { skillOnFloor, typeOnFloor, withId } from './FloorLibrary';

describe('FloorLibrary', () => {
  const floor = { id: 'floor-1', hiddenTypes: ['tester'], hiddenSkills: ['review'] };

  it('has the office-wide types it did not remove, its own, and those of registries on it', () => {
    // Act
    const has = [
      typeOnFloor({ id: 'builder' }, floor),
      typeOnFloor({ id: 'tester' }, floor),
      typeOnFloor({ id: 'mine', floorId: 'floor-1' }, floor),
      typeOnFloor({ id: 'theirs', floorId: 'floor-2' }, floor),
      typeOnFloor({ id: 'tester' }, { id: 'floor-2' }),
      typeOnFloor({ id: 'registry-on', floors: ['floor-1'] }, floor),
      typeOnFloor({ id: 'registry-off', floors: [] }, floor),
    ];

    // Assert
    expect(has).toEqual([true, false, true, false, true, true, false]);
  });

  it('has the office-wide skills it did not remove, and those given to it', () => {
    // Act
    const has = [
      skillOnFloor({ id: 'plan' }, floor),
      skillOnFloor({ id: 'review' }, floor),
      skillOnFloor({ id: 'shared', floors: ['floor-2', 'floor-1'] }, floor),
      skillOnFloor({ id: 'theirs', floors: ['floor-2'] }, floor),
      skillOnFloor({ id: 'review' }, { id: 'floor-2' }),
    ];

    // Assert
    expect(has).toEqual([true, false, true, false, true]);
  });

  it('adds an id once', () => {
    // Act
    const lists = [withId(undefined, 'a'), withId(['a', 'b'], 'a'), withId(['a'], 'b')];

    // Assert
    expect(lists).toEqual([['a'], ['a', 'b'], ['a', 'b']]);
  });
});
