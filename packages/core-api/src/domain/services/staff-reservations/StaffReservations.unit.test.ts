import { StaffReservations } from './StaffReservations';

describe('StaffReservations', () => {
  describe('happy path', () => {
    it('holds a person until every reservation of theirs is released', () => {
      // Arrange
      const reservations = new StaffReservations();
      reservations.reserve('staff-1');
      reservations.reserve('staff-1');

      // Act
      reservations.release('staff-1');
      const afterOne = reservations.isReserved('staff-1');
      reservations.release('staff-1');
      const afterBoth = reservations.isReserved('staff-1');

      // Assert
      expect({ afterOne, afterBoth }).toEqual({ afterOne: true, afterBoth: false });
    });
  });

  describe('error handling', () => {
    it('ignores releasing someone who was never reserved', () => {
      // Arrange
      const reservations = new StaffReservations();

      // Act
      reservations.release('staff-1');

      // Assert
      expect(reservations.isReserved('staff-1')).toBe(false);
    });
  });
});
