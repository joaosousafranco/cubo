import { LOOK_RANGES } from './Look';
import { Looks } from './Looks';

describe('Looks', () => {
  const looks = new Looks();
  describe('lookFromSeed', () => {
    it('gives the same look for the same seed', () => {
      // Act
      const first = looks.lookFromSeed('ana');
      const again = looks.lookFromSeed('ana');

      // Assert
      expect(again).toEqual(first);
    });

    it('keeps every part inside its range', () => {
      // Arrange
      const seeds = ['ana', 'rui', 'staff-1', '', 'çé'];

      // Act
      const drawn = seeds.map((seed) => looks.lookFromSeed(seed));

      // Assert
      expect(drawn.every((look) => looks.isValidLook(look))).toBe(true);
    });
  });

  describe('isValidLook', () => {
    it('refuses a part outside its range, negative or not whole', () => {
      // Arrange
      const look = looks.lookFromSeed('ana');

      // Act
      const results = [
        looks.isValidLook({ ...look, skin: LOOK_RANGES.skin }),
        looks.isValidLook({ ...look, hair: -1 }),
        looks.isValidLook({ ...look, shirt: 1.5 }),
      ];

      // Assert
      expect(results).toEqual([false, false, false]);
    });
  });
});
