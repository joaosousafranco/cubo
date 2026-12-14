import { isValidLook, lookFromSeed } from '#shared/kernel/Look';

import { HIRE_NAMES, lookForHire, lookOfName, nextHireName, turnAfter } from './HireNames';

describe('HireNames', () => {
  it('lists fifty different people', () => {
    // Arrange
    const lowered = HIRE_NAMES.map((name) => name.toLowerCase());

    // Act
    const distinct = new Set(lowered).size;

    // Assert
    expect({ count: HIRE_NAMES.length, distinct, first: HIRE_NAMES[0] }).toEqual({
      count: 50,
      distinct: 50,
      first: 'Ada Lovelace',
    });
  });

  describe('nextHireName', () => {
    it('gives the name at the turn, skipping names in use whatever their case or spaces', () => {
      // Arrange
      const taken = [' alan turing ', 'Grace Hopper'];

      // Act
      const names = [nextHireName(0, []), nextHireName(1, taken), nextHireName(51, []), nextHireName(-1, [])];

      // Assert
      expect(names).toEqual(['Ada Lovelace', 'Edsger Dijkstra', 'Alan Turing', 'Fred Brooks']);
    });

    it('goes on numbered once all fifty are in use', () => {
      // Arrange
      const taken = [...HIRE_NAMES, 'Alan Turing 2'];

      // Act
      const name = nextHireName(1, taken);

      // Assert
      expect(name).toBe('Grace Hopper 2');
    });
  });

  describe('turnAfter', () => {
    it('is the turn after a name on the list, numbered or not, and wraps round at the end', () => {
      // Arrange
      const names = ['Ada Lovelace', 'grace hopper 3', 'Fred Brooks', 'Zed', 'Ada Lovelace 1', '5'];

      // Act
      const turns = names.map(turnAfter);

      // Assert
      expect(turns).toEqual([1, 3, 0, undefined, undefined, undefined]);
    });
  });

  describe('lookOfName', () => {
    it('draws the person as they are best known, with glasses or a headset as the look gives them', () => {
      // Arrange
      const names = ['Ada Lovelace', 'Edsger Dijkstra', 'Katherine Johnson', 'Alan Turing'];

      // Act
      const looks = names.map(lookOfName);

      // Assert
      expect(looks).toEqual([
        { skin: 0, hairStyle: 3, hair: 0, shirt: 6, accessory: 2 },
        { skin: 0, hairStyle: 5, hair: 5, shirt: 0, accessory: 1 },
        { skin: 3, hairStyle: 4, hair: 1, shirt: 4, accessory: 1 },
        { skin: 0, hairStyle: 0, hair: 0, shirt: 1, accessory: 0 },
      ]);
    });

    it('moves a numbered name to the next outfit along per round, wrapping round the outfits', () => {
      // Arrange
      const names = ['Ada Lovelace 2', 'Ada Lovelace 3'];

      // Act
      const shirts = names.map((name) => lookOfName(name)?.shirt);

      // Assert
      expect(shirts).toEqual([7, 0]);
    });

    it('gives every person on the list a look the office can draw', () => {
      // Arrange
      const looks = HIRE_NAMES.map(lookOfName);

      // Act
      const valid = looks.every((look) => look !== undefined && isValidLook(look));

      // Assert
      expect(valid).toBe(true);
    });
  });

  describe('lookForHire', () => {
    it("uses the person's own look for a name on the list, else the look of the hire's id", () => {
      // Arrange
      const id = 'staff-7';

      // Act
      const looks = [lookForHire('Alan Turing', id), lookForHire('Someone Else', id)];

      // Assert
      expect(looks).toEqual([lookOfName('Alan Turing'), lookFromSeed(id)]);
    });
  });
});
