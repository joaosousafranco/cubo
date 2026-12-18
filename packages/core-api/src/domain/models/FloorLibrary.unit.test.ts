import { TestModels } from '../../../test/TestModels';

const models = new TestModels();
describe('FloorLibrary', () => {
  const floor = { id: 'floor-1', hiddenTypes: ['tester'], hiddenSkills: ['review'] };

  it('has the office-wide types it did not remove, its own, and those of registries on it', () => {
    // Act
    const has = [
      models.floorLibrary.typeOnFloor({ id: 'builder' }, floor),
      models.floorLibrary.typeOnFloor({ id: 'tester' }, floor),
      models.floorLibrary.typeOnFloor({ id: 'mine', floorId: 'floor-1' }, floor),
      models.floorLibrary.typeOnFloor({ id: 'theirs', floorId: 'floor-2' }, floor),
      models.floorLibrary.typeOnFloor({ id: 'tester' }, { id: 'floor-2' }),
      models.floorLibrary.typeOnFloor({ id: 'registry-on', floors: ['floor-1'] }, floor),
      models.floorLibrary.typeOnFloor({ id: 'registry-off', floors: [] }, floor),
    ];

    // Assert
    expect(has).toEqual([true, false, true, false, true, true, false]);
  });

  it('has the office-wide skills it did not remove, and those given to it', () => {
    // Act
    const has = [
      models.floorLibrary.skillOnFloor({ id: 'plan' }, floor),
      models.floorLibrary.skillOnFloor({ id: 'review' }, floor),
      models.floorLibrary.skillOnFloor({ id: 'shared', floors: ['floor-2', 'floor-1'] }, floor),
      models.floorLibrary.skillOnFloor({ id: 'theirs', floors: ['floor-2'] }, floor),
      models.floorLibrary.skillOnFloor({ id: 'review' }, { id: 'floor-2' }),
    ];

    // Assert
    expect(has).toEqual([true, false, true, false, true]);
  });

  it('adds an id once', () => {
    // Act
    const lists = [
      models.floorLibrary.withId(undefined, 'a'),
      models.floorLibrary.withId(['a', 'b'], 'a'),
      models.floorLibrary.withId(['a'], 'b'),
    ];

    // Assert
    expect(lists).toEqual([['a'], ['a', 'b'], ['a', 'b']]);
  });
});
