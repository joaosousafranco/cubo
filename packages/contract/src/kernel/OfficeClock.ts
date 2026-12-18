import type { OfficeHours } from './Automations';

const DAY_MINUTES = 24 * 60;

/** Office hours read on the office computer's own clock. */
export class OfficeClock {
  /** Whether the hours are open at that moment, in the computer's own time. */
  hoursOpen(hours: OfficeHours, at: Date): boolean {
    const minutes = this.minutesOf(at);
    return hours.days.includes(at.getDay()) && minutes >= hours.from && minutes < hours.to;
  }

  /**
   * When the hours next open from that moment: that moment itself while they are open, else their next start in the
   * coming week; hours without a day put it a week away.
   */
  nextOpening(hours: OfficeHours, at: Date): Date {
    if (this.hoursOpen(hours, at)) return at;
    for (let ahead = 0; ahead <= 7; ahead += 1) {
      const day = new Date(at.getFullYear(), at.getMonth(), at.getDate() + ahead, 0, hours.from);
      if (hours.days.includes(day.getDay()) && day.getTime() > at.getTime()) return day;
    }
    return new Date(
      at.getFullYear(),
      at.getMonth(),
      at.getDate() + 7,
      at.getHours(),
      at.getMinutes(),
    );
  }

  /** "09:30" for 570 minutes. */
  clockText(minutes: number): string {
    const bounded = Math.max(0, Math.min(DAY_MINUTES, minutes));
    return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
  }

  private minutesOf(date: Date): number {
    return date.getHours() * 60 + date.getMinutes();
  }
}
