import { clockText, hoursOpen, nextOpening, type OfficeHours } from './Automations';

/** Weekdays, 09:00 to 17:30, in the computer's own time. */
const WORKDAYS: OfficeHours = { days: [1, 2, 3, 4, 5], from: 540, to: 1050 };

/** 2026-12-14 is a Monday. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

describe('office hours', () => {
  it('are open on their days between their minutes, and closed otherwise', () => {
    // Act
    const open = [
      hoursOpen(WORKDAYS, at(14, 9)),
      hoursOpen(WORKDAYS, at(14, 17, 29)),
      hoursOpen(WORKDAYS, at(14, 17, 30)),
      hoursOpen(WORKDAYS, at(14, 8, 59)),
      hoursOpen(WORKDAYS, at(13, 12)),
    ];

    // Assert
    expect(open).toEqual([true, true, false, false, false]);
  });

  it('next open now while open, later today, on the next day they keep, or a week away without days', () => {
    // Act
    const openings = [
      nextOpening(WORKDAYS, at(14, 10)),
      nextOpening(WORKDAYS, at(14, 7)),
      nextOpening(WORKDAYS, at(18, 18)),
      nextOpening({ ...WORKDAYS, days: [] }, at(14, 7)),
    ];

    // Assert
    expect(openings).toEqual([at(14, 10), at(14, 9), at(21, 9), at(21, 7)]);
  });

  it('write minutes as a clock', () => {
    // Act
    const texts = [clockText(570), clockText(0), clockText(1440), clockText(-5)];

    // Assert
    expect(texts).toEqual(['09:30', '00:00', '24:00', '00:00']);
  });
});
