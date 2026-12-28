import { Injectable } from '@nestjs/common';

/** A piece of a text that counts time: `00:59`, `59s` or `59 seconds`, never a part of another word or number. */
const PIECE =
  /(?<![\p{L}\p{N}.,:])(?:(\d{1,2}):([0-5]\d)|(\d{1,4})(s| seconds?))(?![\p{L}\p{N}:]|[.,]\d)/gu;
/** How far, in seconds, a countdown may be from the time the office measured. */
const SLACK_SECONDS = 2;

type Clock = {
  /** The words around the piece. */
  readonly around: string;
  readonly unit: 'clock' | 's' | 'seconds';
  readonly minutes: string;
  readonly seconds: number;
};

/** Tells a countdown that ran down from words that changed. */
@Injectable()
export class Countdowns {
  /** Whether `now` is `was` with its one countdown, in place and written alike, down by the milliseconds that passed. */
  ranDown(was: string, now: string, passed: number): boolean {
    const [before, after] = [this.clockIn(was), this.clockIn(now)];
    if (!before || !after) return false;
    const fell = before.seconds - after.seconds;
    return (
      before.around === after.around &&
      before.unit === after.unit &&
      this.alike(before.minutes, after.minutes) &&
      fell > 0 &&
      Math.abs(fell - passed / 1000) <= SLACK_SECONDS
    );
  }

  /** The only countdown in a text; none when there is no such piece, or more than one. */
  private clockIn(text: string): Clock | undefined {
    const [found, another] = [...text.matchAll(PIECE)];
    if (!found || another) return undefined;
    const [piece, minutes = '', clockSeconds, count, unit] = found;
    return {
      around: JSON.stringify([text.slice(0, found.index), text.slice(found.index + piece.length)]),
      unit: unit === undefined ? 'clock' : unit === 's' ? 's' : 'seconds',
      minutes,
      seconds: count === undefined ? Number(minutes) * 60 + Number(clockSeconds) : Number(count),
    };
  }

  /** A number padded with a zero keeps its width as it falls. */
  private alike(before: string, after: string): boolean {
    const padded = (digits: string) => digits.length > 1 && digits.startsWith('0');
    return before.length === after.length || (!padded(before) && !padded(after));
  }
}
