import { Countdowns } from './Countdowns';

const countdowns = new Countdowns();

describe('Countdowns', () => {
  it.each<[string, string, string, number]>([
    ['a clock', 'Resend (00:59)', 'Resend (00:49)', 10_000],
    ['a clock over a minute', 'Ends in 10:00', 'Ends in 9:59', 1_000],
    ['seconds', 'Skip in 59s', 'Skip in 49s', 10_000],
    ['seconds in words', 'Wait 2 seconds', 'Wait 1 second', 1_000],
    ['one that is two seconds ahead', 'Skip in 59s', 'Skip in 47s', 10_000],
    ['one that is two seconds behind', 'Skip in 59s', 'Skip in 51s', 10_000],
  ])('takes %s that went down with the time passed for the same', (_case, was, now, passed) => {
    // Act
    const same = countdowns.ranDown(was, now, passed);

    // Assert
    expect(same).toBe(true);
  });

  it.each<[string, string, string, number]>([
    ['a time of day', 'Book 18:00', 'Book 08:00', 5_000],
    ['a longer extension', 'Extend 5 minutes', 'Extend 500 minutes', 5_000],
    ['a price', 'Pay €10', 'Pay €9', 1_000],
    ['a price beside a countdown', 'Pay €10 (59s)', 'Pay €90 (58s)', 1_000],
    ['two clocks', '00:59 or 00:30', '00:58 or 00:29', 1_000],
    ['a clock that went up', 'Resend (00:49)', 'Resend (00:59)', 10_000],
    ['a clock that has not moved while the words did', 'Resend 00:59', 'Delete 00:59', 0],
    ['one that fell further than the time', 'Skip in 59s', 'Skip in 46s', 10_000],
    ['one that fell less than the time', 'Skip in 59s', 'Skip in 52s', 10_000],
    ['another format', 'Skip in 59s', 'Skip in 49 seconds', 10_000],
    ['a clock written shorter', 'Resend 00:59', 'Resend 0:58', 1_000],
    ['a clock that moved', '59s to skip', 'to skip 58s', 1_000],
    ['a number that is no clock', 'Item 59', 'Item 58', 1_000],
    ['a version', 'v1.59s', 'v1.58s', 1_000],
    ['the same words', 'Resend', 'Resend', 0],
  ])('does not for %s', (_case, was, now, passed) => {
    // Act
    const same = countdowns.ranDown(was, now, passed);

    // Assert
    expect(same).toBe(false);
  });
});
